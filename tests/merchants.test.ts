import { describe, expect, it } from 'vitest'
import { builtinCategory, isMarketplace, merchantKey } from '../src/main/statements/merchants'
import { createServices } from '../src/main/services'
import { account, expense, TODAY } from './fixtures'
import { createTestDb } from './helpers'

describe('Nome da loja', () => {
  it.each([
    ['DROGASIL 1234 SAO PAULO BR', 'drogasil'],
    ['Drogasil 0087 Campinas', 'drogasil'],
    ['IFD*Pizzaria do Zé', 'pizzaria do ze'],
    ['MP *PADARIAESTRELA', 'padariaestrela'],
    ['TV Loja Boa - Parcela 3/10', 'tv loja boa'],
    ['TV Loja Boa 04/10', 'tv loja boa'],
    ['PIX ENVIADO MARIA SOUZA', 'maria souza'],
    ['PIX TRANSF JOAO 12/11', 'joao'],
    ['COMPRA CARTAO DEBITO MERCADO AZUL LTDA', 'mercado azul'],
    ['Transferência recebida pelo Pix - Ana Lima', 'ana lima']
  ])('%s → %s', (raw, key) => expect(merchantKey(raw)).toBe(key))

  it('nunca fica vazio', () => {
    expect(merchantKey('123456')).toBe('123456')
    expect(merchantKey('99')).toBe('99')
    expect(merchantKey('São Paulo')).toBe('sao paulo')
  })
})

describe('Lista pronta', () => {
  it.each([
    ['IFD*IFOOD', 'Alimentação'],
    ['UBER *TRIP', 'Transporte'],
    ['UBER *EATS', 'Alimentação'],
    ['POSTO IPIRANGA', 'Combustível'],
    ['DROGASIL 1234', 'Farmácia'],
    ['NETFLIX.COM', 'Assinaturas'],
    ['AMAZON PRIME BR', 'Assinaturas']
  ])('%s → %s', (raw, category) => expect(builtinCategory(raw, 'despesa')).toEqual({ category, review: false }))

  it('loja que vende de tudo pede para conferir', () => {
    expect(builtinCategory('MERCADOLIVRE*LOJAX', 'despesa')).toEqual({ category: 'Compras pessoais', review: true })
    expect(isMarketplace('AMAZON BR')).toBe(true)
  })

  it('não casa pedaço de palavra e não chuta', () => {
    expect(builtinCategory('TIMOTEO MOVEIS', 'despesa')).toBeNull()
    expect(builtinCategory('CLAROLINE BIJU', 'despesa')).toBeNull()
    expect(builtinCategory('ZZZ QUALQUER', 'despesa')).toBeNull()
  })

  it('toda categoria da lista existe entre as categorias padrão', () => {
    const { categories } = rules()
    const names = new Set(categories.list().map((c) => c.name))
    for (const [text, kind] of [['posto', 'despesa'], ['salario', 'receita'], ['rendimento', 'receita'], ['reembolso', 'receita'], ['petz', 'despesa'], ['sabesp', 'despesa'], ['enel', 'despesa'], ['iof', 'despesa'], ['cinemark', 'despesa'], ['kabum', 'despesa'], ['udemy', 'despesa'], ['renner', 'despesa'], ['latam', 'despesa'], ['hospital', 'despesa'], ['sacolao', 'despesa'], ['padaria', 'despesa'], ['subway', 'despesa'], ['outback', 'despesa'], ['assai', 'despesa'], ['vivo', 'despesa'], ['shopee', 'despesa']] as const)
      expect(names, text).toContain(builtinCategory(text, kind)!.category)
  })
})

function rules() {
  const db = createTestDb()
  const s = createServices(db, { version: 't', databasePath: ':memory:' }, () => TODAY)
  const id = (name: string) => s.categories.list().find((c) => c.name === name)!.id
  return { ...s, id, rules: s.categoryRules }
}

describe('Sugestão de categoria', () => {
  it('a escolha do usuário ganha do histórico, e o histórico ganha da lista', () => {
    const { rules: r, id, accounts, transactions } = rules()
    expect(r.suggester()('DROGASIL 1', 'despesa')).toEqual({ categoryId: id('Farmácia'), source: 'lista', review: false })
    const acc = accounts.create(account())
    transactions.create(expense(id('Saúde'), acc.id, { description: 'Drogasil' }))
    expect(r.suggester()('DROGASIL 22 CAMPINAS', 'despesa')).toMatchObject({ categoryId: id('Saúde'), source: 'historico' })
    r.learn('DROGASIL 1234 SAO PAULO', 'despesa', id('Compras pessoais'))
    expect(r.suggester()('Drogasil 99', 'despesa')).toMatchObject({ categoryId: id('Compras pessoais'), source: 'aprendida' })
    expect(r.list()).toHaveLength(1)
  })

  it('não aprende loja que vende de tudo e separa receita de despesa', () => {
    const { rules: r, id } = rules()
    r.learn('SHOPEE *LOJA', 'despesa', id('Vestuário'))
    expect(r.list()).toEqual([])
    r.learn('PIX RECEBIDO JOAO SILVA', 'receita', id('Freelance'))
    expect(r.suggester()('PIX ENVIADO JOAO SILVA', 'despesa')).toBeNull()
    expect(r.suggester()('PIX RECEBIDO JOAO SILVA', 'receita')).toMatchObject({ categoryId: id('Freelance') })
    expect(() => r.learn('X', 'receita', id('Mercado'))).toThrow(/é de despesas/)
  })

  it('categoria padrão apagada ou renomeada não é sugerida nem recriada', () => {
    const { rules: r, id, categories } = rules()
    categories.delete(id('Farmácia'))
    expect(r.suggester()('DROGASIL', 'despesa')).toBeNull()
    expect(categories.list().some((c) => c.name === 'Farmácia')).toBe(false)
  })

  it('trocar e apagar regras; apagar a categoria leva a regra junto', () => {
    const { rules: r, id, categories } = rules()
    r.learn('LOJA BOA', 'despesa', id('Lazer'))
    const rule = r.list()[0]!
    r.setCategory(rule.id, id('Pets'))
    expect(r.list()[0]!.categoryName).toBe('Pets')
    expect(() => r.setCategory(rule.id, id('Salário'))).toThrow(/receitas/)
    categories.delete(id('Pets'))
    expect(r.list()).toEqual([])
    expect(() => r.delete(rule.id)).toThrow(/não encontrada/)
  })
})
