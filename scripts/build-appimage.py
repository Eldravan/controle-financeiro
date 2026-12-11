"""
Monta um AppImage (Linux x86_64) a partir de dist/linux-unpacked, sem precisar de Linux.

O electron-builder gera o app para Linux no Windows, mas o último passo do AppImage
depende do `mksquashfs`, que não existe para Windows. Este script escreve a imagem
SquashFS 4.0 (compressão gzip, sem fragmentos) em Python puro e a junta ao runtime
oficial do AppImage (tipo 2) guardado no cache do electron-builder.

Uso:  python scripts/build-appimage.py <runtime-x64> <saida.AppImage>
"""
import os
import struct
import sys
import time
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UNPACKED = os.path.join(ROOT, 'dist', 'linux-unpacked')
ICON = os.path.join(ROOT, 'build', 'icon.png')

BLOCK_SIZE = 128 * 1024
BLOCK_LOG = 17
META = 8192
NOW = int(time.time())

EXEC_NAMES = {'controle-financeiro', 'chrome-sandbox', 'chrome_crashpad_handler', 'AppRun'}

APPRUN = b'''#!/bin/sh
# Inicia o Controle Financeiro. O sandbox do Chromium usa user namespaces; em
# distribuicoes que os bloqueiam (ex.: AppArmor no Ubuntu 24.04/Mint 22) o app
# so abre sem ele. O isolamento da interface (contextIsolation) continua ativo.
HERE="$(dirname "$(readlink -f "$0")")"
EXTRA=""
if [ -r /proc/sys/kernel/apparmor_restrict_unprivileged_userns ] && \\
   [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns)" = "1" ]; then
  EXTRA="--no-sandbox"
fi
if [ -r /proc/sys/kernel/unprivileged_userns_clone ] && \\
   [ "$(cat /proc/sys/kernel/unprivileged_userns_clone)" = "0" ]; then
  EXTRA="--no-sandbox"
fi
exec "$HERE/controle-financeiro" $EXTRA "$@"
'''

DESKTOP = b'''[Desktop Entry]
Type=Application
Name=Controle Financeiro
Comment=Controle financeiro pessoal 100% offline
Exec=AppRun %U
Icon=controle-financeiro
Terminal=false
Categories=Office;Finance;
StartupWMClass=Controle Financeiro
X-AppImage-Version=1.0.0
'''


class Node:
    def __init__(self, name, kind, data=None, path=None, mode=0o644):
        self.name = name
        self.kind = kind  # 'dir' | 'file'
        self.data = data  # bytes para arquivos gerados
        self.path = path  # caminho no disco
        self.mode = mode
        self.children = []
        self.ino = 0


def tree_from_disk(path, name=''):
    node = Node(name, 'dir', mode=0o755)
    for entry in sorted(os.listdir(path)):
        full = os.path.join(path, entry)
        if os.path.isdir(full):
            node.children.append(tree_from_disk(full, entry))
        else:
            executable = entry in EXEC_NAMES or entry.endswith('.so') or '.so.' in entry
            node.children.append(Node(entry, 'file', path=full, mode=0o755 if executable else 0o644))
    return node


def build_appdir():
    root = tree_from_disk(UNPACKED)
    icon = open(ICON, 'rb').read()
    root.children += [
        Node('AppRun', 'file', data=APPRUN, mode=0o755),
        Node('controle-financeiro.desktop', 'file', data=DESKTOP, mode=0o644),
        Node('controle-financeiro.png', 'file', data=icon, mode=0o644),
        Node('.DirIcon', 'file', data=icon, mode=0o644),
    ]
    sort_tree(root)
    return root


def sort_tree(node):
    node.children.sort(key=lambda c: c.name.encode('utf-8'))
    for c in node.children:
        if c.kind == 'dir':
            sort_tree(c)


def postorder(node, out):
    for c in node.children:
        if c.kind == 'dir':
            postorder(c, out)
        else:
            out.append(c)
    out.append(node)


def meta_blocks(stream):
    """Blocos de metadados não comprimidos (bit 0x8000): posições determinísticas."""
    out = bytearray()
    for i in range(0, len(stream), META):
        chunk = stream[i:i + META]
        out += struct.pack('<H', len(chunk) | 0x8000) + chunk
    return bytes(out)


def ref(pos):
    """Posição no fluxo não comprimido -> (início do bloco na tabela, deslocamento)."""
    return (pos // META) * (META + 2), pos % META


def build_squashfs(root):
    nodes = []
    postorder(root, nodes)
    for i, n in enumerate(nodes, start=1):
        n.ino = i
    parents = {}

    def mark(node):
        for c in node.children:
            parents[id(c)] = node
            if c.kind == 'dir':
                mark(c)

    mark(root)

    data = bytearray(b'\0' * 96)  # superbloco vem depois
    inode_stream = bytearray()
    dir_stream = bytearray()
    inode_pos = {}

    for n in nodes:
        if n.kind == 'file':
            content = n.data if n.data is not None else open(n.path, 'rb').read()
            start = len(data)
            sizes = []
            for i in range(0, len(content), BLOCK_SIZE):
                raw = content[i:i + BLOCK_SIZE]
                comp = zlib.compress(raw, 9)
                if len(comp) < len(raw):
                    data += comp
                    sizes.append(len(comp))
                else:
                    data += raw
                    sizes.append(len(raw) | 0x1000000)
            inode_pos[id(n)] = len(inode_stream)
            inode_stream += struct.pack('<HHHHII', 2, n.mode, 0, 0, NOW, n.ino)
            inode_stream += struct.pack('<IIII', start if content else 0, 0xFFFFFFFF, 0, len(content))
            inode_stream += b''.join(struct.pack('<I', s) for s in sizes)
        else:
            listing_pos = len(dir_stream)
            listing = bytearray()
            i = 0
            kids = n.children
            while i < len(kids):
                blk, _ = ref(inode_pos[id(kids[i])])
                base = kids[i].ino
                run = []
                while i < len(kids) and len(run) < 256:
                    k = kids[i]
                    kb, _ = ref(inode_pos[id(k)])
                    if kb != blk or not (-32768 <= k.ino - base <= 32767):
                        break
                    run.append(k)
                    i += 1
                listing += struct.pack('<III', len(run) - 1, blk, base)
                for k in run:
                    _, off = ref(inode_pos[id(k)])
                    name = k.name.encode('utf-8')
                    listing += struct.pack('<HhHH', off, k.ino - base, 1 if k.kind == 'dir' else 2, len(name) - 1) + name
            dir_stream += listing
            size = len(listing) + 3
            if size > 0xFFFF:
                raise SystemExit(f'Diretório grande demais para inode básico: {n.name}')
            dblk, doff = ref(listing_pos)
            subdirs = sum(1 for k in kids if k.kind == 'dir')
            parent = parents[id(n)].ino if id(n) in parents else len(nodes) + 1
            inode_pos[id(n)] = len(inode_stream)
            inode_stream += struct.pack('<HHHHII', 1, n.mode, 0, 0, NOW, n.ino)
            inode_stream += struct.pack('<IIHHI', dblk, 2 + subdirs, size, doff, parent)

    inode_table_start = len(data)
    data += meta_blocks(bytes(inode_stream))
    dir_table_start = len(data)
    data += meta_blocks(bytes(dir_stream))
    id_block = len(data)
    data += meta_blocks(struct.pack('<I', 0))  # uid/gid 0
    id_table_start = len(data)
    data += struct.pack('<Q', id_block)
    bytes_used = len(data)

    rblk, roff = ref(inode_pos[id(root)])
    flags = 0x0001 | 0x0008 | 0x0010 | 0x0200 | 0x0800
    sb = struct.pack(
        '<IIIIIHHHHHHQQQQQQQQ',
        0x73717368, len(nodes), NOW, BLOCK_SIZE, 0, 1, BLOCK_LOG, flags, 1, 4, 0,
        (rblk << 16) | roff, bytes_used, id_table_start, 0xFFFFFFFFFFFFFFFF,
        inode_table_start, dir_table_start, id_table_start, 0xFFFFFFFFFFFFFFFF,
    )
    assert len(sb) == 96
    data[0:96] = sb
    # Tamanho múltiplo de 4 KiB, como o mksquashfs.
    pad = (-len(data)) % 4096
    data += b'\0' * pad
    return bytes(data), len(nodes)


def main():
    runtime_path, out_path = sys.argv[1], sys.argv[2]
    root = build_appdir()
    image, count = build_squashfs(root)
    runtime = open(runtime_path, 'rb').read()
    with open(out_path, 'wb') as f:
        f.write(runtime)
        f.write(image)
    sqfs = os.path.splitext(out_path)[0] + '.squashfs'
    if '--keep-squashfs' in sys.argv:
        open(sqfs, 'wb').write(image)
    print(f'{count} entradas, imagem {len(image) / 1e6:.1f} MB, AppImage {(len(runtime) + len(image)) / 1e6:.1f} MB')
    print(f'offset do squashfs: {len(runtime)}')


if __name__ == '__main__':
    main()
