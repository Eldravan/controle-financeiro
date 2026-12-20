import { describe, expect, it, vi } from 'vitest'
import { imageInfo } from '../src/main/profile/imageInfo'
import { MAX_PHOTO_BYTES, ProfileService, type PhotoProcessor } from '../src/main/services/profileService'
import { createTestDb } from './helpers'
import { jpegHeader, pngHeader, webpExtendedHeader, webpLosslessHeader, webpLossyHeader } from './images'

/** Redimensionamento falso: devolve um PNG 256×N, como o nativeImage faria. */
const fakeResize: PhotoProcessor = async (_bytes, info) =>
  pngHeader(Math.min(256, info.width), Math.min(256, Math.round((info.height * Math.min(256, info.width)) / info.width)))

describe('Tipo da imagem pelo conteúdo', () => {
  it('reconhece PNG, JPG e os três formatos de WebP, com o tamanho', () => {
    expect(imageInfo(pngHeader(640, 480))).toEqual({ mime: 'image/png', width: 640, height: 480 })
    expect(imageInfo(jpegHeader(4000, 3000))).toEqual({ mime: 'image/jpeg', width: 4000, height: 3000 })
    expect(imageInfo(webpLossyHeader(800, 600))).toEqual({ mime: 'image/webp', width: 800, height: 600 })
    expect(imageInfo(webpLosslessHeader(300, 200))).toEqual({ mime: 'image/webp', width: 300, height: 200 })
    expect(imageInfo(webpExtendedHeader(1920, 1080))).toEqual({ mime: 'image/webp', width: 1920, height: 1080 })
  })

  it('não confia na extensão: texto, GIF, PDF e cabeçalhos quebrados são recusados', () => {
    const enc = (s: string): Uint8Array => new TextEncoder().encode(s)
    expect(imageInfo(enc('isto é um texto qualquer, não uma foto'))).toBeNull()
    expect(imageInfo(enc('GIF89a\x01\x00\x01\x00\x00\x00\x00\x00\x00\x00'))).toBeNull()
    expect(imageInfo(enc('%PDF-1.7\n%âãÏÓ\n1 0 obj'))).toBeNull()
    expect(imageInfo(pngHeader(0, 10))).toBeNull()
    expect(imageInfo(new Uint8Array(4))).toBeNull()
    const brokenJpeg = jpegHeader(10, 10).slice(0, 12)
    expect(imageInfo(brokenJpeg)).toBeNull()
  })
})

describe('Perfil', () => {
  const setup = (): ProfileService => new ProfileService(createTestDb())

  it('sem perfil configurado, fica vazio (o app aparece como na 1.0)', () => {
    expect(setup().get()).toEqual({ name: null, photoDataUrl: null })
  })

  it('nome: limpa espaços, vazio remove, longo demais é recusado', () => {
    const p = setup()
    expect(p.setName({ name: '  João  da   Silva ' }).name).toBe('João da Silva')
    expect(p.setName({ name: '   ' }).name).toBeNull()
    expect(() => p.setName({ name: 'a'.repeat(61) })).toThrow(/até 60/)
  })

  it('guarda a foto reduzida no banco, troca e remove', async () => {
    const p = setup()
    const first = await p.setPhoto(jpegHeader(3000, 2000), fakeResize)
    expect(first.photoDataUrl).toMatch(/^data:image\/png;base64,/)
    const png = Buffer.from(first.photoDataUrl!.split(',')[1]!, 'base64')
    expect(imageInfo(png)).toEqual({ mime: 'image/png', width: 256, height: 171 })

    const second = await p.setPhoto(webpLossyHeader(500, 500), fakeResize)
    expect(second.photoDataUrl).not.toBe(first.photoDataUrl)

    p.setName({ name: 'Ana' })
    const removed = p.removePhoto()
    expect(removed).toEqual({ name: 'Ana', photoDataUrl: null })
  })

  it('recusa arquivo vazio, acima de 5 MB, de tipo errado e com pixels demais, sem chamar o redimensionamento', async () => {
    const p = setup()
    const spy = vi.fn(fakeResize)
    await expect(p.setPhoto(new Uint8Array(0), spy)).rejects.toThrow('vazio')
    const big = new Uint8Array(MAX_PHOTO_BYTES + 1)
    big.set(pngHeader(100, 100))
    await expect(p.setPhoto(big, spy)).rejects.toThrow('5 MB')
    await expect(p.setPhoto(new TextEncoder().encode('foto.png de mentira, é só texto'), spy)).rejects.toThrow(
      'não é uma imagem PNG, JPG ou WebP'
    )
    await expect(p.setPhoto(pngHeader(30000, 30000), spy)).rejects.toThrow('muitos pixels')
    expect(spy).not.toHaveBeenCalled()
    expect(p.get().photoDataUrl).toBeNull()
  })

  it('imagem corrompida (falha ao abrir) não grava nada e mantém a foto anterior', async () => {
    const p = setup()
    const before = await p.setPhoto(pngHeader(100, 100), fakeResize)
    await expect(p.setPhoto(pngHeader(100, 100), async () => { throw new Error('decode') })).rejects.toThrow('corrompida')
    // Saída estranha do redimensionamento também é recusada.
    await expect(p.setPhoto(pngHeader(100, 100), async () => pngHeader(1000, 1000))).rejects.toThrow('corrompida')
    await expect(p.setPhoto(pngHeader(100, 100), async () => jpegHeader(100, 100))).rejects.toThrow('corrompida')
    expect(p.get().photoDataUrl).toBe(before.photoDataUrl)
  })

  it('o banco nunca guarda caminho de arquivo, só a imagem reduzida', async () => {
    const db = createTestDb()
    const p = new ProfileService(db)
    await p.setPhoto(jpegHeader(800, 600), fakeResize)
    const cols = (db.prepare('PRAGMA table_info(profile)').all() as Array<{ name: string }>).map((c) => c.name)
    expect(cols.sort()).toEqual(['display_name', 'id', 'photo_png', 'updated_at'])
  })
})
