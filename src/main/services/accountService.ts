import { DomainError } from '@shared/errors'
import { natureOfType } from '@shared/domain'
import { formatDateBR } from '@shared/date'
import { percentOf } from '@shared/money'
import {
  accountAdjustSchema,
  accountInputSchema,
  type AccountAdjustInput,
  type AccountInput,
  type AccountView,
  type AccountsSummary
} from '@shared/schemas/finance'
import { centsSchema, idSchema } from '@shared/schemas/common'
import { transaction, type Db } from '../db/connection'
import { AccountsRepo, type AccountRecord } from '../repositories/accountsRepo'
import { TransactionsRepo } from '../repositories/transactionsRepo'
import { assertBalanceRules, requireAccount, requireActive, requireDateOnOrAfterStart } from './guards'

/** Contas e Carteiras: cadastro, saldos calculados, arquivamento e ajustes. */
export class AccountService {
  private readonly repo: AccountsRepo
  private readonly txRepo: TransactionsRepo

  constructor(private readonly db: Db) {
    this.repo = new AccountsRepo(db)
    this.txRepo = new TransactionsRepo(db)
  }

  list(): AccountView[] {
    return this.repo.list()
  }

  get(id: number): AccountView {
    return requireAccount(this.repo, id)
  }

  summary(): AccountsSummary {
    const active = this.repo.list().filter((a) => !a.archived)
    const sum = (group: AccountView['group']): number =>
      active.filter((a) => a.group === group).reduce((s, a) => s + a.balanceCents, 0)
    const bankCents = sum('banco')
    const cashCents = sum('dinheiro')
    const benefitCents = sum('beneficio')
    const groups = [
      { group: 'banco' as const, cents: bankCents },
      { group: 'dinheiro' as const, cents: cashCents },
      { group: 'beneficio' as const, cents: benefitCents }
    ]
    const positiveTotal = groups.reduce((s, g) => s + Math.max(0, g.cents), 0)
    return {
      availableCents: bankCents + cashCents,
      bankCents,
      cashCents,
      benefitCents,
      distribution: groups.map((g) => ({ ...g, percent: percentOf(Math.max(0, g.cents), positiveTotal) }))
    }
  }

  create(input: AccountInput): AccountView {
    const record = this.toRecord(input)
    const id = this.repo.insert(record)
    return requireAccount(this.repo, id)
  }

  update(id: number, input: AccountInput): AccountView {
    const current = requireAccount(this.repo, id)
    const record = this.toRecord(input)

    if (record.nature !== current.nature && current.movementCount > 0) {
      throw new DomainError(
        'Não é possível mudar a conta entre dinheiro convencional e benefício porque ela já possui movimentações.'
      )
    }
    const earliest = this.repo.earliestMovementDate(id)
    if (earliest && record.initialBalanceDate > earliest) {
      throw new DomainError(
        `Existem movimentações desde ${formatDateBR(earliest)}. A data do saldo inicial deve ser igual ou anterior a essa data.`
      )
    }

    transaction(this.db, () => {
      this.repo.update(id, record)
      assertBalanceRules(this.repo, [id])
    })
    return requireAccount(this.repo, id)
  }

  setArchived(id: number, archived: boolean): void {
    const account = requireAccount(this.repo, id)
    if (archived) {
      if (account.balanceCents !== 0) {
        throw new DomainError('Para arquivar, o saldo da conta precisa estar zerado. Transfira o valor ou faça um ajuste.')
      }
      if (this.repo.pendingCount(id) > 0) {
        throw new DomainError('A conta possui lançamentos pendentes. Efetive-os ou altere a conta antes de arquivar.')
      }
    }
    this.repo.setArchived(id, archived)
  }

  delete(id: number): void {
    const account = requireAccount(this.repo, id)
    if (account.movementCount > 0) {
      throw new DomainError('Esta conta possui movimentações e não pode ser excluída. Você pode arquivá-la.')
    }
    this.repo.delete(id)
  }

  /**
   * Ajuste manual: o usuário informa o saldo real e o sistema registra a diferença
   * como "ajuste" (não é receita nem despesa).
   */
  adjust(input: AccountAdjustInput): void {
    const data = accountAdjustSchema.parse(input)
    const account = requireAccount(this.repo, data.id)
    requireDateOnOrAfterStart(account, data.date)
    const diff = data.targetBalanceCents - account.balanceCents
    if (diff === 0) throw new DomainError('O saldo informado já é o saldo atual da conta.')

    transaction(this.db, () => {
      this.txRepo.insert({
        kind: 'ajuste',
        description: data.description ?? 'Ajuste de saldo',
        amountCents: diff,
        categoryId: null,
        accountId: account.id,
        date: data.date,
        dueDate: null,
        paymentMethod: null,
        status: 'efetivada',
        merchant: null,
        notes: null
      })
      assertBalanceRules(this.repo, [account.id])
    })
  }

  /**
   * Ajuste com valor informado diretamente (positivo ou negativo), usado na
   * importação da planilha. Como o ajuste manual, não é receita nem despesa.
   */
  addAdjustment(input: { accountId: number; amountCents: number; date: string; description: string | null }): number {
    const data = accountAdjustSchema
      .pick({ date: true, description: true })
      .extend({ accountId: idSchema, amountCents: centsSchema.refine((v) => v !== 0, { message: 'O ajuste não pode ser zero.' }) })
      .parse(input)
    const account = requireAccount(this.repo, data.accountId)
    requireActive(account)
    requireDateOnOrAfterStart(account, data.date)
    return transaction(this.db, () => {
      const id = this.txRepo.insert({
        kind: 'ajuste',
        description: data.description ?? 'Ajuste de saldo',
        amountCents: data.amountCents,
        categoryId: null,
        accountId: account.id,
        date: data.date,
        dueDate: null,
        paymentMethod: null,
        status: 'efetivada',
        merchant: null,
        notes: null
      })
      assertBalanceRules(this.repo, [account.id])
      return id
    })
  }

  private toRecord(input: AccountInput): AccountRecord {
    const data = accountInputSchema.parse(input)
    const nature = natureOfType(data.type) ?? data.nature
    if (!nature) {
      throw new DomainError('Informe se a conta guarda dinheiro convencional ou saldo de benefício.')
    }
    const isBenefit = nature === 'beneficio'
    return {
      name: data.name,
      institution: data.institution,
      type: data.type,
      nature,
      initialBalanceCents: data.initialBalanceCents,
      initialBalanceDate: data.initialBalanceDate,
      color: data.color,
      notes: data.notes,
      monthlyCreditCents: isBenefit ? data.monthlyCreditCents : null,
      creditDay: isBenefit ? data.creditDay : null
    }
  }
}
