# Manual de uso — Controle Financeiro

O Controle Financeiro organiza o seu dinheiro no computador, sem internet. Não há conta, login, nuvem nem sincronização: tudo fica guardado em um único arquivo no seu Windows. A partir da versão 1.1, você também pode preencher seus dados numa planilha do Excel e trazer para o app, ou levar tudo do app para uma planilha. A partir da 1.2, o app também lê a fatura do cartão e o extrato que você baixa do banco.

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
14. [Planilha Excel](#14-planilha-excel)
15. [Extrato e fatura do banco](#15-extrato-e-fatura-do-banco)
16. [Como o app conta o dinheiro](#16-como-o-app-conta-o-dinheiro)
17. [Perguntas frequentes](#17-perguntas-frequentes)

---

## 1. Instalação

1. Execute `Controle-Financeiro-Setup-1.2.0.exe`. Se você já usa uma versão anterior, é só instalar por cima: seus dados continuam lá.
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
- **Compra que já estava em andamento:** se você começou a usar o app no meio de um parcelamento, preencha **"Parcelas já pagas antes de usar o app"**. Exemplo: TV em 10x com 4 parcelas já pagas → o app lança só da 5/10 à 10/10, a partir da próxima fatura em aberto. As 4 já pagas não contam como despesa nem ocupam limite. Na tela de cartões aparece "4 de 10 pagas antes do app".
- **Em que fatura cai:** uma compra feita no dia do fechamento ou depois vai para a fatura seguinte.
- **Quando conta como despesa:** cada parcela entra como despesa **no mês em que a fatura vence**, e não no dia da compra.
- **Limite disponível:** desconta tudo o que ainda não foi pago, inclusive parcelas futuras.
- **Pagar fatura:** escolha a conta de onde sai o dinheiro. O pagamento **não é uma nova despesa**, porque as compras já foram contadas. É possível pagar só uma parte.
- **Estorno:** quando a loja devolve o dinheiro, use o botão **Estorno**. Ele diminui a fatura e o gasto da categoria, e não conta como receita. Se sobrar crédito, passa para a fatura seguinte.
- **Importar fatura:** o app lê o arquivo da fatura do Nubank (veja [Extrato e fatura do banco](#15-extrato-e-fatura-do-banco)).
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

- **Perfil (opcional):** seu nome e uma foto (PNG, JPG ou WebP, até 5 MB) aparecem no topo do menu lateral. Sem foto, aparecem as iniciais do nome. Dá para trocar ou remover quando quiser. A foto é reduzida e guardada dentro do banco do app; o arquivo original não é usado depois.
- **Tema:** claro, escuro ou o do sistema.
- **Primeiro dia do mês financeiro:** útil se você organiza o mês pela data do salário. Por exemplo, com dia 5, "dezembro" vai de 05/12 a 04/01. Vale para o histórico, as categorias, o planejamento, o Dashboard e os relatórios.
- **Ocultar valores:** troca os valores por ••••• (útil ao compartilhar a tela). A opção fica salva.
- **Menu lateral recolhido:** mostra só os ícones no menu.
- **Planilha Excel:** baixar o modelo, importar e exportar (veja o próximo capítulo).
- **Extrato e fatura do banco:** importar, desfazer uma importação e ver as categorias aprendidas (veja o capítulo 15).
- **Privacidade e dados:** mostra onde fica o banco de dados e a versão do app.
- **Limpar valores** (em Privacidade e dados): apaga contas, cartões, lançamentos, faturas, dívidas, investimentos e planejamentos, para começar do zero. O app pede confirmação antes. As categorias, o perfil e as configurações continuam. **Não dá para desfazer:** se quiser guardar uma cópia, exporte a planilha antes.

## 14. Planilha Excel

Fica em **Configurações → Planilha Excel**. Os arquivos ficam só no seu computador, no lugar que você escolher; o app não manda nada para a internet.

### Baixar o modelo

1. Clique em **Baixar modelo** e escolha onde salvar.
2. Abra o arquivo no Excel (ou LibreOffice). A primeira aba, **Comece aqui**, explica tudo.
3. Cada aba é um tipo de dado: Contas, Cartões, Categorias, Lançamentos, Compras no cartão, Transferências, Pagamentos de fatura, Estornos no cartão, Dívidas, Pagamentos de dívidas, Investimentos, Movimentações e Valores dos investimentos.
4. Colunas com `*` são obrigatórias. Passe o mouse no cabeçalho para ler a explicação de cada coluna.
5. Onde aparece uma setinha, escolha da **lista suspensa** (tipo de conta, categoria, cartão…).
6. A linha cinza em itálico é só um **exemplo**: pode apagar ou escrever por cima. Se ficar igual, ela é ignorada.

Dicas: valores como `1.234,56` ou `R$ 1.234,56`; datas como `05/12/2026`. Comece pelas abas Contas e Cartões, porque as outras abas usam os nomes delas.

### Importar

1. Clique em **Importar planilha** e escolha o arquivo `.xlsx`.
2. O app **analisa sem gravar nada** e mostra uma prévia:
   - quantos registros novos entram em cada aba e quantos já existiam;
   - a lista de **problemas**, com aba, linha, coluna e o que corrigir. Exemplo: *Lançamentos, linha 7, Data: "31/13/2026" não é uma data válida*;
   - os **possíveis duplicados**: lançamentos iguais aos que já estão no app (mesma data, valor e descrição). Eles ficam de fora, a menos que você marque.
3. Se houver problemas, corrija no Excel, salve e importe de novo. Ou marque **Importar só as linhas válidas** (as linhas com erro, e as que dependem delas, ficam de fora).
4. Clique em **Importar**. Tudo é gravado de uma vez: se algo der errado, nada é gravado.

O que o app faz ao importar:

- Contas, cartões e categorias que já existem (mesmo nome, sem ligar para maiúsculas ou acentos) são reaproveitados.
- Valem as mesmas regras de quando você lança pela tela: parcelas de cartão, faturas, saldos e benefícios.
- Importar a mesma planilha duas vezes não duplica nada.
- Fórmulas não são executadas: o app usa o valor que o Excel já calculou.
- O app recusa arquivo acima de 10 MB ou de 50 mil linhas, arquivo com macro, com senha, ou no formato antigo `.xls`.

### Exportar

Clique em **Exportar** e escolha onde salvar. A planilha tem todos os seus dados, no mesmo formato do modelo, mais uma aba **Resumo** com saldos e patrimônio do dia (só para consulta; ela é ignorada ao importar).

> **Atenção:** a planilha exportada **não é criptografada**. Qualquer pessoa que abrir o arquivo vê seus dados. Guarde em lugar seguro e apague quando não precisar mais.

## 15. Extrato e fatura do banco

Em vez de digitar tudo, você baixa o arquivo do banco e o app lê para você. A leitura é feita **no seu computador, sem internet e sem inteligência artificial**: são regras fixas, uma para cada banco.

| Banco | O que o app lê | Formato |
|---|---|---|
| Nubank | Fatura do cartão de crédito | OFX (recomendado) ou CSV |
| Itaú | Extrato da conta | PDF |

Outros bancos e formatos são recusados com um aviso, sem gravar nada.

### Antes de começar

- Cadastre o **cartão** (com os dias certos de fechamento e vencimento) e a **conta**.
- Baixe o arquivo pelo app ou site do banco e salve no computador.
- Importe as faturas **da mais antiga para a mais nova** e, **por último, o extrato da conta**. Assim as parcelas são reconhecidas e os pagamentos encontram a fatura certa.

### Importar

1. Clique em **Importar extrato ou fatura**, em **Cartões de Crédito**, em **Receitas e Despesas** ou em **Configurações → Extrato e fatura do banco**.
2. Escolha o arquivo. Se o PDF tiver senha, o app pede; ela é usada só para abrir o arquivo e não é guardada.
3. Confira o cartão ou a conta e clique em **Ver prévia**. **Nada foi gravado ainda.**
4. Na prévia:
   - veja o **mês da fatura** (o app calcula pelo dia do fechamento; troque se não for o certo);
   - veja se aparece **Conferência certa**;
   - escolha a **categoria** das linhas que ficaram sem. Trocar a categoria de uma loja vale para as outras linhas dela;
   - desmarque o que não quiser trazer.
5. Clique em **Importar**. Tudo é gravado de uma vez: se algo der errado, nada é gravado.

### A conferência

O app soma as linhas e compara com o total ou com os saldos que o banco informou.

- **Conferência certa:** bateu. O banco às vezes arredonda 1 centavo; o app aceita e avisa.
- **Não bateu:** o app mostra a diferença e só importa se você confirmar. Confira antes com o app do banco.
- **O arquivo não traz o total:** digite o total que aparece no app do banco para conferir.

### O que o app reconhece sozinho

- **Parcelas:** a parcela 2/3 de uma compra já importada não vira compra nova. Se o banco arredondou a parcela de outro jeito, o app corrige os centavos.
- **Pagamento da fatura do Nubank no extrato:** vem como "Pagar fatura" e quita a fatura. Não conta como despesa de novo.
- **Transferência entre as suas contas** e **aplicação ou resgate:** não contam como receita nem despesa. Você escolhe a outra conta ou o investimento, que precisam estar cadastrados.
- **Estornos:** diminuem a fatura e o gasto da categoria. Não são receita.
- **Linhas repetidas:** importar o mesmo arquivo de novo não duplica nada. Se a fatura ainda estava aberta, importe outra vez depois do fechamento: só as linhas novas entram.

### O que fica de fora

- Linhas do extrato de antes da data do saldo inicial da conta.
- Pagamento de uma fatura que não está no app.
- Na fatura, a linha "Pagamento recebido": o pagamento entra pelo extrato da conta ou pelo botão **Pagar fatura**.

A prévia mostra essas linhas e o motivo.

### Categorias aprendidas

Quando você escolhe a categoria de uma loja, o app lembra na próxima importação. Em **Configurações → Extrato e fatura do banco → Categorias aprendidas** dá para trocar ou apagar. Mudar ali não altera o que já foi lançado. Essa lista fica no banco do app e **não vai na planilha exportada**.

### Desfazer

Em **Configurações → Extrato e fatura do banco → Importações feitas**, clique em **Desfazer**. O app apaga só o que aquela importação criou. Se uma fatura importada já foi paga, exclua o pagamento antes.

> **Cuidado com os arquivos do banco:** eles continuam na pasta onde você salvou, com seus dados à mostra. Depois de importar, apague ou guarde em lugar seguro.

## 16. Como o app conta o dinheiro

Para que nada seja contado duas vezes:

| Operação | É receita? | É despesa? | Mexe no saldo da conta? |
|---|---|---|---|
| Salário, venda, freelance | Sim | — | Sim (quando pago) |
| Compra paga com conta ou dinheiro | — | Sim | Sim |
| Compra no cartão de crédito | — | Sim, cada parcela no mês do vencimento da fatura | Não |
| Estorno no cartão | Não | Diminui a despesa da categoria | Não (diminui a fatura) |
| Pagamento de fatura | Não | Não | Sim |
| Transferência entre contas | Não | Não | Sim (sai de uma, entra na outra) |
| Crédito de VA/VR | Não | — | Sim (na conta do benefício) |
| Compra com VA/VR | — | Não (aparece como "consumo com VA/VR") | Sim (na conta do benefício) |
| Pagamento de dívida | Não | Não (mas reduz a sobra do mês) | Sim |
| Aplicação / resgate | Não | Não | Sim |
| Ajuste de saldo | Não | Não | Sim |
| Lançamento pendente | — | — | Não, até ser efetivado |

## 17. Perguntas frequentes

### Onde ficam os meus dados?

Em um único arquivo: `%APPDATA%\Controle Financeiro\financas.db`. O caminho exato aparece em **Configurações → Privacidade e dados**. O app não faz backup automático nem sincronização, e não envia nada para a internet. A única saída de dados é a **exportação para Excel**, que só acontece quando você clica em Exportar e escolhe onde salvar.

### Como levo meus dados para outro computador?

Duas formas:

1. **Copiar o banco:** feche o app, copie o arquivo `financas.db` para a mesma pasta no outro computador (com o app instalado e fechado). Leva tudo, inclusive o perfil e a foto.
2. **Pela planilha:** no computador antigo, **Exportar**; no novo, **Importar planilha** com esse arquivo. Leva todos os lançamentos e cadastros (o perfil e as categorias aprendidas não vão na planilha).

### Faço backup como?

O app não faz backup sozinho. Você pode guardar uma cópia do `financas.db` (com o app fechado) ou exportar para Excel de vez em quando. Lembre que a planilha não é criptografada.

### Desinstalar apaga meus dados?

Não. O arquivo de dados continua na pasta acima. Se você reinstalar, os dados voltam a aparecer.

### Atualizar o app apaga minhas categorias ou lançamentos?

Não. Tudo fica no arquivo de dados, que a atualização mantém.

### O app precisa de internet?

Não. Ele bloqueia qualquer acesso à rede.

### Posso abrir o app duas vezes?

Não: se ele já estiver aberto, a janela existente é trazida para frente.

### O saldo do app não bate com o do banco. O que faço?

Confira se há lançamentos pendentes ou faltando. Se a diferença continuar, use **Ajustar saldo** na conta.
