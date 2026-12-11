import { DomainError } from '@shared/errors'
import { formatMonthLabel, monthKeyOf } from '@shared/date'
import {
  benefitCreditSchema,
  settleSchema,
  transactionInputSchema,
  type BenefitCreditInput,
  type TransactionInput
} from '@shared/schemas/finance'
import { transaction, type Db } from '../db/connection'
import { AccountsRepo } from '../repositories/accountsRepo'
import { CategoriesRepo } from '../repositories/categoriesRepo'
import { TransactionsRepo, type StoredTransaction, type TransactionRecord } from '../repositories/transactionsRepo'
import { assertBalanceRules, requireAccount, requireActive, requireDateOnOrAfterStart } from './guards'

/**
 * Receitas, despesas, créditos de benefício e ajustes.
 *
 * Regras principais:
 *  - Lançamento efetivado exige conta; pendente não altera saldo.
 *  - Receita só em conta convencional (crédito de VA/VR não é receita).
 *  - Despesa em conta de benefício é consumo com VA/VR: não reduz saldo bancário.
 *  - Toda operação é atômica e verifica saldos que não podem ficar negativos.
 */
export class TransactionService {
  private readonly repo: TransactionsRepo
  private readonly accounts: AccountsRepo
  private readonly categories: CategoriesRepo

  constructor(private readonly db: Db) {
    this.repo = new TransactionsRepo(db)
    this.accounts = new AccountsRepo(db)
    this.categories = new CategoriesRepo(db)
  }

  create(input: TransactionInput): number {
    const record = this.validate(input, null)
    return transaction(this.db, () => {
      const id = this.repo.insert(record)
      assertBalanceRules(this.accounts, [record.accountId])
      return id
    })
  }

  update(id: number, input: TransactionInput): void {
    const current = this.require(id)
    if (current.kind !== 'receita' && current.kind !== 'despesa') {
      throw new DomainError('Este lançamento não é uma receita ou despesa.')
    }
    const record = this.validate(input, current)
    transaction(this.db, () => {
      this.repo.update(id, record)
      assertBalanceRules(this.accounts, [current.accountId, record.accountId])
    })
  }

  delete(id: number): void {
    const current = this.require(id)
    transaction(this.db, () => {
      this.repo.delete(id)
      assertBalanceRules(this.accounts, [current.accountId])
    })
  }

  /** Efetiva (paga/recebe) um lançamento pendente. */
  settle(input: { id: number; accountId: number; date: string }): void {
    const data = settleSchema.parse(input)
    const current = this.require(data.id)
    if (current.status !== 'pendente') throw new DomainError('Este lançamento já está efetivado.')
    this.update(data.id, {
      kind: current.kind as 'receita' | 'despesa',
      description: current.description,
      amountCents: current.amountCents,
      categoryId: current.categoryId!,
      accountId: data.accountId,
      date: data.date,
      dueDate: current.dueDate,
      paymentMethod: current.paymentMethod,
      status: 'efetivada',
      merchant: current.merchant,
      notes: current.notes
    })
  }

  /** Crédito mensal de VA/VR: entra no benefício, nunca como receita/salário. */
  createBenefitCredit(input: BenefitCreditInput): number {
    const record = this.validateCredit(input, null)
    return transaction(this.db, () => this.repo.insert(record))
  }

  updateBenefitCredit(id: number, input: BenefitCreditInput): void {
    const current = this.require(id)
    if (current.kind !== 'credito_beneficio') throw new DomainError('Este lançamento não é um crédito de benefício.')
    const record = this.validateCredit(input, current)
    transaction(this.db, () => {
      this.repo.update(id, record)
      assertBalanceRules(this.accounts, [current.accountId, record.accountId])
    })
  }

  private require(id: number): StoredTransaction {
    const t = this.repo.find(id)
    if (!t) throw new DomainError('Lançamento não encontrado.')
    return t
  }

  private validateCredit(input: BenefitCreditInput, current: StoredTransaction | null): TransactionRecord {
    const data = benefitCreditSchema.parse(input)
    const account = requireAccount(this.accounts, data.accountId)
    if (account.nature !== 'beneficio') {
      throw new DomainError('Créditos de benefício só podem ser lançados em contas de VA, VR ou benefícios.')
    }
    if (current?.accountId !== account.id) requireActive(account)
    requireDateOnOrAfterStart(account, data.date)
    return {
      kind: 'credito_beneficio',
      description: data.description ?? `Crédito ${account.name} - ${formatMonthLabel(monthKeyOf(data.date))}`,
      amountCents: data.amountCents,
      categoryId: null,
      accountId: account.id,
      date: data.date,
      dueDate: null,
      paymentMethod: null,
      status: 'efetivada',
      merchant: null,
      notes: null
    }
  }

  private validate(input: TransactionInput, current: StoredTransaction | null): TransactionRecord {
    const data = transactionInputSchema.parse(input)

    const category = this.categories.find(data.categoryId)
    if (!category) throw new DomainError('Categoria não encontrada.')
    if (category.kind !== data.kind) {
      throw new DomainError(
        `A categoria "${category.name}" é de ${category.kind === 'receita' ? 'receitas' : 'despesas'}.`
      )
    }

    if (data.status === 'efetivada' && data.accountId == null) {
      throw new DomainError(
        data.kind === 'receita' ? 'Informe a conta em que o valor foi recebido.' : 'Informe a conta de onde o dinheiro saiu.'
      )
    }

    let paymentMethod = data.paymentMethod
    if (data.accountId != null) {
      const account = requireAccount(this.accounts, data.accountId)
      // Conta arquivada só é aceita se o lançamento já estava nela.
      if (current?.accountId !== account.id) requireActive(account)
      if (data.status === 'efetivada') requireDateOnOrAfterStart(account, data.date)

      if (data.kind === 'receita' && account.nature === 'beneficio') {
        throw new DomainError(
          'Receitas não podem ser lançadas em VA/VR. Para registrar a recarga do benefício, use "Registrar crédito".'
        )
      }
      if (account.nature === 'beneficio') {
        if (data.status !== 'efetivada') {
          throw new DomainError('Compras com VA/VR são registradas no momento do uso (como pagas).')
        }
        paymentMethod = 'beneficio'
      } else if (paymentMethod === 'beneficio') {
        throw new DomainError('A forma de pagamento "benefício" só pode ser usada com contas de VA/VR.')
      }
    } else if (paymentMethod === 'beneficio') {
      throw new DomainError('Selecione a conta de benefício utilizada.')
    }

    return {
      kind: data.kind,
      description: data.description,
      amountCents: data.amountCents,
      categoryId: data.categoryId,
      accountId: data.accountId,
      date: data.date,
      dueDate: data.dueDate,
      paymentMethod,
      status: data.status,
      merchant: data.merchant,
      notes: data.notes
    }
  }
}
