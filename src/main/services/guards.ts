import { DomainError } from '@shared/errors'
import { cannotGoNegative } from '@shared/domain'
import { formatBRL } from '@shared/money'
import { formatDateBR } from '@shared/date'
import type { AccountView } from '@shared/schemas/finance'
import type { AccountsRepo } from '../repositories/accountsRepo'

/** Busca a conta ou lança erro de negócio. */
export function requireAccount(repo: AccountsRepo, id: number): AccountView {
  const account = repo.find(id)
  if (!account) throw new DomainError('Conta não encontrada.')
  return account
}

/** Conta precisa estar ativa para receber novas movimentações. */
export function requireActive(account: AccountView): void {
  if (account.archived) {
    throw new DomainError(`A conta "${account.name}" está arquivada. Reative-a para registrar movimentações.`)
  }
}

/** Movimentações anteriores ao saldo inicial não entrariam no saldo; por isso são recusadas. */
export function requireDateOnOrAfterStart(account: AccountView, date: string): void {
  if (date < account.initialBalanceDate) {
    throw new DomainError(
      `A data ${formatDateBR(date)} é anterior à data do saldo inicial de "${account.name}" (${formatDateBR(account.initialBalanceDate)}).`
    )
  }
}

/**
 * Executado ao final de cada operação (dentro da transação): dinheiro em espécie
 * e benefícios não podem ficar negativos. Se ficarem, a operação inteira é desfeita.
 */
export function assertBalanceRules(repo: AccountsRepo, accountIds: Iterable<number | null | undefined>): void {
  for (const id of new Set(accountIds)) {
    if (id == null) continue
    const account = repo.find(id)
    if (!account) continue
    if (cannotGoNegative(account.type, account.nature) && account.balanceCents < 0) {
      throw new DomainError(
        `Saldo insuficiente em "${account.name}": a operação deixaria o saldo em ${formatBRL(account.balanceCents)}.`
      )
    }
  }
}
