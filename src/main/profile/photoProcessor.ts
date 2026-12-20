import { BrowserWindow, nativeImage, type NativeImage } from 'electron'
import { DomainError } from '@shared/errors'
import { PHOTO_SIZE, type PhotoProcessor } from '../services/profileService'
import type { ImageInfo } from './imageInfo'

const DECODE_TIMEOUT_MS = 15_000
/** WebP é reduzido primeiro a este lado máximo dentro da janela isolada. */
const WEBP_INTERMEDIATE = 1024

/**
 * Reduz a foto para no máximo 256×256 com o nativeImage e devolve PNG.
 * O nativeImage lê PNG e JPG; WebP é decodificado antes numa janela oculta,
 * isolada (sandbox, sem preload, sem Node, sem acesso ao IPC), que devolve um PNG.
 */
export const processPhoto: PhotoProcessor = async (bytes: Uint8Array, info: ImageInfo) => {
  const source = info.mime === 'image/webp' ? await decodeWebp(bytes) : Buffer.from(bytes)
  const image = nativeImage.createFromBuffer(source)
  if (image.isEmpty()) throw new DomainError('Não deu para abrir esta imagem. Ela pode estar corrompida.')
  return fit(image).toPNG()
}

function fit(image: NativeImage): NativeImage {
  const { width, height } = image.getSize()
  if (width <= PHOTO_SIZE && height <= PHOTO_SIZE) return image
  return width >= height
    ? image.resize({ width: PHOTO_SIZE, quality: 'best' })
    : image.resize({ height: PHOTO_SIZE, quality: 'best' })
}

async function decodeWebp(bytes: Uint8Array): Promise<Buffer> {
  const win = new BrowserWindow({
    show: false,
    width: 100,
    height: 100,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      devTools: false
    }
  })
  let timer: NodeJS.Timeout | undefined
  try {
    await win.loadURL('about:blank')
    const script = `(async () => {
      const raw = atob(${JSON.stringify(Buffer.from(bytes).toString('base64'))});
      const data = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i);
      const bmp = await createImageBitmap(new Blob([data], { type: 'image/webp' }));
      const scale = Math.min(1, ${WEBP_INTERMEDIATE} / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * scale));
      c.height = Math.max(1, Math.round(bmp.height * scale));
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      return c.toDataURL('image/png');
    })()`
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new DomainError('A imagem demorou demais para abrir.')), DECODE_TIMEOUT_MS)
    })
    const dataUrl: unknown = await Promise.race([win.webContents.executeJavaScript(script), timeout])
    const prefix = 'data:image/png;base64,'
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix)) {
      throw new DomainError('Não deu para abrir esta imagem. Ela pode estar corrompida.')
    }
    return Buffer.from(dataUrl.slice(prefix.length), 'base64')
  } finally {
    if (timer) clearTimeout(timer)
    win.destroy()
  }
}
