import { createHash } from 'node:crypto'

/** Monta PDFs inventados para os testes, com ou sem senha. */
export interface PdfText {
  text: string
  x: number
  /** A partir do topo. */
  y: number
}

const PAD = Buffer.from('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A', 'hex')
const md5 = (...parts: Buffer[]): Buffer => createHash('md5').update(Buffer.concat(parts)).digest()

function rc4(key: Buffer, data: Buffer): Buffer {
  const s = Array.from({ length: 256 }, (_, i) => i)
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i]! + key[i % key.length]!) & 255
    ;[s[i], s[j]] = [s[j]!, s[i]!]
  }
  let i = 0
  let j = 0
  return Buffer.from(
    data.map((b) => {
      i = (i + 1) & 255
      j = (j + s[i]!) & 255
      ;[s[i], s[j]] = [s[j]!, s[i]!]
      return b ^ s[(s[i]! + s[j]!) & 255]!
    })
  )
}

export function buildPdf(pages: PdfText[][], o: { password?: string; script?: string } = {}): Uint8Array {
  const id = md5(Buffer.from('teste'))
  let key: Buffer | null = null
  let encrypt = ''
  if (o.password !== undefined) {
    // Proteção padrão do PDF, revisão 2 (RC4 de 40 bits).
    const user = Buffer.concat([Buffer.from(o.password, 'latin1'), PAD]).subarray(0, 32)
    const owner = rc4(md5(user).subarray(0, 5), user)
    const perms = Buffer.alloc(4)
    perms.writeInt32LE(-4)
    key = md5(user, owner, perms, id).subarray(0, 5)
    encrypt = `<< /Filter /Standard /V 1 /R 2 /O <${owner.toString('hex')}> /U <${rc4(key, PAD).toString('hex')}> /P -4 >>`
  }
  const objects: Buffer[] = []
  const n = pages.length
  const add = (body: string | Buffer): void => void objects.push(Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1'))
  const action = o.script ? ` /OpenAction << /S /JavaScript /JS (${o.script}) >>` : ''
  add(`<< /Type /Catalog /Pages 2 0 R${action} >>`)
  add(`<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`)
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  pages.forEach((items, i) => {
    const num = 5 + i * 2
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${num} 0 R >>`)
    const esc = (t: string): string => t.replace(/[\\()]/g, '\\$&')
    let data: Buffer = Buffer.from(items.map((t) => `BT /F1 10 Tf ${t.x} ${842 - t.y} Td (${esc(t.text)}) Tj ET`).join('\n'), 'latin1')
    if (key) data = rc4(md5(key, Buffer.from([num & 255, num >> 8, 0, 0, 0])).subarray(0, 10), data)
    add(Buffer.concat([Buffer.from(`<< /Length ${data.length} >>\nstream\n`), data, Buffer.from('\nendstream')]))
  })
  if (encrypt) add(encrypt)

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n')]
  let at = chunks[0]!.length
  const offsets = objects.map((body, i) => {
    const start = at
    const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), body, Buffer.from('\nendobj\n')])
    chunks.push(chunk)
    at += chunk.length
    return start
  })
  const hex = id.toString('hex')
  chunks.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((x) => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}` +
        `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /ID [<${hex}> <${hex}>]${encrypt ? ` /Encrypt ${objects.length} 0 R` : ''} >>\nstartxref\n${at}\n%%EOF\n`
    )
  )
  return new Uint8Array(Buffer.concat(chunks))
}
