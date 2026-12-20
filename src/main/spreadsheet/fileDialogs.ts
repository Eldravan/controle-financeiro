import { app, dialog, type BrowserWindow } from 'electron'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { DomainError } from '@shared/errors'
import type { SpreadsheetFiles } from '../ipc'
import { MAX_FILE_BYTES } from './zipGuard'

const FILTERS = [{ name: 'Planilha do Excel', extensions: ['xlsx'] }]

/**
 * Diálogos nativos de abrir/salvar .xlsx. O caminho escolhido nunca sai do
 * processo principal: a interface recebe só o nome do arquivo.
 */
export function createSpreadsheetFiles(getWindow: () => BrowserWindow | null): SpreadsheetFiles {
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
