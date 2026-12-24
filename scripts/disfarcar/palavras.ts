/**
 * Únicas palavras que saem como estão no arquivo disfarçado: títulos, rótulos e
 * termos do banco. Qualquer outra é trocada. Na dúvida, não coloque aqui.
 */
export const PALAVRAS = new Set(
  `
  a ao aos as ate com da das de do dos e em na nas no nos o os ou para pela pelas pelo pelos por r s sem seu sua um uma
  agencia ag cc conta contas corrente poupanca cpf cnpj cep nome titular cliente banco digito
  extrato fatura faturas periodo emissao emitido data datas dia dias mes ano hora vencimento fechamento
  lancamento lancamentos historico descricao detalhes valor valores total totais subtotal
  saldo saldos anterior atual inicial final disponivel bloqueado parcial aplicado
  entrada entradas saida saidas credito creditos debito debitos deposito depositos saque saques
  transferencia transferencias transf ted doc pix qr qrs code enviado enviada enviados recebido recebida recebidos
  pagamento pagamentos pagto pgto pago pagar boleto boletos compra compras cartao cartoes parcela parcelas parc
  estorno estornos reembolso devolucao cancelamento desconto descontos ajuste
  salario provento proventos remuneracao folha beneficio
  aplicacao aplicacoes aplic resgate resgates rendimento rendimentos rend investimento investimentos cdb aut automatico automatica mais
  juros multa mora encargo encargos iof tarifa tarifas taxa taxas anuidade imposto impostos cet
  limite limites utilizado total minimo rotativo parcelado parcelamento financiamento
  cheque especial seguro internet celular aplicativo app banking eletronico rshop sispag
  pagina paginas de continua resumo observacoes aviso avisos sac ouvidoria central atendimento
  nubank itau unibanco nu
  reais real brl moeda dolar conversao cotacao internacional nacional internacionais nacionais
  segunda terca quarta quinta sexta sabado domingo feira
  date title amount category description memo identificador categoria
  `
    .split(/\s+/)
    .filter(Boolean)
)

export const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
export const MESES_CURTOS = MESES.map((m) => m.slice(0, 3))
