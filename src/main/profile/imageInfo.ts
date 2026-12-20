/**
 * Identifica PNG, JPEG e WebP pelo CONTEÚDO (assinatura dos bytes), não pela
 * extensão, e lê largura/altura do cabeçalho sem decodificar a imagem.
 */
export type ImageMime = 'image/png' | 'image/jpeg' | 'image/webp'

export interface ImageInfo {
  mime: ImageMime
  width: number
  height: number
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

const ascii = (b: Uint8Array, at: number, len: number): string => String.fromCharCode(...b.subarray(at, at + len))

/** Devolve o tipo e o tamanho da imagem, ou null se não for PNG/JPEG/WebP válido. */
export function imageInfo(bytes: Uint8Array): ImageInfo | null {
  if (bytes.length < 16) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  if (PNG_SIGNATURE.every((v, i) => bytes[i] === v)) {
    if (bytes.length < 24 || ascii(bytes, 12, 4) !== 'IHDR') return null
    return valid('image/png', view.getUint32(16), view.getUint32(20))
  }

  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return jpegInfo(bytes, view)

  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP' && bytes.length >= 30) {
    const chunk = ascii(bytes, 12, 4)
    if (chunk === 'VP8 ') {
      // Quadro-chave: assinatura 9d 01 2a, depois largura/altura de 14 bits.
      if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null
      return valid('image/webp', view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff)
    }
    if (chunk === 'VP8L') {
      if (bytes[20] !== 0x2f) return null
      const bits = view.getUint32(21, true)
      return valid('image/webp', (bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1)
    }
    if (chunk === 'VP8X') {
      const w = 1 + (bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16))
      const h = 1 + (bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16))
      return valid('image/webp', w, h)
    }
  }
  return null
}

function jpegInfo(bytes: Uint8Array, view: DataView): ImageInfo | null {
  let i = 2
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null
    const marker = bytes[i + 1]!
    if (marker === 0xff) {
      i++ // preenchimento
      continue
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2
      continue
    }
    const len = view.getUint16(i + 2)
    if (len < 2) return null
    // SOF0..SOF15, exceto DHT (c4), JPG (c8) e DAC (cc).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return valid('image/jpeg', view.getUint16(i + 7), view.getUint16(i + 5))
    }
    if (marker === 0xda || marker === 0xd9) return null // começou a imagem sem dizer o tamanho
    i += 2 + len
  }
  return null
}

function valid(mime: ImageMime, width: number, height: number): ImageInfo | null {
  return width > 0 && height > 0 ? { mime, width, height } : null
}
