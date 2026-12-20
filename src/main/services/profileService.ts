import { DomainError } from '@shared/errors'
import { profileNameSchema, type Profile, type ProfileNameInput } from '@shared/schemas/profile'
import type { Db } from '../db/connection'
import { imageInfo, type ImageInfo } from '../profile/imageInfo'

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024
/** Lado máximo da foto guardada. */
export const PHOTO_SIZE = 256
/** Evita imagens que ocupam memória demais ao abrir (ex.: 30000×30000 num arquivo pequeno). */
export const MAX_PHOTO_PIXELS = 64_000_000

/**
 * Reduz a imagem para caber em PHOTO_SIZE×PHOTO_SIZE e devolve PNG.
 * No app usa o nativeImage do Electron; nos testes, uma versão falsa.
 */
export type PhotoProcessor = (bytes: Uint8Array, info: ImageInfo) => Promise<Uint8Array>

/** Nome de exibição e foto de perfil, guardados no banco (linha única). */
export class ProfileService {
  constructor(private readonly db: Db) {}

  get(): Profile {
    const row = this.db.prepare('SELECT display_name, photo_png FROM profile WHERE id = 1').get() as
      | { display_name: string | null; photo_png: Uint8Array | null }
      | undefined
    return {
      name: row?.display_name ?? null,
      photoDataUrl: row?.photo_png ? `data:image/png;base64,${Buffer.from(row.photo_png).toString('base64')}` : null
    }
  }

  setName(input: ProfileNameInput): Profile {
    const { name } = profileNameSchema.parse(input)
    this.upsert('display_name', name === '' ? null : name)
    return this.get()
  }

  /** Valida o arquivo pelo conteúdo, reduz e guarda. Nada é gravado se algo falhar. */
  async setPhoto(bytes: Uint8Array, process: PhotoProcessor): Promise<Profile> {
    if (bytes.length === 0) throw new DomainError('O arquivo está vazio.')
    if (bytes.length > MAX_PHOTO_BYTES) throw new DomainError('A foto passa de 5 MB. Escolha uma imagem menor.')
    const info = imageInfo(bytes)
    if (!info) throw new DomainError('Este arquivo não é uma imagem PNG, JPG ou WebP válida.')
    if (info.width * info.height > MAX_PHOTO_PIXELS) {
      throw new DomainError('A imagem é grande demais (muitos pixels). Escolha uma foto menor.')
    }
    let png: Uint8Array
    try {
      png = await process(bytes, info)
    } catch (err) {
      if (err instanceof DomainError) throw err
      throw new DomainError('Não deu para abrir esta imagem. Ela pode estar corrompida.')
    }
    // Confere o que o redimensionamento devolveu antes de gravar.
    const out = imageInfo(png)
    if (!out || out.mime !== 'image/png' || out.width > PHOTO_SIZE || out.height > PHOTO_SIZE) {
      throw new DomainError('Não deu para abrir esta imagem. Ela pode estar corrompida.')
    }
    this.upsert('photo_png', png)
    return this.get()
  }

  removePhoto(): Profile {
    this.upsert('photo_png', null)
    return this.get()
  }

  private upsert(column: 'display_name' | 'photo_png', value: string | Uint8Array | null): void {
    this.db
      .prepare(
        `INSERT INTO profile (id, ${column}) VALUES (1, ?)
         ON CONFLICT (id) DO UPDATE SET ${column} = excluded.${column}, updated_at = datetime('now')`
      )
      .run(value)
  }
}
