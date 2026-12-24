import { DomainError } from '@shared/errors'
import type { StatementAnalysis, StatementOpened, StatementTarget } from '@shared/schemas/statement'
import type { StatementService } from '../services/statementService'
import { PdfPasswordError, readDocument, type PdfTextReader } from './document'
import { parseStatement } from './readers'
import type { ParsedStatement } from './types'

type OpenFile = { fileName: string; content: Uint8Array }

/**
 * O arquivo que o usuário escolheu, do começo ao fim da importação. Fica só na
 * memória do processo principal: o conteúdo é descartado assim que é lido, e a
 * senha é usada uma vez e nunca guardada.
 */
export class StatementSession {
  /** PDF esperando a senha. */
  private locked: OpenFile | null = null
  private current: { fileName: string; statement: ParsedStatement } | null = null

  constructor(
    private readonly service: Pick<StatementService, 'analyze' | 'cancel'>,
    private readonly readPdf: PdfTextReader
  ) {}

  async open(file: OpenFile): Promise<StatementOpened> {
    this.clear()
    return this.read(file, null)
  }

  async unlock(password: string): Promise<StatementOpened> {
    if (!this.locked) throw new DomainError('Escolha o arquivo de novo.')
    return this.read(this.locked, password)
  }

  analyze(target: StatementTarget): StatementAnalysis {
    if (!this.current) throw new DomainError('Escolha o arquivo de novo.')
    return this.service.analyze(this.current.statement, this.current.fileName, target)
  }

  clear(): void {
    this.locked = null
    this.current = null
    this.service.cancel()
  }

  private async read(file: OpenFile, password: string | null): Promise<StatementOpened> {
    try {
      const statement = parseStatement(await readDocument(file.content, this.readPdf, password))
      this.locked = null
      this.current = { fileName: file.fileName, statement }
      const dates = statement.lines.map((l) => l.date).sort()
      return {
        step: 'destino',
        fileName: file.fileName,
        label: statement.label,
        target: statement.target,
        periodStart: statement.periodStart ?? dates[0] ?? null,
        periodEnd: statement.periodEnd ?? dates.at(-1) ?? null,
        invoiceMonth: statement.invoiceMonth,
        closingDate: statement.closingDate,
        lineCount: statement.lines.length
      }
    } catch (err) {
      if (!(err instanceof PdfPasswordError)) {
        this.locked = null
        throw err
      }
      this.locked = file
      return { step: 'senha', fileName: file.fileName, wrong: err.wrong }
    }
  }
}
