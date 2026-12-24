/**
 * Limpeza do nome da loja e lista pronta de categorias (Brasil).
 * Nada aqui consulta a internet: são regras fixas.
 */
import type { CategoryKind } from '@shared/domain'
import { norm } from '../spreadsheet/cells'

/** Intermediadores que vêm antes do nome da loja: "IFD*Pizzaria", "MP *Loja". */
const PREFIX = /^(?:ifd|pag|pg|mp|mercadopago|mercado pago|picpay|pagseguro|sumup|stone|ton|cielo|getnet|rede|ec|dl|dm|hna|htm|ebn|paypal|pp|zp|asa|iugu|vindi|pagarme|[a-z]{2,3})\s*\*\s*/

/** Como o banco descreve a operação, antes do nome de quem pagou ou recebeu. */
const OPERATION =
  /^(?:pagamento\s+(?:de\s+)?pix(?:\s+qr\s*code)?|(?:compra|pagto|pagamento|pgto|pag)\s+(?:no\s+|com\s+|em\s+|de\s+)?(?:cartao\s+(?:de\s+)?)?(?:debito|boleto|conta)|compra\s+(?:aprovada|online)|debito\s+automatico|deb\s+autom?|(?:pix|ted|doc|transferencia)(?:\s+(?:qrs|qr\s*code|pix))?(?:\s+(?:enviad[oa]|recebid[oa]|transf|env|rec|des|pelo pix))*|rshop|visa\s+electron)[\s\-:.]+/

const CITIES = [
  'sao paulo', 'rio de janeiro', 'belo horizonte', 'brasilia', 'salvador', 'fortaleza', 'curitiba', 'manaus', 'recife', 'goiania',
  'belem', 'porto alegre', 'guarulhos', 'campinas', 'sao luis', 'maceio', 'campo grande', 'natal', 'teresina', 'joao pessoa',
  'sao bernardo', 'sao bernardo do campo', 'santo andre', 'osasco', 'sorocaba', 'ribeirao preto', 'uberlandia', 'contagem', 'aracaju', 'cuiaba',
  'florianopolis', 'londrina', 'niteroi', 'vitoria', 'santos', 'barueri', 'jundiai', 'sao jose dos campos', 'porto velho', 'macapa', 'rio branco', 'boa vista', 'palmas'
].sort((a, b) => b.length - a.length)

const TAIL = new Set(['br', 'bra', 'brasil', 'ltda', 'eireli', 'me', 'epp', 'mei', 'sa', 'cia', 'filial', 'loja', 'lj'])

/**
 * Chave de comparação da loja: sem filial, cidade, códigos e intermediador.
 * "DROGASIL 1234 SAO PAULO BR" e "Drogasil 0087 Campinas" → "drogasil".
 */
export function merchantKey(description: string): string {
  const full = norm(description)
  let t = full
    .replace(/\s*[-–(]?\s*(?:parcela|parc\.?)\s*\d{1,2}\s*(?:\/|de)\s*\d{1,2}\)?/g, ' ')
    .replace(/\s\d{1,2}\/\d{1,2}(?=\s|$)/g, ' ')
    .trim()
  t = t.replace(OPERATION, '').replace(PREFIX, '')
  let words = t
    .replace(/[^a-z0-9&]+/g, ' ')
    .split(' ')
    // Códigos e números de filial: qualquer palavra com 2 ou mais números seguidos, ou só números.
    .filter((w) => w !== '' && !/^\d+$/.test(w) && !/\d{2,}/.test(w))
  for (let changed = true; changed && words.length > 1; ) {
    changed = false
    if (TAIL.has(words[words.length - 1]!)) {
      words = words.slice(0, -1)
      changed = true
      continue
    }
    const text = words.join(' ')
    const city = CITIES.find((c) => text.endsWith(` ${c}`))
    if (city) {
      words = text.slice(0, -city.length - 1).split(' ')
      changed = true
    }
  }
  return (words.join(' ') || full).slice(0, 200)
}

export interface BuiltinMatch {
  category: string
  /** Loja que vende de tudo: a sugestão precisa ser conferida e não é aprendida. */
  review: boolean
}

type Entry = [category: string, words: string[]]

/** A ordem importa: a primeira que casar vale (ex.: "uber eats" antes de "uber"). */
const EXPENSES: Entry[] = [
  ['Alimentação', ['ifood', 'uber eats', 'rappi', 'ze delivery', 'aiqfome']],
  ['Farmácia', ['drogasil', 'droga raia', 'drogaraia', 'raia', 'drogaria', 'drogarias', 'pague menos', 'panvel', 'farmacia', 'farmacias', 'ultrafarma', 'pacheco', 'nissei', 'venancio']],
  ['Combustível', ['posto', 'auto posto', 'ipiranga', 'shell', 'petrobras', 'ale combustiveis', 'shell box', 'abastece']],
  ['Pets', ['petz', 'cobasi', 'petlove', 'pet shop', 'petshop', 'veterinaria', 'veterinario']],
  ['Supermercado', ['carrefour', 'pao de acucar', 'assai', 'atacadao', 'supermercado', 'supermercados', 'supermerc', 'hipermercado', 'sams club', 'makro', 'zaffari', 'guanabara', 'savegnago', 'tenda atacado', 'atacadista', 'oxxo']],
  ['Hortifruti', ['hortifruti', 'sacolao', 'horti', 'quitanda']],
  ['Padaria', ['padaria', 'panificadora', 'confeitaria', 'paes']],
  ['Lanchonete', ['mcdonalds', 'mc donalds', 'burger king', 'bobs', 'subway', 'habibs', 'giraffas', 'lanchonete', 'lanches', 'starbucks', 'cafeteria', 'kfc']],
  ['Restaurantes', ['restaurante', 'churrascaria', 'pizzaria', 'outback', 'madero', 'spoleto', 'coco bambu', 'sushi', 'bistro']],
  ['Transporte', ['uber', '99app', '99 app', '99pop', 'cabify', 'metro', 'cptm', 'sptrans', 'bilhete unico', 'estacionamento', 'estapar', 'sem parar', 'conectcar', 'veloe', 'pedagio', 'autopass', 'buser']],
  ['Assinaturas', ['netflix', 'spotify', 'disney plus', 'disneyplus', 'hbo max', 'hbomax', 'globoplay', 'prime video', 'amazon prime', 'youtube premium', 'youtubepremium', 'deezer', 'paramount', 'apple com bill', 'icloud', 'google one', 'openai', 'chatgpt', 'claude ai', 'crunchyroll']],
  ['Telefone', ['vivo', 'claro', 'tim', 'recarga celular']],
  ['Energia elétrica', ['enel', 'cemig', 'copel', 'cpfl', 'light servicos', 'neoenergia', 'coelba', 'celpe', 'equatorial', 'energisa', 'eletropaulo', 'edp']],
  ['Água', ['sabesp', 'cedae', 'copasa', 'sanepar', 'caesb', 'embasa', 'compesa', 'corsan']],
  ['Viagens', ['latam', 'gol linhas', 'azul linhas', 'booking', 'airbnb', 'decolar', 'hotel', 'pousada', 'hurb', 'cvc', 'smiles']],
  ['Vestuário', ['renner', 'riachuelo', 'c&a', 'zara', 'marisa', 'hering', 'centauro', 'netshoes', 'nike', 'adidas', 'decathlon', 'shein', 'calcados']],
  ['Tecnologia', ['kabum', 'pichau', 'terabyteshop', 'steam', 'steamgames', 'playstation', 'nintendo', 'xbox']],
  ['Educação', ['udemy', 'alura', 'coursera', 'duolingo', 'livraria', 'faculdade', 'universidade', 'escola', 'colegio', 'papelaria']],
  ['Lazer', ['cinemark', 'cinepolis', 'kinoplex', 'ingresso com', 'sympla', 'eventim', 'ticketmaster', 'cinema']],
  ['Saúde', ['clinica', 'laboratorio', 'hospital', 'odontologia', 'dentista', 'unimed', 'hapvida', 'fleury', 'psicologa', 'psicologo']],
  ['Impostos e taxas', ['iof', 'juros', 'multa', 'anuidade', 'tarifa', 'tar pacote', 'detran', 'ipva', 'iptu', 'darf', 'encargos']]
]

const MARKETPLACES = ['mercado livre', 'mercadolivre', 'meli', 'amazon', 'amzn', 'shopee', 'magalu', 'magazine luiza', 'americanas', 'aliexpress', 'casas bahia', 'temu']

const INCOMES: Entry[] = [
  ['Salário', ['salario', 'folha', 'remuneracao', 'pagto salario', 'sispag salario', 'provento', 'proventos']],
  ['Rendimentos', ['rendimento', 'rendimentos', 'rend pago', 'juros sobre capital', 'dividendos']],
  ['Reembolsos', ['reembolso', 'estorno', 'devolucao']]
]

const has = (text: string, words: string): boolean => ` ${text} `.includes(` ${words} `)
const clean = (description: string): string => norm(description).replace(/[^a-z0-9&]+/g, ' ').trim()

export function isMarketplace(description: string): boolean {
  const t = clean(description)
  // "Amazon Prime" é assinatura, não compra na loja.
  if (has(t, 'amazon prime')) return false
  return MARKETPLACES.some((w) => has(t, w))
}

/** Categoria sugerida pela lista pronta (nome da categoria padrão do app). */
export function builtinCategory(description: string, kind: CategoryKind): BuiltinMatch | null {
  const t = clean(description)
  if (kind === 'despesa' && isMarketplace(description)) return { category: 'Compras pessoais', review: true }
  const found = (kind === 'despesa' ? EXPENSES : INCOMES).find(([, words]) => words.some((w) => has(t, w)))
  return found ? { category: found[0], review: false } : null
}
