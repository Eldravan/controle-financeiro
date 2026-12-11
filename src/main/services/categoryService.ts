import { DomainError } from '@shared/errors'
import {
  categoryInputSchema,
  periodSchema,
  type CategoryInput,
  type CategorySpending,
  type CategoryView,
  type Period
} from '@shared/schemas/finance'
import type { Db } from '../db/connection'
import { CategoriesRepo, type CategoryRecord } from '../repositories/categoriesRepo'

export class CategoryService {
  private readonly repo: CategoriesRepo

  constructor(db: Db) {
    this.repo = new CategoriesRepo(db)
  }

  list(): CategoryView[] {
    return this.repo.list()
  }

  spending(period: Period): CategorySpending[] {
    return this.repo.spending(periodSchema.parse(period))
  }

  create(input: CategoryInput): CategoryView {
    const record = this.toRecord(input, null)
    const id = this.repo.insert(record)
    return this.repo.find(id)!
  }

  update(id: number, input: CategoryInput): CategoryView {
    const current = this.require(id)
    const record = this.toRecord(input, id)
    if (record.kind !== current.kind && current.usageCount > 0) {
      throw new DomainError('Esta categoria já está em uso; não é possível trocar entre receita e despesa.')
    }
    this.repo.update(id, record)
    return this.repo.find(id)!
  }

  delete(id: number): void {
    const current = this.require(id)
    if (current.usageCount > 0) {
      throw new DomainError(
        `A categoria "${current.name}" está em uso em ${current.usageCount} ${current.usageCount === 1 ? 'registro' : 'registros'} e não pode ser excluída.`
      )
    }
    // Limites de planejamento da categoria saem junto (não são lançamentos).
    this.repo.delete(id)
  }

  private require(id: number): CategoryView {
    const c = this.repo.find(id)
    if (!c) throw new DomainError('Categoria não encontrada.')
    return c
  }

  private toRecord(input: CategoryInput, selfId: number | null): CategoryRecord {
    const data = categoryInputSchema.parse(input)
    const dup = this.repo.findByName(data.name, data.kind)
    if (dup && dup.id !== selfId) {
      throw new DomainError(
        `Já existe uma categoria de ${data.kind === 'receita' ? 'receitas' : 'despesas'} chamada "${dup.name}".`
      )
    }
    return { ...data, food: data.kind === 'despesa' ? data.food : false }
  }
}
