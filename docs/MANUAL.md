# Manual de uso — Controle Financeiro

O Controle Financeiro organiza o seu dinheiro no computador, sem internet. Não há conta, login, nuvem nem sincronização: tudo fica guardado em um único arquivo no seu Windows.

## Sumário

1. [Instalação](#1-instalação)
2. [Primeiros passos](#2-primeiros-passos)
3. [Contas e carteiras](#3-contas-e-carteiras)
4. [Receitas, despesas e transferências](#4-receitas-despesas-e-transferências)
5. [Vale-alimentação e vale-refeição](#5-vale-alimentação-e-vale-refeição)
6. [Categorias](#6-categorias)
7. [Cartões de crédito](#7-cartões-de-crédito)
8. [Dívidas](#8-dívidas)
9. [Investimentos e patrimônio](#9-investimentos-e-patrimônio)
10. [Planejamento mensal](#10-planejamento-mensal)
11. [Dashboard](#11-dashboard)
12. [Relatórios](#12-relatórios)
13. [Configurações](#13-configurações)
14. [Como o app conta o dinheiro](#14-como-o-app-conta-o-dinheiro)
15. [Perguntas frequentes](#15-perguntas-frequentes)

---

## 1. Instalação

1. Execute `Controle-Financeiro-Setup-1.0.0.exe`.
2. O Windows pode mostrar o aviso "O Windows protegeu o computador", porque o instalador não tem assinatura digital de uma empresa. Clique em **Mais informações** e depois em **Executar assim mesmo**.
3. Escolha a pasta de instalação. Não é preciso ser administrador: o app é instalado só para o seu usuário.
4. Ao final, o app fica disponível no menu Iniciar e na área de trabalho.

**Desinstalar:** Configurações do Windows → Aplicativos → Controle Financeiro → Desinstalar. **Os seus dados não são apagados** ao desinstalar (veja [onde ficam os dados](#onde-ficam-os-meus-dados)).

## 2. Primeiros passos

Na primeira vez, o Dashboard mostra uma tela de boas-vindas. Uma ordem sugerida:

1. **Contas e Carteiras:** cadastre cada lugar onde há dinheiro (banco, conta digital, dinheiro em espécie, VA, VR) com o saldo de hoje.
2. **Cartões de Crédito:** cadastre os cartões com limite, dia de fechamento e dia de vencimento.
3. **Dívidas** e **Investimentos:** informe o que você já deve e o que já tem aplicado.
4. A partir daí, registre o dia a dia pelo botão **Nova movimentação**, no topo do menu lateral.
5. Quando quiser, crie um **Planejamento Mensal** com limites e metas.

Dicas gerais:

- Valores são digitados só com números: `12345` vira **R$ 123,45**. Para valores negativos (só onde é permitido), digite `-`.
- Datas aparecem como DD/MM/AAAA.
- O ícone de olho, no canto superior direito, oculta todos os valores da tela.
- O ícone de sol ou lua alterna entre tema claro e escuro.

## 3. Contas e carteiras

Tipos disponíveis: conta corrente, conta poupança, conta digital, dinheiro físico, carteira, vale-alimentação, vale-refeição, carteira de benefícios e outra conta.

- **Saldo inicial e data:** o saldo que a conta tinha na data informada. Lançamentos com data anterior não são aceitos nessa conta.
- **Saldo atual:** é sempre calculado (saldo inicial + movimentações pagas). Editar ou excluir um lançamento corrige o saldo na hora.
- **Ajustar saldo:** quando o saldo do app não bate com o do banco, use **Ajustar saldo** e informe o valor real. O app cria um ajuste com a diferença. **O ajuste não conta como receita nem como despesa.**
- **Dinheiro disponível** = bancos + dinheiro físico. VA/VR ficam separados.
- Dinheiro físico e benefícios não podem ficar negativos. Contas bancárias podem (cheque especial).
- **Arquivar** esconde a conta das listas sem apagar o histórico. **Excluir** só é possível em conta sem movimentações.

## 4. Receitas, despesas e transferências

Use **Nova movimentação** (menu lateral) e escolha a aba:

- **Despesa:** valor, data, descrição, onde foi pago, categoria, status (pago ou pendente) e forma de pagamento. Em "Pago com" também aparecem os cartões de crédito; escolhendo um cartão, você define o número de parcelas.
- **Receita:** salário, freelance, vendas etc. Pode ficar **pendente** (a receber).
- **Transferência:** move dinheiro entre duas contas suas, como banco → carteira ou saque. **Não é receita nem despesa.**

Lançamentos **pendentes** não mexem no saldo. Para confirmar, use **Confirmar pagamento** (ou **Confirmar recebimento**) no histórico: você escolhe a conta e a data.

A tela **Receitas e Despesas** mostra o histórico de tudo, com filtros por período, tipo, status, categoria, conta ou cartão e busca por texto.

## 5. Vale-alimentação e vale-refeição

- Cadastre o VA ou VR como conta do tipo correspondente, informando o valor mensal e o dia do crédito.
- Quando o crédito cair, registre-o pelo botão **Registrar crédito** da conta. O crédito **não é receita**: é um benefício de uso restrito.
- Compras com VA/VR são registradas como despesa paga com a conta do benefício. Elas aparecem como **"Consumo com VA/VR"**, separadas das despesas com o seu dinheiro.
- Se passou o dia do crédito e ele ainda não foi registrado, o app avisa.

## 6. Categorias

O app já vem com categorias de receita e despesa, e você pode criar, editar e excluir as suas. A tela mostra quanto foi gasto em cada categoria no mês, separando dinheiro, cartão e VA/VR. Categorias que já têm lançamentos não podem ser excluídas.

## 7. Cartões de crédito

- **Cadastro:** nome, limite, dia de fechamento e dia de vencimento. O app mostra como fica o calendário da fatura.
- **Compras:** registre pela **Nova movimentação**, escolhendo o cartão em "Pago com" e o número de parcelas (até 24x pela tela).
- **Em que fatura cai:** uma compra feita no dia do fechamento ou depois vai para a fatura seguinte.
- **Quando conta como despesa:** cada parcela entra como despesa **no mês em que a fatura vence**, e não no dia da compra.
- **Limite disponível:** desconta tudo o que ainda não foi pago, inclusive parcelas futuras.
- **Pagar fatura:** escolha a conta de onde sai o dinheiro. O pagamento **não é uma nova despesa**, porque as compras já foram contadas. É possível pagar só uma parte.
- Depois de pagar a fatura de uma compra, só a descrição, a categoria e as observações dessa compra podem ser alteradas.

## 8. Dívidas

- **Cadastro:** nome, credor, valor original, valor devido hoje, juros mensais (opcional) e parcelas (total, valor e quantas já foram pagas antes do app).
- **Pagamento:** escolha a conta ou "pago fora das contas do app". Informe quanto do pagamento abateu a dívida; o restante é considerado juros e encargos.
- **Atualizar saldo devedor:** quando o credor informar um novo saldo (juros, renegociação), use **Atualizar saldo devedor**.
- A dívida aparece como **quitada** quando o saldo chega a zero.
- Pagamentos de dívida **não são despesas**, mas reduzem o "saldo do mês" (a sobra), porque o dinheiro saiu.

## 9. Investimentos e patrimônio

- **Cadastro:** nome, instituição, tipo (reserva de emergência, poupança, CDB, Tesouro Direto, LCI/LCA, fundos, ações, ETFs, FIIs, criptomoedas, outros) e data da aplicação. O valor inicial pode sair de uma conta ou ser marcado como **"já estava investido"**, sem mexer nas contas.
- **Aplicar** e **Resgatar** apenas mudam o dinheiro de lugar: **não são despesa nem receita**.
- **Atualizar valor atual:** informe quanto o investimento vale segundo o extrato. O app calcula o rendimento em R$ e em %.
- **Patrimônio líquido** = contas + VA/VR + investimentos − dívidas − cartões a pagar. O gráfico mostra a evolução no fim de cada mês.

## 10. Planejamento mensal

Em **Planejamento Mensal**, escolha o mês e clique em **Criar planejamento**:

- **Limite de gastos do mês.**
- **Limites por categoria.** A soma deles não pode passar do limite total. Ao lado de cada categoria aparece quanto você gastou nela no mês anterior.
- **Meta de economia**, comparada com a sobra do mês: receitas − despesas − pagamentos de dívidas.
- **Meta de investimento**, comparada com as aplicações − resgates do mês.

Deixe em R$ 0,00 o que não quiser definir.

O realizado é calculado pelos lançamentos e conta dinheiro e parcelas de cartão. O consumo com VA/VR aparece à parte e não gasta os limites.

Os estados aparecem com cor, ícone e texto:

| Estado | Quando |
|---|---|
| Dentro do limite | abaixo de 80% |
| Perto do limite | de 80% a 100% |
| Limite ultrapassado | acima de 100% |

O traço nas barras mostra quanto do mês já passou, para comparar o ritmo dos gastos. **Copiar do mês anterior** reaproveita limites e metas. **Excluir** remove o planejamento sem tocar nos lançamentos.

## 11. Dashboard

O Dashboard reúne:

- os números do mês: dinheiro disponível, receitas, despesas, saldo do mês e patrimônio;
- o gráfico de receitas × despesas dos últimos 6 meses;
- os **próximos vencimentos**: lançamentos pendentes e faturas, atrasados e dos próximos 30 dias;
- os maiores gastos do mês e a situação do planejamento;
- os saldos de VA/VR, dívidas, cartões a pagar e investimentos;
- a evolução do patrimônio líquido.

## 12. Relatórios

Escolha o período: 3, 6 ou 12 meses, este ano, ano passado ou personalizado (até 24 meses). Os relatórios mostram:

- os totais: receitas, despesas, saldo, taxa de economia e quanto foi investido;
- receitas × despesas por mês;
- gastos por forma de pagamento: dinheiro e conta, cartão, VA/VR;
- gastos e receitas por categoria;
- gastos por cartão de crédito;
- créditos e consumo de VA/VR;
- a evolução do patrimônio líquido.

Passe o mouse sobre as barras para ver os valores. Cada gráfico tem **Ver em tabela**.

## 13. Configurações

- **Tema:** claro, escuro ou o do sistema.
- **Primeiro dia do mês financeiro:** útil se você organiza o mês pela data do salário. Por exemplo, com dia 5, "dezembro" vai de 05/12 a 04/01. Vale para o histórico, as categorias, o planejamento, o Dashboard e os relatórios.
- **Ocultar valores:** troca os valores por ••••• (útil ao compartilhar a tela). A opção fica salva.
- **Menu lateral recolhido:** mostra só os ícones no menu.
- **Privacidade e dados:** mostra onde fica o banco de dados e a versão do app.

## 14. Como o app conta o dinheiro

Para que nada seja contado duas vezes:

| Operação | É receita? | É despesa? | Mexe no saldo da conta? |
|---|---|---|---|
| Salário, venda, freelance | Sim | — | Sim (quando pago) |
| Compra paga com conta ou dinheiro | — | Sim | Sim |
| Compra no cartão de crédito | — | Sim, cada parcela no mês do vencimento da fatura | Não |
| Pagamento de fatura | Não | Não | Sim |
| Transferência entre contas | Não | Não | Sim (sai de uma, entra na outra) |
| Crédito de VA/VR | Não | — | Sim (na conta do benefício) |
| Compra com VA/VR | — | Não (aparece como "consumo com VA/VR") | Sim (na conta do benefício) |
| Pagamento de dívida | Não | Não (mas reduz a sobra do mês) | Sim |
| Aplicação / resgate | Não | Não | Sim |
| Ajuste de saldo | Não | Não | Sim |
| Lançamento pendente | — | — | Não, até ser efetivado |

## 15. Perguntas frequentes

### Onde ficam os meus dados?

Em um único arquivo: `%APPDATA%\Controle Financeiro\financas.db`. O caminho exato aparece em **Configurações → Privacidade e dados**. O app não faz backup, exportação nem sincronização desse arquivo, e não envia nada para a internet.

### Desinstalar apaga meus dados?

Não. O arquivo de dados continua na pasta acima. Se você reinstalar, os dados voltam a aparecer.

### O app precisa de internet?

Não. Ele bloqueia qualquer acesso à rede.

### Posso abrir o app duas vezes?

Não: se ele já estiver aberto, a janela existente é trazida para frente.

### O saldo do app não bate com o do banco. O que faço?

Confira se há lançamentos pendentes ou faltando. Se a diferença continuar, use **Ajustar saldo** na conta.
