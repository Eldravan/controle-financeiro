# Guia técnico — Controle Financeiro

## Stack

| Item | Versão / escolha | Motivo |
|---|---|---|
| Electron | 45 (Node 24) | App desktop; `node:sqlite` embutido, sem módulo nativo para compilar |
| Banco | SQLite via `node:sqlite` (`DatabaseSync`) | Arquivo único local, transações, views |
| Interface | React 19 + TypeScript + Tailwind 4 | |
| Gráficos | Recharts 3 | |
| Validação | zod 4 (mensagens pt-BR) | Mesmos esquemas na interface e no processo principal |
| Build | electron-vite 6 / Vite 8 | |
| Testes | Vitest 5 | Regras de negócio testadas sem Electron, com banco em memória |
| Instalador | electron-builder 26 (NSIS) | |

## Estrutura

```
src/
  main/                 processo principal (único dono do banco)
    index.ts            janela, protocolo app://, segurança de sessão
    db/                 conexão, migrador e migrações versionadas
    repositories/       consultas SQL
    services/           regras de negócio (uma classe por módulo)
    ipc/                registro dos canais (remetente + zod)
  preload/index.ts      expõe só window.api.invoke com lista branca
  renderer/src/         React (features/<tela>, components/ui, hooks, lib)
  shared/               tipos, esquemas zod, contrato IPC, dinheiro, datas, regras puras
tests/                  Vitest (serviços, IPC, fluxo completo)
build/                  ícones do instalador
docs/                   manual e este guia
```

## Fluxo de uma operação

1. A interface chama `call('canal', entrada)` (`renderer/src/lib/api.ts`).
2. O preload confere se o canal está em `IPC_CHANNELS` e repassa para `ipcRenderer.invoke`.
3. Em `main/ipc/register.ts`, `handle()`:
   - confere o remetente: a janela principal, o frame principal e uma página do próprio app;
   - valida a entrada com o esquema zod `.strict()` do canal;
   - chama o serviço.
4. O serviço aplica as regras e grava dentro de `transaction()`, que usa SAVEPOINT e por isso pode ser aninhada.
5. A resposta volta como `{ ok: true, data }` ou `{ ok: false, error }`, com a mensagem em português. Exceções inesperadas são registradas no console e chegam à interface como uma mensagem genérica.
6. Depois de gravar, a interface chama `notifyDataChanged()` e as telas abertas recarregam (`useData`).

O contrato de todos os canais fica em `src/shared/ipc.ts` (`IpcContract`). Um teste (`tests/ipc.test.ts`) garante três coisas:

- todo canal da lista branca tem tratador;
- todos recusam remetente desconhecido;
- todos recusam entrada com campos extras ou de tipo errado.

## Banco de dados

- **Local:** `%APPDATA%\Controle Financeiro\financas.db` (`financas-dev.db` em `npm run dev`).
- **Configuração:** modo WAL, `foreign_keys = ON`.
- **Migrações:** ficam em `src/main/db/migrations`, cada uma com número sequencial, e são registradas em `PRAGMA user_version` e na tabela `schema_migrations`. Toda migração roda dentro de uma transação. Para alterar o esquema, crie `00N_descricao.ts` e acrescente-o em `migrations/index.ts`; **nunca edite uma migração já publicada**.

| Versão | Conteúdo |
|---|---|
| 1 | Esquema inicial, views de saldo, categorias padrão |
| 2 | Parcelas de dívida pagas antes do app; marco de saldo da dívida |
| 3 | Marco de movimentações na avaliação de investimentos |

### Regras de armazenamento

- **Dinheiro:** sempre em centavos inteiros (`INTEGER`). Nunca use ponto flutuante para valores.
- **Datas:** `AAAA-MM-DD`; meses como `AAAA-MM`.
- **Saldos de conta não são gravados.**
  - A view `account_movements` une tudo o que mexe em uma conta: lançamentos efetivados, transferências, pagamentos de fatura, pagamentos de dívida, aplicações e resgates.
  - A view `account_balances` soma esses movimentos ao saldo inicial.
- **Saldo devedor de dívidas:**
  - é o valor informado menos o principal dos pagamentos posteriores ao último saldo informado (`balance_mark_payment_id`);
  - a dívida aparece como quitada quando esse saldo chega a zero.
- **Valor atual de investimento:**
  - é a última avaliação até a data, mais as aplicações menos os resgates posteriores;
  - movimentações no mesmo dia da avaliação só entram se forem posteriores a ela (`tx_mark`).

## Regras de contagem (anti-duplicidade)

Implementadas em `repositories/movementsRepo.ts` (`summary`), `categoriesRepo.spending` e `services/reportService.ts`, e verificadas por `tests/integration.test.ts`.

- **Receitas:** lançamentos `receita` efetivados. Crédito de benefício, transferência, resgate e ajuste não são receita.
- **Despesas:** lançamentos `despesa` efetivados em contas convencionais, mais as **parcelas de cartão cuja fatura vence no período**.
- **Consumo com VA/VR:** despesas em contas de benefício, mostradas à parte.
- **Não são despesa:**
  - pagamento de fatura, porque a compra já foi contada nas parcelas;
  - pagamento de dívida, que é mostrado à parte e reduz o saldo do mês;
  - aplicação, transferência e ajuste.
- **Saldo do período:** receitas − despesas − pagamentos de dívidas.
- **Patrimônio líquido:** contas (inclusive VA/VR) + investimentos − saldo devedor das dívidas − cartões a pagar. Os cartões a pagar são as parcelas de compras feitas até a data menos os pagamentos de fatura feitos até a data.
- **Mês financeiro:** `financialPeriod(mes, primeiroDia)` em `shared/date.ts`. É usado no histórico, nas categorias, no planejamento, no Dashboard e nos relatórios.

### Cartões (`shared/cards.ts`)

- A fatura é identificada pelo mês de vencimento.
- Se o dia de vencimento for maior que o de fechamento, o fechamento cai no mesmo mês do vencimento; senão, no mês anterior.
- Uma compra feita no dia do fechamento ou depois vai para a fatura seguinte.
- Os centavos que sobram na divisão em parcelas são distribuídos, um a um, a partir da primeira parcela (100,00 em 3x = 33,34 + 33,33 + 33,33).

## Segurança

Requisito do projeto: nenhum dado sai do computador.

**Janela** (`main/index.ts`):

- `contextIsolation`, `sandbox`, `nodeIntegration: false`, `webSecurity`, sem `<webview>`, DevTools só em desenvolvimento;
- o conteúdo é servido pelo protocolo próprio `app://controle`, com Content Security Policy restritiva (`default-src 'self'`, sem scripts externos, `connect-src 'self'`, `object-src 'none'`), e o protocolo bloqueia acesso a arquivos fora da pasta do app;
- toda requisição `http(s)`/`ws(s)` que não seja do próprio app é cancelada;
- nenhuma permissão é concedida (câmera, notificações etc.);
- navegação, redirecionamento e abertura de janelas fora do app são negados;
- o Chromium roda com tráfego de rede em segundo plano desligado (`disable-background-networking`, `disable-component-update`, `disable-domain-reliability`, `no-pings`);
- só uma instância por vez, para não haver duas escritas no mesmo banco.

**IPC:**

- o remetente é validado;
- a lista de canais é fixa;
- a entrada passa por esquemas zod `.strict()` em todos os canais;
- a interface nunca recebe acesso a Node, ao sistema de arquivos nem ao SQL.

**Executável** (Electron Fuses, `electron-builder.yml`):

| Fuse | Estado |
|---|---|
| `RunAsNode` | desligada |
| `EnableNodeOptionsEnvironmentVariable` | desligada |
| `EnableNodeCliInspectArguments` | desligada |
| `EnableCookieEncryption` | ligada |
| `EnableEmbeddedAsarIntegrityValidation` | ligada |
| `OnlyLoadAppFromAsar` | ligada |
| `GrantFileProtocolExtraPrivileges` | desligada |

**Fora do escopo por decisão do projeto:** atualização automática, telemetria, backup, exportação e sincronização. Não adicione nenhum desses sem revisar o requisito.

## Desenvolvimento

```powershell
npm install
npm run dev          # modo desenvolvimento (financas-dev.db)
npm test             # testes
npm run typecheck    # tipos (processo principal + interface)
npm run pack         # app empacotado sem instalador (dist\win-unpacked)
npm run dist         # tipos + testes + build + instalador (dist\Controle-Financeiro-Setup-x.y.z.exe)
```

### AppImage para Linux a partir do Windows

`npm run dist:linux` roda o electron-builder para Linux. Ele gera `dist/linux-unpacked` e baixa o runtime do AppImage, mas falha no fim porque o `mksquashfs` não existe para Windows (falha esperada).

Em seguida, `scripts/build-appimage.py` monta o AppImage em Python puro:

- escreve uma imagem SquashFS 4.0 (gzip, sem fragmentos, arquivos de propriedade de root);
- inclui `AppRun`, `.desktop` e ícone;
- junta tudo ao runtime oficial do AppImage (tipo 2).

A imagem pode ser conferida com o 7-Zip: `7z t arquivo.AppImage` deve mostrar `Type = SquashFS` e `Everything is Ok`.

O `AppRun` passa `--no-sandbox` **somente** quando o kernel bloqueia user namespaces sem privilégio (AppArmor do Ubuntu 24.04/Mint 22 ou `unprivileged_userns_clone=0`). Sem isso, o Chromium não abre dentro de um AppImage. O isolamento da interface (`contextIsolation`, sem Node, CSP, bloqueio de rede) continua igual.

### Caminho longo no Windows

O NSIS não abre arquivos com caminho acima de 260 caracteres. Se `npm run dist` falhar com `!include: could not open file`, gere o instalador a partir de uma pasta com caminho curto (por exemplo `C:\dev\controle-financeiro`) ou por uma unidade temporária:

```powershell
subst R: (Get-Location).Path
Set-Location R:\
npx electron-builder --win
Set-Location C:\
subst R: /D
```

### Assinatura

O instalador não é assinado. O Windows SmartScreen mostra um aviso na primeira execução. Para assinar, configure `win.signtoolOptions` (ou `CSC_LINK`/`CSC_KEY_PASSWORD`) no electron-builder.

## Testes

| Arquivo | Cobre |
|---|---|
| `money`, `date` | Conversão de centavos, formatos pt-BR, mês financeiro |
| `database` | Migrações, restrições e views |
| `accounts`, `transactions`, `settings` | Contas, VA/VR, lançamentos, transferências, ajustes, configurações |
| `cards`, `debts`, `investments` | Faturas, parcelas, limite, dívidas, investimentos e patrimônio |
| `planning` | Planejamento, Dashboard, relatórios |
| `integration` | Mês completo usando todos os módulos e consistência entre telas |
| `ipc` | Lista branca, remetente e validação de entrada em todos os canais |
