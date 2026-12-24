import { app, dialog, type BrowserWindow } from 'electron'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { DomainError } from '@shared/errors'
import type { FileDialogs } from './ipc'
import { MAX_PHOTO_BYTES } from './services/profileService'
import { MAX_FILE_BYTES } from './spreadsheet/zipGuard'
import { MAX_STATEMENT_BYTES } from './statements/limits'

const FILTERS = [{ name: 'Planilha do Excel', extensions: ['xlsx'] }]

/** O formato é descoberto pelo conteúdo; a extensão só ajuda a achar o arquivo. */
const STATEMENT_FILTERS = [
  { name: 'Extrato ou fatura (OFX, CSV ou PDF)', extensions: ['ofx', 'csv', 'pdf'] },
  { name: 'Todos os arquivos', extensions: ['*'] }
]

const IMAGE_FILTERS = [{ name: 'Imagem (PNG, JPG ou WebP)', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]

/**
 * Diálogos nativos de abrir/salvar. O caminho escolhido nunca sai do
 * processo principal: a interface recebe no máximo o nome do arquivo.
 */
export function createFileDialogs(getWindow: () => BrowserWindow | null): FileDialogs {
  return {
    async save(defaultName, content) {
      const win = getWindow()
      const options = {
        title: 'Salvar planilha',
        defaultPath: join(app.getPath('documents'), defaultName),
        filters: FILTERS,
        properties: ['showOverwriteConfirmation' as const, 'createDirectory' as const]
      }
      const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return null
      const target = extname(result.filePath).toLowerCase() === '.xlsx' ? result.filePath : `${result.filePath}.xlsx`
      const bytes = await content()
      try {
        await writeFile(target, bytes)
      } catch (err) {
        throw new DomainError(saveErrorMessage(err))
      }
      return basename(target)
    },

    async open() {
      const win = getWindow()
      const options = { title: 'Escolher planilha para importar', filters: FILTERS, properties: ['openFile' as const] }
      const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
      const file = result.filePaths[0]
      if (result.canceled || !file) return null
      if (extname(file).toLowerCase() !== '.xlsx') {
        throw new DomainError('Escolha um arquivo .xlsx (Excel). Arquivos .xls antigos ou .csv não são aceitos.')
      }
      let info
      try {
        info = await stat(file)
      } catch {
        throw new DomainError('Não deu para abrir o arquivo escolhido.')
      }
      if (!info.isFile()) throw new DomainError('Escolha um arquivo .xlsx (Excel).')
      // Confere o tamanho antes de ler, para não carregar arquivos enormes na memória.
      if (info.size > MAX_FILE_BYTES) throw new DomainError('O arquivo passa de 10 MB. Divida a planilha em partes menores.')
      try {
        return { fileName: basename(file), content: await readFile(file) }
      } catch (err) {
        throw new DomainError(
          isBusy(err)
            ? 'O arquivo está aberto em outro programa e não pôde ser lido. Feche-o e tente de novo.'
            : 'Não deu para ler o arquivo escolhido.'
        )
      }
    },

    async openStatement() {
      const win = getWindow()
      const options = { title: 'Escolher extrato ou fatura do banco', filters: STATEMENT_FILTERS, properties: ['openFile' as const] }
      const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
      const file = result.filePaths[0]
      if (result.canceled || !file) return null
      let info
      try {
        info = await stat(file)
      } catch {
        throw new DomainError('Não deu para abrir o arquivo escolhido.')
      }
      if (!info.isFile()) throw new DomainError('Escolha o arquivo OFX, CSV ou PDF baixado do banco.')
      if (info.size > MAX_STATEMENT_BYTES) throw new DomainError('O arquivo passa de 20 MB. Baixe um período menor.')
      try {
        return { fileName: basename(file), content: await readFile(file) }
      } catch (err) {
        throw new DomainError(
          isBusy(err) ? 'O arquivo está aberto em outro programa. Feche-o e tente de novo.' : 'Não deu para ler o arquivo escolhido.'
        )
      }
    },

    async openImage() {
      const win = getWindow()
      const options = { title: 'Escolher foto de perfil', filters: IMAGE_FILTERS, properties: ['openFile' as const] }
      const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
      const file = result.filePaths[0]
      if (result.canceled || !file) return null
      let info
      try {
        info = await stat(file)
      } catch {
        throw new DomainError('Não deu para abrir o arquivo escolhido.')
      }
      if (!info.isFile()) throw new DomainError('Escolha uma imagem PNG, JPG ou WebP.')
      if (info.size > MAX_PHOTO_BYTES) throw new DomainError('A foto passa de 5 MB. Escolha uma imagem menor.')
      try {
        // Só o conteúdo segue adiante; o caminho é descartado aqui.
        return await readFile(file)
      } catch (err) {
        throw new DomainError(
          isBusy(err) ? 'A imagem está aberta em outro programa. Feche-a e tente de novo.' : 'Não deu para ler a imagem escolhida.'
        )
      }
    }
  }
}

function isBusy(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code
  return code === 'EBUSY' || code === 'EPERM' || code === 'EACCES'
}

function saveErrorMessage(err: unknown): string {
  if (isBusy(err)) {
    return 'Não deu para salvar: o arquivo pode estar aberto no Excel ou a pasta não permite gravar. Feche o arquivo ou escolha outro lugar.'
  }
  return 'Não deu para salvar a planilha nesse lugar. Escolha outra pasta.'
}
