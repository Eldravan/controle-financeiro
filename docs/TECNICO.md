# Guia técnico — Controle Financeiro

## Stack

| Item | Versão / escolha | Motivo |
|---|---|---|
| Electron | 45 (Node 24) | App desktop; `node:sqlite` embutido, sem módulo nativo para compilar |
| Banco | SQLite via `node:sqlite` (`DatabaseSync`) | Arquivo único local, transações, views |
| Interface | React 19 + TypeScript + Tailwind 4 | |
| Gráficos | Recharts 3 | |
| Validação | zod 4 (mensagens pt-BR) | Mesmos esquemas na interface e no processo principal |
| Planilha | ExcelJS 4.4.0 (MIT), versão fixa | Validação de dados, notas, painéis congelados e formatos; usado só no processo principal |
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
    spreadsheet/        planilha Excel: layout, gerador, leitor, conversão de células, importador, checagem do .zip
    statements/         extrato e fatura do banco: leitores por banco, OFX, CSV, PDF, nomes de lojas
    profile/            leitura do tipo de imagem e redução da foto de perfil
    fileDialogs.ts      diálogos nativos de abrir/salvar (caminhos nunca saem do processo principal)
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
| 4 | Perfil opcional (nome e foto PNG até 256×256, linha única) — v1.1 |
| 5 | Parcelas de compra no cartão pagas antes do app (`paid_installments_before`) — v1.1 |
| 6 | Estornos (`invoice_credits`), categorias aprendidas e histórico de importações — v1.2 |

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
- **Despesas:** lançamentos `despesa` efetivados em contas convencionais, mais as **parcelas de cartão cuja fatura vence no período**, menos os **estornos** dessas faturas.
- **Consumo com VA/VR:** despesas em contas de benefício, mostradas à parte.
- **Não são despesa:**
  - pagamento de fatura, porque a compra já foi contada nas parcelas;
  - pagamento de dívida, que é mostrado à parte e reduz o saldo do mês;
  - aplicação, transferência e ajuste.
- **Saldo do período:** receitas − despesas − pagamentos de dívidas.
- **Patrimônio líquido:** contas (inclusive VA/VR) + investimentos − saldo devedor das dívidas − cartões a pagar. Os cartões a pagar são as parcelas de compras feitas até a data menos os estornos e os pagamentos de fatura até a data.
- **Mês financeiro:** `financialPeriod(mes, primeiroDia)` em `shared/date.ts`. É usado no histórico, nas categorias, no planejamento, no Dashboard e nos relatórios.

### Cartões (`shared/cards.ts`)

- A fatura é identificada pelo mês de vencimento.
- Se o dia de vencimento for maior que o de fechamento, o fechamento cai no mesmo mês do vencimento; senão, no mês anterior.
- Uma compra feita no dia do fechamento ou depois vai para a fatura seguinte.
- Os centavos que sobram na divisão em parcelas são distribuídos, um a um, a partir da primeira parcela (100,00 em 3x = 33,34 + 33,33 + 33,33).
- **Parcelas pagas antes do app** (`paid_installments_before`, migração 5): o valor continua dividido sobre o total e o total de parcelas, mas as primeiras *k* não são gravadas. Só as restantes viram `installments`, com a numeração original (5/10…), a partir de `first_invoice_month` — que nessas compras é o mês da primeira parcela **gravada**. Sem mês informado, é a próxima fatura em aberto a partir de hoje. Como despesa e limite saem das parcelas gravadas, as já pagas não contam em nenhum dos dois.

## Planilha Excel (v1.1)

Única saída de dados em arquivo (e uma das entradas, com os arquivos do banco), sempre num `.xlsx` que o usuário escolhe num diálogo nativo. Código em `src/main/spreadsheet` e `services/spreadsheetService.ts`.

- **Layout único:** `spreadsheet/layout.ts` define abas, colunas, tipos, listas e exemplos. O modelo, a exportação e a importação leem dele.
- **Modelo e exportação** (`workbook.ts`): aba "Comece aqui", abas de dados com cabeçalho congelado, `*` nas obrigatórias, notas, validação de dados (listas fixas numa aba oculta "Listas" e listas que apontam para os nomes de outras abas), formatos R$ e dd/mm/aaaa. A exportação acrescenta a aba "Resumo" (protegida, ignorada na importação). A planilha exportada **não é criptografada**; o manual e a tela avisam.

### Importação em duas etapas (IPC)

```
spreadsheet:analyze  → diálogo "Abrir" no main → lê o arquivo → simula tudo numa transação desfeita
                       ← resumo, problemas, duplicados e um token (uuid, uso único, 30 min)
spreadsheet:import   → { token, includeDuplicates, onlyValid }  (nunca dados ou caminho)
                       → refaz a mesma execução numa transação de verdade
```

- O `import` recusa o token se o banco mudou depois da análise (`total_changes()`), se expirou ou se já foi usado; e cancela tudo se a execução real gerar um erro que a análise não tinha.
- O `Importer` chama os mesmos serviços da interface (mesmas regras), cada linha num SAVEPOINT. Erros de serviço, zod e SQLite viram problema com aba, linha e coluna. Linhas que dependem de cadastros com erro apontam para a linha de origem.
- Saldos de dinheiro físico e VA/VR são conferidos só no fim (`withDeferredBalanceChecks`), então a ordem das linhas não importa.
- Duplicados: comparação com o que já estava no banco antes da importação (por exemplo, lançamento = data, valor, descrição normalizada e conta).

### Limites e segurança do arquivo

- `zipGuard.ts`, antes de abrir com o ExcelJS: até 10 MB; recusa OLE (com senha ou `.xls`), zip sem diretório central, mais de 2.000 entradas, entradas criptografadas, mais de 200 MB descompactados (zip bomb), macros (`vbaProject.bin`, macrosheets) e zip sem `xl/workbook.xml`.
- Até 50.000 linhas de dados. Fórmulas nunca são calculadas: usa-se só o valor em cache; fórmula sem valor vira erro da linha.
- O tamanho do arquivo é conferido antes de ler. O caminho escolhido fica no processo principal; a interface recebe só o nome.
- Um diálogo de arquivo por vez.

## Extrato e fatura do banco (v1.2)

Entrada de arquivos do banco escolhidos num diálogo nativo. Tudo é lido localmente, com regras fixas. Código em `src/main/statements`, `services/statementService.ts` e `renderer/src/features/importar`.

- **Um leitor por banco** (`statements/readers`): cada `StatementReader` reconhece o arquivo pelo **conteúdo** e devolve um `ParsedStatement` comum. Hoje: `nubankCartao` (OFX e CSV) e `itauConta` (PDF). Para outro banco, crie um leitor e registre em `readers/index.ts`; nada mais precisa saber qual é o banco.
- **PDF** (`pdfWindow.ts`, `pdf.html`): o pdf.js roda numa janela oculta isolada (sandbox, sem preload, sem Node, sem IPC), com limite de 30 s. O principal recebe só textos com posição e valida com zod.
- **Limites** (`limits.ts`): 20 MB, 20.000 linhas, 50 colunas de CSV.

### Fluxo (IPC)

```
statements:open     → diálogo "Abrir" no main → lê e reconhece o arquivo (statements:unlock se o PDF tem senha)
statements:analyze  → { accountId | cardId, invoiceMonth? } → prévia e token (uso único, 3 h). Não grava nada.
statements:import   → { token, linhas escolhidas }  (nunca valores, datas ou caminho)
statements:cancel, statements:batches, statements:undo, categoryRules:list | update | delete
```

- Arquivo e senha ficam só na memória do processo principal (`session.ts`).
- O `import` recusa o token se o banco mudou depois da análise. Se uma escolha for inválida, a análise continua valendo para o usuário corrigir.
- **Conferência** (`StatementCheck`): `confere`, `sem_total` ou `nao_confere`. O último exige `acceptMismatch`.
- **Arredondamento do banco** (`BANK_ROUNDING_CENTS`): 1 centavo de diferença é aceito na conferência e no pagamento de fatura vindo do extrato ou da planilha. Esse centavo não vira crédito na fatura seguinte. O pagamento digitado na tela não tem essa folga.
- **Parcelas:** reconhecidas pelo identificador do banco (o Nubank repete o mesmo FITID em todas as parcelas). Diferença de centavos nas parcelas 2+ vira `ajustar_parcela`.
- **Mês da fatura do Nubank:** o OFX não diz; é calculado pelo dia de fechamento do cartão, e o usuário pode trocar.
- **Desfazer:** `import_items` guarda o que cada lote criou e a situação anterior do que foi alterado.
- **Categorias:** regra aprendida (`category_rules`) → lista fixa de palavras (`merchants.ts`) → sem sugestão.

### Estornos (`invoice_credits`)

Diminuem o total da fatura e a despesa da categoria no mês do vencimento; nunca são receita. O crédito que sobra passa para a fatura seguinte (`withTotals` em `cardsRepo.ts`).

### Script de disfarce

`scripts/disfarcar` troca nomes, datas e valores de um arquivo do banco por dados inventados, mantendo o formato, para estudar um leitor novo sem ver dados reais. **Arquivos do banco, reais ou disfarçados, nunca vão para o Git** (`.gitignore`); os testes usam só dados inventados.

## Perfil (v1.1)

- Nome (até 60 letras) e foto opcionais, tabela `profile` (linha única). A foto é guardada no banco, então vai junto ao copiar o `financas.db`.
- O tipo da imagem é conferido pelo conteúdo (`profile/imageInfo.ts`: PNG, JPEG, WebP), até 5 MB e 64 megapixels, antes de decodificar.
- A redução para até 256×256 usa `nativeImage` no processo principal e grava PNG. O `nativeImage` não lê WebP: o WebP é decodificado antes numa janela oculta isolada (sandbox, sem preload, sem Node, sem IPC), que devolve um PNG.
- O resultado é conferido de novo (PNG, ≤ 256×256) antes de gravar. O caminho do arquivo original nunca é guardado.

## Limpar valores (v1.2)

`data:clearValues` (`services/dataService.ts`) apaga as tabelas de `CLEARED_TABLES` numa transação e depois roda `VACUUM`, para o conteúdo apagado sair do arquivo. Ficam `categories`, `category_rules`, `settings` e `profile`. Tabela nova precisa entrar na lista de apagar ou na de manter: um teste (`clear-data`) cobra isso.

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

**Fora do escopo por decisão do projeto:** atualização automática, telemetria, backup automático e sincronização. A única exportação permitida é a planilha `.xlsx` local, iniciada pelo usuário e salva onde ele escolher (v1.1). Não adicione nada além disso sem revisar o requisito.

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
| `ipc` | Lista branca, remetente e validação de entrada em todos os canais; canais de planilha e perfil com diálogos falsos |
| `spreadsheet`, `spreadsheet-import` | Modelo, exportação, ida e volta, cada tipo de registro, erros por linha, duplicados, transação total, arquivos maliciosos |
| `profile` | Tipo de imagem pelo conteúdo, limites, troca e remoção da foto |
| `statement-files`, `readers` | Leitura segura de OFX, CSV e PDF; leitores do Nubank e do Itaú com arquivos inventados |
| `statement-import`, `import-choices` | Prévia, parcelas, duplicados, pagamentos, desfazer, escolhas da tela |
| `invoice-credits`, `merchants`, `disfarcar` | Estornos, nomes de lojas e categorias, script de disfarce |
| `card-paid-before` | Parcelas já pagas antes do app, migração a partir da 1.0 |
