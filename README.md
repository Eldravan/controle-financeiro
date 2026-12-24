# Controle Financeiro

Gerenciador financeiro pessoal para desktop, 100% offline. Os dados ficam somente neste computador, em um banco SQLite local. Sem conta, nuvem, telemetria ou sincronização. A única saída de dados é a planilha Excel que você mesmo exporta.

- **Manual de uso:** [docs/MANUAL.md](docs/MANUAL.md)
- **Guia técnico:** [docs/TECNICO.md](docs/TECNICO.md)

## Instalação

- **Windows (instalador):** `dist\Controle-Financeiro-Setup-1.2.0.exe` (instala só para o seu usuário, sem pedir administrador). Desinstalar não apaga os dados.
- **Windows (portátil):** `dist\Controle-Financeiro-Portatil-1.2.0.exe` abre direto, sem instalar.
- **Linux (Mint, Ubuntu etc.):** `dist/Controle-Financeiro-1.2.0-x86_64.AppImage`. No Linux, marque como executável (botão direito → Propriedades → Permissões → "Permitir executar como programa", ou `chmod +x`) e dê dois cliques. Os dados ficam em `~/.config/Controle Financeiro/financas.db`.

Quem já usa a 1.0 ou a 1.1 pode instalar a 1.2 por cima (ou abrir o portátil/AppImage novo): o mesmo `financas.db` é usado e atualizado automaticamente, sem perder nada.

## Novidades

### 1.2.0

- **Extrato e fatura do banco:** o app lê a fatura do cartão Nubank (OFX ou CSV) e o extrato da conta do Itaú (PDF), no próprio computador, sem internet e sem inteligência artificial. Mostra uma prévia, confere a soma com o banco e só grava depois do seu ok.
- **Sem duplicar:** reconhece parcelas, pagamentos de fatura, transferências e linhas já importadas. Dá para desfazer uma importação inteira.
- **Categorias aprendidas:** o app lembra a categoria que você escolheu para cada loja.
- **Estornos no cartão:** diminuem a fatura e o gasto da categoria, sem virar receita. Também entram na planilha.
- **Limpar valores:** em Configurações, apaga tudo o que foi lançado, com confirmação, e mantém as categorias.

### 1.1.0

- **Planilha Excel:** baixar um modelo com instruções e listas prontas, importar com prévia (erros por linha, duplicados, "só as linhas válidas", tudo ou nada) e exportar todos os dados. Arquivos só locais, escolhidos por você.
- **Perfil:** nome e foto opcionais no topo do menu lateral.
- **Cartão:** "parcelas já pagas antes de usar o app" em compras parceladas em andamento (ex.: 10x com 4 pagas → lança só da 5/10 à 10/10).
- Correção: digitar a data de uma compra no cartão não derruba mais a tela.

### 1.0.0

- Primeira versão: contas, VA/VR, lançamentos, cartões, dívidas, investimentos, planejamento, Dashboard e relatórios.

## Requisitos para desenvolvimento

- Node.js 24 ou superior
- Windows 10/11

## Comandos

```powershell
npm install          # instala as dependências
npm run dev          # abre o app em modo desenvolvimento (banco: financas-dev.db)
npm run start        # compila e abre a versão de produção (banco: financas.db)
npm test             # testes automatizados
npm run typecheck    # checagem de tipos
npm run pack         # app empacotado sem instalador (dist\win-unpacked)
npm run dist         # tipos + testes + build + instalador NSIS e .exe portátil
npm run dist:linux   # AppImage para Linux (funciona também a partir do Windows)
npm run manual       # manual ilustrado em PDF: docs/Manual-Controle-Financeiro.pdf
```

Se `npm run dist` falhar com `could not open file` no NSIS, o caminho da pasta passou de 260 caracteres: veja "Caminho longo no Windows" no [guia técnico](docs/TECNICO.md).

## Onde ficam os dados

`%APPDATA%\Controle Financeiro\financas.db`. O banco é criado e migrado automaticamente na primeira execução.

## Arquitetura

| Camada | Pasta | Papel |
|---|---|---|
| Interface | `src/renderer` | React + Tailwind. Sem acesso a Node nem ao banco. |
| Ponte | `src/preload` | Expõe somente `window.api.invoke` com lista branca de canais. |
| IPC | `src/main/ipc` | Valida remetente e entrada (zod) e chama os serviços. |
| Regras de negócio | `src/main/services` | Lógica financeira, testável sem Electron. |
| Persistência | `src/main/db` | SQLite embutido (`node:sqlite`), migrações versionadas. |
| Compartilhado | `src/shared` | Tipos, esquemas, contrato IPC, dinheiro e datas. |

### Regras de precisão

- Todo valor monetário é armazenado em **centavos inteiros**.
- Saldos de contas **não são armazenados**: a view `account_balances` calcula o saldo inicial mais as movimentações efetivadas. Editar ou excluir um lançamento recalcula tudo automaticamente.
- Datas são guardadas como `AAAA-MM-DD` e exibidas como `DD/MM/AAAA`.

### Segurança

`contextIsolation`, `sandbox`, `nodeIntegration: false`, protocolo próprio `app://` com Content Security Policy restritiva, bloqueio de qualquer requisição de rede, nenhuma permissão concedida, navegação ou janelas externas negadas, IPC com remetente validado e entrada validada por zod, e executável com Electron Fuses endurecidas. Detalhes no [guia técnico](docs/TECNICO.md#segurança).

## Fases

- [x] **Fase 1:** fundação (projeto, SQLite, migrações, IPC, layout, navegação, configurações)
- [x] **Fase 2:** contas e carteiras, receitas, despesas, transferências, categorias, VA e VR
- [x] **Fase 3:** cartões, faturas, parcelamentos, dívidas
- [x] **Fase 4:** investimentos e evolução patrimonial
- [x] **Fase 5:** planejamento, dashboard e relatórios
- [x] **Fase 6:** qualidade, instalador e documentação final
