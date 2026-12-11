import { DomainError } from '@shared/errors'
import { transferInputSchema, type TransferInput } from '@shared/schemas/finance'
import { transaction, type Db } from '../db/connection'
import { AccountsRepo } from '../repositories/accountsRepo'
import { TransfersRepo, type TransferRecord } from '../repositories/transfersRepo'
import { assertBalanceRules, requireAccount, requireActive, requireDateOnOrAfterStart } from './guards'

/**
 * Transferências entre contas próprias. Não são receita nem despesa:
 * apenas movem dinheiro de uma conta para outra (saque, depósito, TED/Pix entre contas).
 *
 * Somente contas de dinheiro convencional participam. Saldos de VA/VR não podem ser
 * sacados, depositados nem movidos entre si, então essas transferências são recusadas.
 */
export class TransferService {
  private readonly repo: TransfersRepo
  private readonly accounts: AccountsRepo

  constructor(private readonly db: Db) {
    this.repo = new TransfersRepo(db)
    this.accounts = new AccountsRepo(db)
  }

  create(input: TransferInput): number {
    const record = this.validate(input, null)
    return transaction(this.db, () => {
      const id = this.repo.insert(record)
      assertBalanceRules(this.accounts, [record.fromAccountId, record.toAccountId])
      return id
    })
  }

  update(id: number, input: TransferInput): void {
    const current = this.require(id)
    const record = this.validate(input, current)
    transaction(this.db, () => {
      this.repo.update(id, record)
      assertBalanceRules(this.accounts, [
        current.fromAccountId,
        current.toAccountId,
        record.fromAccountId,
        record.toAccountId
      ])
    })
  }

  delete(id: number): void {
    const current = this.require(id)
    transaction(this.db, () => {
      this.repo.delete(id)
      assertBalanceRules(this.accounts, [current.fromAccountId, current.toAccountId])
    })
  }

  private require(id: number): TransferRecord & { id: number } {
    const t = this.repo.find(id)
    if (!t) throw new DomainError('Transferência não encontrada.')
    return t
  }

  private validate(input: TransferInput, current: TransferRecord | null): TransferRecord {
    const data = transferInputSchema.parse(input)
    if (data.fromAccountId === data.toAccountId) {
      throw new DomainError('Escolha contas de origem e destino diferentes.')
    }
    const from = requireAccount(this.accounts, data.fromAccountId)
    const to = requireAccount(this.accounts, data.toAccountId)

    for (const acc of [from, to]) {
      if (acc.nature === 'beneficio') {
        throw new DomainError(
          `"${acc.name}" é um benefício (VA/VR). Saldos de benefício não podem ser transferidos, sacados ou depositados.`
        )
      }
    }
    if (current?.fromAccountId !== from.id) requireActive(from)
    if (current?.toAccountId !== to.id) requireActive(to)
    requireDateOnOrAfterStart(from, data.date)
    requireDateOnOrAfterStart(to, data.date)

    return {
      fromAccountId: from.id,
      toAccountId: to.id,
      amountCents: data.amountCents,
      date: data.date,
      description: data.description
    }
  }
}
