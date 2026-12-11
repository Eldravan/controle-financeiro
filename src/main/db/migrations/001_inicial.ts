import type { Migration } from './index'

/**
 * Esquema inicial completo.
 *
 * Convenções:
 *  - Valores monetários: INTEGER em centavos (colunas *_cents).
 *  - Datas: TEXT "AAAA-MM-DD"; meses de referência: TEXT "AAAA-MM".
 *  - Saldos de contas NÃO são armazenados: são sempre calculados a partir do
 *    saldo inicial + movimentações efetivadas (view account_movements).
 *    Assim, editar ou excluir qualquer lançamento recalcula tudo sozinho.
 */

const ISO_DATE = (col: string): string =>
  `(${col} GLOB '[12][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]' AND date(${col}) = ${col})`
const MONTH_KEY = (col: string): string => `(${col} GLOB '[12][0-9][0-9][0-9]-[01][0-9]' AND substr(${col}, 6, 2) BETWEEN '01' AND '12')`
const COLOR = (col: string): string => `(${col} GLOB '#[0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F]')`
const BOOL = (col: string): string => `(${col} IN (0, 1))`
const TIMESTAMPS = `
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))`

const schema = /* sql */ `
-- Configurações do aplicativo (chave/valor JSON)
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Contas e Carteiras: todo lugar onde há dinheiro ou saldo disponível.
-- nature separa dinheiro convencional de benefícios (VA/VR), nunca misturados.
CREATE TABLE accounts (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  name                  TEXT    NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  institution           TEXT    CHECK (institution IS NULL OR length(institution) <= 80),
  type                  TEXT    NOT NULL CHECK (type IN (
                          'corrente', 'poupanca', 'digital', 'dinheiro', 'carteira',
                          'vale_alimentacao', 'vale_refeicao', 'beneficio', 'outra')),
  nature                TEXT    NOT NULL CHECK (nature IN ('convencional', 'beneficio')),
  initial_balance_cents INTEGER NOT NULL DEFAULT 0,
  initial_balance_date  TEXT    NOT NULL CHECK ${ISO_DATE('initial_balance_date')},
  color                 TEXT    NOT NULL CHECK ${COLOR('color')},
  notes                 TEXT,
  -- Somente benefícios: valor mensal creditado e dia do crédito.
  monthly_credit_cents  INTEGER CHECK (monthly_credit_cents IS NULL OR monthly_credit_cents >= 0),
  credit_day            INTEGER CHECK (credit_day IS NULL OR credit_day BETWEEN 1 AND 31),
  archived              INTEGER NOT NULL DEFAULT 0 CHECK ${BOOL('archived')},
  ${TIMESTAMPS},
  CHECK (
    (type IN ('vale_alimentacao', 'vale_refeicao', 'beneficio') AND nature = 'beneficio') OR
    (type IN ('corrente', 'poupanca', 'digital', 'dinheiro', 'carteira') AND nature = 'convencional') OR
    type = 'outra'
  ),
  CHECK (nature = 'beneficio' OR (monthly_credit_cents IS NULL AND credit_day IS NULL))
);

-- Categorias de receitas e despesas.
-- food = 1 marca categorias de alimentação sugeridas para compras com VA/VR.
CREATE TABLE categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 50),
  kind       TEXT    NOT NULL CHECK (kind IN ('receita', 'despesa')),
  color      TEXT    NOT NULL CHECK ${COLOR('color')},
  icon       TEXT    NOT NULL,
  food       INTEGER NOT NULL DEFAULT 0 CHECK ${BOOL('food')},
  is_default INTEGER NOT NULL DEFAULT 0 CHECK ${BOOL('is_default')},
  ${TIMESTAMPS}
);
CREATE UNIQUE INDEX ux_categories_name_kind ON categories (lower(trim(name)), kind);

-- Receitas, despesas, créditos de benefício e ajustes de saldo.
--  receita           → entrada (salário, freelance...), conta convencional
--  despesa           → saída de consumo (conta convencional ou benefício)
--  credito_beneficio → crédito mensal de VA/VR (NÃO é receita/salário)
--  ajuste            → correção manual de saldo (positivo ou negativo), sem categoria
-- Lançamentos pendentes não alteram saldos.
CREATE TABLE transactions (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  kind           TEXT    NOT NULL CHECK (kind IN ('receita', 'despesa', 'credito_beneficio', 'ajuste')),
  description    TEXT    NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 120),
  amount_cents   INTEGER NOT NULL,
  category_id    INTEGER REFERENCES categories (id) ON DELETE RESTRICT,
  account_id     INTEGER REFERENCES accounts (id) ON DELETE RESTRICT,
  date           TEXT    NOT NULL CHECK ${ISO_DATE('date')},
  due_date       TEXT    CHECK (due_date IS NULL OR ${ISO_DATE('due_date')}),
  payment_method TEXT    CHECK (payment_method IS NULL OR payment_method IN (
                   'dinheiro', 'pix', 'debito', 'transferencia', 'boleto', 'beneficio', 'outro')),
  status         TEXT    NOT NULL CHECK (status IN ('efetivada', 'pendente')),
  merchant       TEXT,
  notes          TEXT,
  ${TIMESTAMPS},
  CHECK ((kind = 'ajuste' AND amount_cents <> 0) OR (kind <> 'ajuste' AND amount_cents > 0)),
  CHECK (kind IN ('credito_beneficio', 'ajuste') OR category_id IS NOT NULL),
  CHECK (kind NOT IN ('credito_beneficio', 'ajuste') OR category_id IS NULL),
  CHECK (kind IN ('receita', 'despesa') OR status = 'efetivada'),
  CHECK (status = 'pendente' OR account_id IS NOT NULL)
);
CREATE INDEX ix_transactions_date ON transactions (date);
CREATE INDEX ix_transactions_account ON transactions (account_id, date);
CREATE INDEX ix_transactions_category ON transactions (category_id);

-- Transferências entre contas próprias: não são receita nem despesa.
CREATE TABLE transfers (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  from_account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE RESTRICT,
  to_account_id   INTEGER NOT NULL REFERENCES accounts (id) ON DELETE RESTRICT,
  amount_cents    INTEGER NOT NULL CHECK (amount_cents > 0),
  date            TEXT    NOT NULL CHECK ${ISO_DATE('date')},
  description     TEXT    CHECK (description IS NULL OR length(description) <= 120),
  ${TIMESTAMPS},
  CHECK (from_account_id <> to_account_id)
);
CREATE INDEX ix_transfers_from ON transfers (from_account_id, date);
CREATE INDEX ix_transfers_to ON transfers (to_account_id, date);

-- Cartões de crédito. O limite disponível é calculado (limite − parcelas não pagas).
CREATE TABLE credit_cards (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT    NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
  institution  TEXT,
  limit_cents  INTEGER NOT NULL CHECK (limit_cents >= 0),
  closing_day  INTEGER NOT NULL CHECK (closing_day BETWEEN 1 AND 31),
  due_day      INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
  color        TEXT    NOT NULL CHECK ${COLOR('color')},
  notes        TEXT,
  archived     INTEGER NOT NULL DEFAULT 0 CHECK ${BOOL('archived')},
  ${TIMESTAMPS}
);

-- Faturas: uma por cartão e mês de referência (mês do vencimento).
CREATE TABLE invoices (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id         INTEGER NOT NULL REFERENCES credit_cards (id) ON DELETE RESTRICT,
  reference_month TEXT    NOT NULL CHECK ${MONTH_KEY('reference_month')},
  closing_date    TEXT    NOT NULL CHECK ${ISO_DATE('closing_date')},
  due_date        TEXT    NOT NULL CHECK ${ISO_DATE('due_date')},
  ${TIMESTAMPS},
  UNIQUE (card_id, reference_month)
);

-- Compras no cartão. A despesa é reconhecida pelas parcelas (installments),
-- cada uma no mês da fatura em que é cobrada.
CREATE TABLE credit_card_purchases (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id             INTEGER NOT NULL REFERENCES credit_cards (id) ON DELETE RESTRICT,
  description         TEXT    NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 120),
  total_cents         INTEGER NOT NULL CHECK (total_cents > 0),
  category_id         INTEGER NOT NULL REFERENCES categories (id) ON DELETE RESTRICT,
  purchase_date       TEXT    NOT NULL CHECK ${ISO_DATE('purchase_date')},
  installment_count   INTEGER NOT NULL CHECK (installment_count BETWEEN 1 AND 72),
  first_invoice_month TEXT    NOT NULL CHECK ${MONTH_KEY('first_invoice_month')},
  notes               TEXT,
  ${TIMESTAMPS}
);
CREATE INDEX ix_purchases_card ON credit_card_purchases (card_id);

CREATE TABLE installments (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id  INTEGER NOT NULL REFERENCES credit_card_purchases (id) ON DELETE CASCADE,
  invoice_id   INTEGER NOT NULL REFERENCES invoices (id) ON DELETE RESTRICT,
  number       INTEGER NOT NULL CHECK (number >= 1),
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  UNIQUE (purchase_id, number)
);
CREATE INDEX ix_installments_invoice ON installments (invoice_id);

-- Pagamentos de fatura: saem de uma conta e apenas liquidam a obrigação
-- (não geram nova despesa).
CREATE TABLE invoice_payments (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id   INTEGER NOT NULL REFERENCES invoices (id) ON DELETE RESTRICT,
  account_id   INTEGER NOT NULL REFERENCES accounts (id) ON DELETE RESTRICT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  date         TEXT    NOT NULL CHECK ${ISO_DATE('date')},
  ${TIMESTAMPS}
);
CREATE INDEX ix_invoice_payments_invoice ON invoice_payments (invoice_id);

-- Dívidas e financiamentos.
CREATE TABLE debts (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  name                   TEXT    NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  creditor               TEXT,
  original_amount_cents  INTEGER NOT NULL CHECK (original_amount_cents > 0),
  -- Saldo devedor informado na data de cadastro/atualização (pode incluir juros).
  balance_cents          INTEGER NOT NULL CHECK (balance_cents >= 0),
  balance_date           TEXT    NOT NULL CHECK ${ISO_DATE('balance_date')},
  -- Juros mensais em centésimos de ponto percentual (199 = 1,99% a.m.).
  monthly_interest_bp    INTEGER CHECK (monthly_interest_bp IS NULL OR monthly_interest_bp >= 0),
  contract_date          TEXT    NOT NULL CHECK ${ISO_DATE('contract_date')},
  due_date               TEXT    CHECK (due_date IS NULL OR ${ISO_DATE('due_date')}),
  installment_count      INTEGER CHECK (installment_count IS NULL OR installment_count >= 1),
  installment_cents      INTEGER CHECK (installment_cents IS NULL OR installment_cents > 0),
  status                 TEXT    NOT NULL DEFAULT 'ativa' CHECK (status IN ('ativa', 'quitada', 'renegociada')),
  notes                  TEXT,
  ${TIMESTAMPS}
);

-- Pagamentos de dívida: reduzem a conta e o saldo devedor.
CREATE TABLE debt_payments (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  debt_id            INTEGER NOT NULL REFERENCES debts (id) ON DELETE CASCADE,
  account_id         INTEGER REFERENCES accounts (id) ON DELETE RESTRICT,
  amount_cents       INTEGER NOT NULL CHECK (amount_cents > 0),
  -- Parte do pagamento que reduz o saldo devedor (o restante são juros/encargos).
  principal_cents    INTEGER NOT NULL CHECK (principal_cents >= 0),
  installment_number INTEGER CHECK (installment_number IS NULL OR installment_number >= 1),
  date               TEXT    NOT NULL CHECK ${ISO_DATE('date')},
  notes              TEXT,
  ${TIMESTAMPS},
  CHECK (principal_cents <= amount_cents)
);
CREATE INDEX ix_debt_payments_debt ON debt_payments (debt_id);

-- Investimentos. Valor aplicado = soma das aplicações − resgates;
-- valor atual = última avaliação informada manualmente.
CREATE TABLE investments (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  name             TEXT    NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  institution      TEXT,
  type             TEXT    NOT NULL CHECK (type IN (
                     'reserva_emergencia', 'poupanca', 'cdb', 'tesouro_direto', 'lci_lca',
                     'fundos', 'acoes', 'etfs', 'fiis', 'criptomoedas', 'outros')),
  application_date TEXT    NOT NULL CHECK ${ISO_DATE('application_date')},
  notes            TEXT,
  archived         INTEGER NOT NULL DEFAULT 0 CHECK ${BOOL('archived')},
  ${TIMESTAMPS}
);

-- Aplicações e resgates. account_id NULL = aporte pré-existente (antes de usar o app),
-- que não movimenta nenhuma conta.
CREATE TABLE investment_transactions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  investment_id INTEGER NOT NULL REFERENCES investments (id) ON DELETE CASCADE,
  kind          TEXT    NOT NULL CHECK (kind IN ('aplicacao', 'resgate')),
  account_id    INTEGER REFERENCES accounts (id) ON DELETE RESTRICT,
  amount_cents  INTEGER NOT NULL CHECK (amount_cents > 0),
  date          TEXT    NOT NULL CHECK ${ISO_DATE('date')},
  notes         TEXT,
  ${TIMESTAMPS}
);
CREATE INDEX ix_investment_tx ON investment_transactions (investment_id, date);

-- Histórico de valor de mercado informado pelo usuário (evolução patrimonial).
CREATE TABLE investment_valuations (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  investment_id INTEGER NOT NULL REFERENCES investments (id) ON DELETE CASCADE,
  date          TEXT    NOT NULL CHECK ${ISO_DATE('date')},
  value_cents   INTEGER NOT NULL CHECK (value_cents >= 0),
  ${TIMESTAMPS},
  UNIQUE (investment_id, date)
);

-- Planejamento mensal.
CREATE TABLE budgets (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  month                 TEXT    NOT NULL UNIQUE CHECK ${MONTH_KEY('month')},
  total_limit_cents     INTEGER CHECK (total_limit_cents IS NULL OR total_limit_cents >= 0),
  savings_goal_cents    INTEGER CHECK (savings_goal_cents IS NULL OR savings_goal_cents >= 0),
  investment_goal_cents INTEGER CHECK (investment_goal_cents IS NULL OR investment_goal_cents >= 0),
  ${TIMESTAMPS}
);

CREATE TABLE budget_categories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  budget_id   INTEGER NOT NULL REFERENCES budgets (id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES categories (id) ON DELETE RESTRICT,
  limit_cents INTEGER NOT NULL CHECK (limit_cents >= 0),
  UNIQUE (budget_id, category_id)
);

-- Todas as movimentações efetivadas que alteram o saldo de uma conta.
-- delta > 0 entra na conta; delta < 0 sai da conta.
CREATE VIEW account_movements AS
  SELECT account_id, date, 'transacao' AS source, id AS source_id,
         CASE kind WHEN 'despesa' THEN -amount_cents ELSE amount_cents END AS delta
    FROM transactions
   WHERE status = 'efetivada' AND account_id IS NOT NULL
  UNION ALL
  SELECT from_account_id, date, 'transferencia_saida', id, -amount_cents FROM transfers
  UNION ALL
  SELECT to_account_id, date, 'transferencia_entrada', id, amount_cents FROM transfers
  UNION ALL
  SELECT account_id, date, 'pagamento_fatura', id, -amount_cents FROM invoice_payments
  UNION ALL
  SELECT account_id, date, 'pagamento_divida', id, -amount_cents
    FROM debt_payments WHERE account_id IS NOT NULL
  UNION ALL
  SELECT account_id, date, kind, id,
         CASE kind WHEN 'aplicacao' THEN -amount_cents ELSE amount_cents END
    FROM investment_transactions WHERE account_id IS NOT NULL;

-- Saldo atual: saldo inicial + movimentações a partir da data do saldo inicial.
CREATE VIEW account_balances AS
  SELECT a.id AS account_id,
         a.initial_balance_cents + COALESCE((
           SELECT SUM(m.delta) FROM account_movements m
            WHERE m.account_id = a.id AND m.date >= a.initial_balance_date
         ), 0) AS balance_cents
    FROM accounts a;
`

type CategorySeed = [name: string, color: string, icon: string, food?: 1]

const EXPENSE_CATEGORIES: CategorySeed[] = [
  ['Alimentação', '#f97316', 'utensils', 1],
  ['Mercado', '#22c55e', 'shopping-cart', 1],
  ['Supermercado', '#16a34a', 'shopping-basket', 1],
  ['Padaria', '#d97706', 'croissant', 1],
  ['Restaurantes', '#ef4444', 'utensils-crossed', 1],
  ['Lanchonete', '#f59e0b', 'sandwich', 1],
  ['Hortifruti', '#84cc16', 'apple', 1],
  ['Outros alimentos', '#a3a3a3', 'cookie', 1],
  ['Transporte', '#3b82f6', 'bus'],
  ['Combustível', '#0ea5e9', 'fuel'],
  ['Moradia', '#8b5cf6', 'house'],
  ['Água', '#06b6d4', 'droplets'],
  ['Energia elétrica', '#eab308', 'zap'],
  ['Internet', '#6366f1', 'wifi'],
  ['Telefone', '#14b8a6', 'smartphone'],
  ['Saúde', '#e11d48', 'heart-pulse'],
  ['Farmácia', '#f43f5e', 'pill'],
  ['Educação', '#2563eb', 'graduation-cap'],
  ['Lazer', '#ec4899', 'party-popper'],
  ['Assinaturas', '#a855f7', 'repeat'],
  ['Compras pessoais', '#db2777', 'shopping-bag'],
  ['Vestuário', '#c026d3', 'shirt'],
  ['Tecnologia', '#0891b2', 'laptop'],
  ['Viagens', '#0284c7', 'plane'],
  ['Pets', '#a16207', 'paw-print'],
  ['Impostos e taxas', '#64748b', 'landmark'],
  ['Dívidas', '#dc2626', 'hand-coins'],
  ['Outros', '#737373', 'circle-ellipsis']
]

const INCOME_CATEGORIES: CategorySeed[] = [
  ['Salário', '#16a34a', 'briefcase'],
  ['Freelance', '#0d9488', 'pen-tool'],
  ['Rendimentos', '#059669', 'trending-up'],
  ['Reembolsos', '#65a30d', 'undo-2'],
  ['Outras receitas', '#15803d', 'plus-circle']
]

const sqlString = (s: string): string => `'${s.replace(/'/g, "''")}'`

const seed = [
  ...EXPENSE_CATEGORIES.map(([n, c, i, f]) => ({ n, c, i, f: f ?? 0, k: 'despesa' })),
  ...INCOME_CATEGORIES.map(([n, c, i]) => ({ n, c, i, f: 0, k: 'receita' }))
]
  .map(
    (r) =>
      `INSERT INTO categories (name, kind, color, icon, food, is_default) VALUES (${sqlString(r.n)}, '${r.k}', '${r.c}', '${r.i}', ${r.f}, 1);`
  )
  .join('\n')

export const migration001: Migration = {
  version: 1,
  name: 'esquema_inicial',
  up: `${schema}\n${seed}`
}
