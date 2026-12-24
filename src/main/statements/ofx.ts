/**
 * Leitura de OFX 1.x (SGML, com tags sem fechamento) e 2.x (XML).
 *
 * Leitor próprio e pequeno, de propósito: não conhece DOCTYPE nem entidades
 * definidas no arquivo, então não há entidade externa nem expansão. Percorre o
 * texto uma vez só.
 */
import { DomainError } from '@shared/errors'
import { MAX_LINES } from './limits'
import { isoFrom, parseCents } from './text'

interface Node {
  tag: string
  value: string
  children: Node[]
}

export interface OfxTransaction {
  type: string
  date: string
  amountCents: number
  id: string | null
  name: string | null
  memo: string | null
}

export interface OfxStatement {
  target: 'conta' | 'cartao'
  /** Nome e código do banco, como o arquivo informa. */
  org: string | null
  fid: string | null
  bankId: string | null
  currency: string | null
  start: string | null
  end: string | null
  balance: { cents: number; date: string | null } | null
  transactions: OfxTransaction[]
}

const MAX_NODES = MAX_LINES * 20
const MAX_DEPTH = 40
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

export function looksLikeOfx(text: string): boolean {
  const head = text.slice(0, 4_000)
  return /^\s*(?:\uFEFF)?\s*OFXHEADER\s*:/i.test(head) || /<OFX>/i.test(head)
}

export function parseOfx(text: string): OfxStatement[] {
  const root = parseTree(text)
  const ofx = root.children.find((n) => n.tag === 'OFX')
  if (!ofx) throw bad()
  const fi = descend(ofx, ['SIGNONMSGSRSV1', 'SONRS', 'FI'])
  const statements = [
    ...collect(ofx, ['BANKMSGSRSV1', 'STMTTRNRS', 'STMTRS']).map((n) => toStatement(n, 'conta', fi)),
    ...collect(ofx, ['CREDITCARDMSGSRSV1', 'CCSTMTTRNRS', 'CCSTMTRS']).map((n) => toStatement(n, 'cartao', fi))
  ]
  if (statements.length === 0) throw new DomainError('Este OFX não tem extrato de conta nem fatura de cartão.')
  return statements
}

function bad(): DomainError {
  return new DomainError('O arquivo OFX está incompleto ou corrompido. Baixe de novo no site do banco.')
}

function parseTree(text: string): Node {
  if (/<!(?:DOCTYPE|ENTITY)/i.test(text)) throw new DomainError('Este OFX tem um conteúdo que o app não aceita por segurança.')
  const root: Node = { tag: '', value: '', children: [] }
  const stack = [root]
  // Cada tag e o texto até a próxima. "<" solto dentro do texto ("LOJA <3") não é tag.
  const token = /<(\/?)([A-Za-z][A-Za-z0-9._]*)\s*(\/?)>|<!\[CDATA\[/g
  let nodes = 0
  let open: Node | null = null
  let last = 0
  const flush = (end: number): void => {
    if (open && end > last) open.value += decodeEntities(text.slice(last, end))
  }
  for (let m = token.exec(text); m; m = token.exec(text)) {
    flush(m.index)
    last = token.lastIndex
    if (m[2] === undefined) {
      const end = text.indexOf(']]>', last)
      if (end < 0) throw bad()
      if (open) open.value += text.slice(last, end)
      last = end + 3
      token.lastIndex = last
      continue
    }
    const tag = m[2].toUpperCase()
    if (m[1]) {
      open = null
      closeTag(stack, tag)
      continue
    }
    if (++nodes > MAX_NODES) throw new DomainError('O arquivo OFX é grande demais. Baixe um período menor.')
    // Uma tag com valor não tem filhos: a próxima tag é irmã dela, mesmo sem fechamento.
    const top = stack[stack.length - 1]!
    if (stack.length > 1 && top.value.trim() !== '') stack.pop()
    if (stack.length > MAX_DEPTH) throw bad()
    const node: Node = { tag, value: '', children: [] }
    stack[stack.length - 1]!.children.push(node)
    if (m[3]) open = null
    else {
      stack.push(node)
      open = node
    }
  }
  if (stack.some((n) => n.tag === 'OFX')) throw bad()
  return root
}

/** Fecha a tag. As que ficaram abertas no caminho eram campos vazios: devolve o que elas engoliram. */
function closeTag(stack: Node[], tag: string): void {
  let i = stack.length - 1
  while (i > 0 && stack[i]!.tag !== tag) i--
  if (i === 0) return
  while (stack.length - 1 > i) release(stack)
  stack.pop()
}

function release(stack: Node[]): void {
  const empty = stack.pop()!
  const parent = stack[stack.length - 1]!
  for (const c of empty.children) parent.children.push(c)
  empty.children = []
}

function decodeEntities(s: string): string {
  if (!s.includes('&')) return s
  return s.replace(/&(?:([a-z]{2,4})|#(\d{1,6})|#x([0-9a-f]{1,5}));/gi, (all, name?: string, dec?: string, hex?: string) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all
    const code = dec ? Number(dec) : parseInt(hex!, 16)
    return code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ' '
  })
}

function collect(node: Node, path: string[]): Node[] {
  let level = [node]
  for (const tag of path) level = level.flatMap((n) => n.children.filter((c) => c.tag === tag))
  return level
}
const descend = (node: Node, path: string[]): Node | null => collect(node, path)[0] ?? null

function value(node: Node | null, tag: string): string | null {
  const v = node?.children.find((c) => c.tag === tag)?.value.replace(/\s+/g, ' ').trim()
  return v ? v : null
}

/**
 * AAAAMMDD, com ou sem hora e fuso. Vale o dia que o banco escreveu: converter o
 * fuso jogaria "meia-noite GMT" para o dia anterior.
 */
function ofxDate(raw: string | null): string | null {
  const m = raw ? /^(\d{4})(\d{2})(\d{2})(?:\d{2,6})?(?:\.\d+)?\s*(?:\[[^\]]*\])?$/.exec(raw) : null
  return m ? isoFrom(m[1]!, m[2]!, m[3]!) : null
}

/** O padrão usa ponto, mas há bancos que gravam vírgula. O último separador é o decimal. */
function ofxAmount(raw: string | null): number | null {
  if (!raw) return null
  return parseCents(raw, raw.lastIndexOf(',') > raw.lastIndexOf('.') ? ',' : '.')
}

function toStatement(node: Node, target: 'conta' | 'cartao', fi: Node | null): OfxStatement {
  const account = node.children.find((c) => c.tag === (target === 'conta' ? 'BANKACCTFROM' : 'CCACCTFROM')) ?? null
  const list = node.children.find((c) => c.tag === 'BANKTRANLIST') ?? null
  const ledger = node.children.find((c) => c.tag === 'LEDGERBAL') ?? null
  const items = list?.children.filter((c) => c.tag === 'STMTTRN') ?? []
  if (items.length > MAX_LINES) throw new DomainError('O arquivo tem linhas demais. Baixe um período menor.')
  const balance = ofxAmount(value(ledger, 'BALAMT'))
  return {
    target,
    org: value(fi, 'ORG'),
    fid: value(fi, 'FID'),
    bankId: value(account, 'BANKID'),
    currency: value(node, 'CURDEF'),
    start: ofxDate(value(list, 'DTSTART')),
    end: ofxDate(value(list, 'DTEND')),
    balance: balance == null ? null : { cents: balance, date: ofxDate(value(ledger, 'DTASOF')) },
    transactions: items.map((t, i) => {
      const date = ofxDate(value(t, 'DTPOSTED'))
      const amountCents = ofxAmount(value(t, 'TRNAMT'))
      // Não chuta: uma linha ilegível derruba o arquivo inteiro, para nada sumir sem aviso.
      if (date == null || amountCents == null) {
        throw new DomainError(`Não deu para ler ${date == null ? 'a data' : 'o valor'} da movimentação ${i + 1} do arquivo.`)
      }
      return {
        type: (value(t, 'TRNTYPE') ?? 'OTHER').toUpperCase(),
        date,
        amountCents,
        id: value(t, 'FITID'),
        name: value(t, 'NAME') ?? value(t.children.find((c) => c.tag === 'PAYEE') ?? null, 'NAME'),
        memo: value(t, 'MEMO')
      }
    })
  }
}
