import type { CategoryKind } from '@shared/domain'
import { DomainError } from '@shared/errors'
import type { CategoryRuleView, CategorySuggestion } from '@shared/schemas/statement'
import type { Db } from '../db/connection'
import { CategoriesRepo } from '../repositories/categoriesRepo'
import { builtinCategory, isMarketplace, merchantKey } from '../statements/merchants'

type Suggest = (description: string, kind: CategoryKind) => CategorySuggestion | null

/**
 * Categoria por loja. A primeira regra que funcionar vale:
 *  1. o que o usuário já ensinou; 2. o histórico dele; 3. a lista pronta do app.
 * Sem nenhuma, não sugere nada: o usuário escolhe.
 */
export class CategoryRuleService {
  private readonly categories: CategoriesRepo

  constructor(private readonly db: Db) {
    this.categories = new CategoriesRepo(db)
  }

  list(): CategoryRuleView[] {
    const rows = this.db
      .prepare(
        `SELECT r.id, r.kind, r.label, r.category_id, c.name, c.color, c.icon
           FROM category_rules r JOIN categories c ON c.id = r.category_id`
      )
      .all() as Array<{ id: number; kind: CategoryKind; label: string; category_id: number; name: string; color: string; icon: string }>
    return rows
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        label: r.label,
        categoryId: r.category_id,
        categoryName: r.name,
        categoryColor: r.color,
        categoryIcon: r.icon
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))
  }

  setCategory(id: number, categoryId: number): void {
    const rule = this.db.prepare('SELECT kind FROM category_rules WHERE id = ?').get(id) as { kind: CategoryKind } | undefined
    if (!rule) throw new DomainError('Regra não encontrada.')
    this.requireKind(categoryId, rule.kind)
    this.db.prepare(`UPDATE category_rules SET category_id = ?, updated_at = datetime('now') WHERE id = ?`).run(categoryId, id)
  }

  delete(id: number): void {
    if (this.db.prepare('DELETE FROM category_rules WHERE id = ?').run(id).changes === 0) throw new DomainError('Regra não encontrada.')
  }

  /** Guarda a escolha do usuário para a loja. Lojas que vendem de tudo não são aprendidas. */
  learn(description: string, kind: CategoryKind, categoryId: number): void {
    if (isMarketplace(description)) return
    this.requireKind(categoryId, kind)
    this.db
      .prepare(
        `INSERT INTO category_rules (kind, merchant_key, label, category_id) VALUES (?, ?, ?, ?)
         ON CONFLICT (kind, merchant_key) DO UPDATE SET category_id = excluded.category_id, updated_at = datetime('now')`
      )
      .run(kind, merchantKey(description), description.trim().slice(0, 200), categoryId)
  }

  /** Carrega as regras uma vez só e devolve a função que sugere para cada linha. */
  suggester(): Suggest {
    const learned = new Map<string, number>()
    for (const r of this.db.prepare('SELECT kind, merchant_key, category_id FROM category_rules').all() as Array<{
      kind: string
      merchant_key: string
      category_id: number
    }>)
      learned.set(`${r.kind}|${r.merchant_key}`, r.category_id)

    // Do mais antigo para o mais novo: a escolha mais recente fica por cima.
    const history = new Map<string, number>()
    const past = this.db
      .prepare(
        `SELECT kind, description, merchant, category_id, date FROM transactions WHERE category_id IS NOT NULL
         UNION ALL
         SELECT 'despesa', description, NULL, category_id, purchase_date FROM credit_card_purchases
         ORDER BY date`
      )
      .all() as Array<{ kind: string; description: string; merchant: string | null; category_id: number }>
    for (const p of past) {
      for (const text of [p.description, p.merchant]) if (text) history.set(`${p.kind}|${merchantKey(text)}`, p.category_id)
    }

    const builtin = new Map(this.categories.list().map((c) => [`${c.kind}|${c.name}`, c.id]))

    return (description, kind) => {
      const key = `${kind}|${merchantKey(description)}`
      const market = isMarketplace(description)
      if (!market) {
        const known = learned.get(key)
        if (known != null) return { categoryId: known, source: 'aprendida', review: false }
        const used = history.get(key)
        if (used != null) return { categoryId: used, source: 'historico', review: false }
      }
      const match = builtinCategory(description, kind)
      // O usuário pode ter apagado ou renomeado a categoria padrão: aí não há sugestão.
      const id = match ? builtin.get(`${kind}|${match.category}`) : undefined
      return match && id != null ? { categoryId: id, source: 'lista', review: match.review } : null
    }
  }

  private requireKind(categoryId: number, kind: CategoryKind): void {
    const category = this.categories.find(categoryId)
    if (!category) throw new DomainError('Categoria não encontrada.')
    if (category.kind !== kind) {
      throw new DomainError(`A categoria "${category.name}" é de ${category.kind === 'receita' ? 'receitas' : 'despesas'}.`)
    }
  }
}
