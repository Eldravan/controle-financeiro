// Gera o manual do usuário em PDF (npm run manual).
// 1) monta docs/manual/manual.html (ilustrações em SVG, ícones do lucide, tudo local);
// 2) abre no Electron e imprime em PDF A4: docs/Manual-Controle-Financeiro.pdf.
// Passe --previews para salvar uma imagem de cada página em docs/manual/previews.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const OUT_DIR = join(ROOT, 'docs', 'manual')
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version

// ---------- ícones (lucide, os mesmos do app) ----------
const ICON_DIR = join(ROOT, 'node_modules', 'lucide-react', 'dist', 'esm', 'icons')
const iconCache = new Map()
function icon(name, { size = 20, color = 'currentColor', stroke = 2, cls = '' } = {}) {
  if (!iconCache.has(name)) {
    let src = readFileSync(join(ICON_DIR, `${name}.mjs`), 'utf8')
    // Alguns nomes antigos só reexportam outro arquivo (ex.: triangle-alert).
    for (let hop = 0; hop < 3; hop++) {
      const alias = src.match(/export \{ default \} from '\.\/([\w-]+)\.mjs'/)
      if (!alias) break
      src = readFileSync(join(ICON_DIR, `${alias[1]}.mjs`), 'utf8')
    }
    const shapes = []
    const re = /\[\s*"(\w+)",\s*\{([^}]*)\}\s*\]/g
    let m
    while ((m = re.exec(src))) {
      const attrs = [...m[2].matchAll(/(\w+):\s*"([^"]*)"/g)]
        .filter(([, k]) => k !== 'key')
        .map(([, k, v]) => `${k}="${v}"`)
        .join(' ')
      shapes.push(`<${m[1]} ${attrs}/>`)
    }
    if (!shapes.length) throw new Error(`Ícone sem formas: ${name}`)
    iconCache.set(name, shapes.join(''))
  }
  return `<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconCache.get(name)}</svg>`
}

// ---------- paleta (a do ícone + a dos gráficos do app) ----------
const C = {
  blue: '#2563eb',
  blueDark: '#1d4ed8',
  navy: '#0f2a5f',
  orange: '#f47230',
  green: '#00a383',
  amber: '#f59e0b',
  violet: '#7c5cff',
  pink: '#ff7aa8',
  red: '#e5484d'
}

// ---------- mascote: o Banquinho (o ícone do app, com rosto) ----------
let mascotId = 0
function banquinho({ size = 120, arm = 'wave', mood = 'happy', look = 0 } = {}) {
  const id = `bq${mascotId++}`
  const eyeX = look * 2
  const mouth =
    mood === 'wow'
      ? `<ellipse cx="60" cy="47.5" rx="3.2" ry="3.8" fill="${C.navy}"/>`
      : mood === 'wink'
        ? `<path d="M53 45.5 Q60 51.5 67 45.5" fill="none" stroke="${C.navy}" stroke-width="2.6" stroke-linecap="round"/>`
        : `<path d="M52.5 45 Q60 52.5 67.5 45" fill="${C.navy}" stroke="${C.navy}" stroke-width="2" stroke-linejoin="round"/><path d="M55.5 48.6 Q60 51 64.5 48.6" fill="${C.pink}" />`
  const eyes =
    mood === 'wink'
      ? `<circle cx="${49 + eyeX}" cy="38" r="3.6" fill="${C.navy}"/><circle cx="${50.2 + eyeX}" cy="36.8" r="1.2" fill="#fff"/>
         <path d="M66 38.5 Q71 34.5 76 38.5" fill="none" stroke="${C.navy}" stroke-width="2.6" stroke-linecap="round"/>`
      : `<circle cx="${49 + eyeX}" cy="38" r="3.6" fill="${C.navy}"/><circle cx="${71 + eyeX}" cy="38" r="3.6" fill="${C.navy}"/>
         <circle cx="${50.2 + eyeX}" cy="36.8" r="1.2" fill="#fff"/><circle cx="${72.2 + eyeX}" cy="36.8" r="1.2" fill="#fff"/>`
  const limb = (d, hx, hy) =>
    `<path d="${d}" fill="none" stroke="${C.blueDark}" stroke-width="8" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#3b82f6" stroke-width="3.5" stroke-linecap="round"/><circle cx="${hx}" cy="${hy}" r="7.5" fill="#3b82f6" stroke="${C.blueDark}" stroke-width="3"/>`
  const armL = {
    wave: limb('M16 70 Q-4 62 -6 40', -6, 36),
    up: limb('M16 70 Q-4 58 -4 34', -4, 30),
    down: limb('M16 72 Q2 80 0 96', 0, 99)
  }
  const armR = {
    wave: limb('M104 72 Q120 80 120 98', 120, 101),
    point: limb('M104 70 Q122 66 132 54', 133, 51),
    up: limb('M104 70 Q124 58 124 34', 124, 30),
    down: limb('M104 72 Q118 80 120 96', 120, 99)
  }
  const arms = {
    wave: armL.wave + armR.wave,
    point: armL.down + armR.point,
    up: armL.up + armR.up,
    none: armL.down + armR.down
  }[arm]
  return `<svg class="mascot" width="${size}" height="${(size * 132) / 158}" viewBox="-18 0 158 132" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b82f6"/><stop offset="1" stop-color="${C.blueDark}"/></linearGradient></defs>
    <ellipse cx="60" cy="126" rx="38" ry="4.5" fill="#0f2a5f" opacity=".12"/>
    <rect x="44" y="110" width="11" height="14" rx="5" fill="${C.navy}"/><rect x="65" y="110" width="11" height="14" rx="5" fill="${C.navy}"/>
    ${arms}
    <rect x="12" y="8" width="96" height="108" rx="26" fill="url(#${id})"/>
    <rect x="18" y="12" width="44" height="10" rx="5" fill="#fff" opacity=".18"/>
    <path d="M60 17 L97 41 Q99 43 96 45 L24 45 Q21 43 23 41 Z" fill="#fff" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>
    <rect x="22" y="50" width="76" height="8" rx="2" fill="#fff"/>
    <rect x="27" y="62" width="10" height="30" rx="1.5" fill="#fff"/><rect x="44" y="62" width="10" height="30" rx="1.5" fill="#fff"/>
    <rect x="66" y="62" width="10" height="30" rx="1.5" fill="#fff"/><rect x="83" y="62" width="10" height="30" rx="1.5" fill="#fff"/>
    <rect x="20" y="96" width="80" height="9" rx="2" fill="#fff"/>
    <g transform="translate(0,-2)">${eyes}${mouth}</g>
    <ellipse cx="39" cy="43" rx="4" ry="2.4" fill="${C.pink}" opacity=".75"/><ellipse cx="81" cy="43" rx="4" ry="2.4" fill="${C.pink}" opacity=".75"/>
  </svg>`
}

// ---------- componentes ----------
let pageNo = 0
const toc = []

function page(body, { cls = '', footer = true } = {}) {
  pageNo++
  return `<section class="page ${cls}">
    <div class="content">${body}</div>
    ${
      footer
        ? `<div class="footer"><span class="brand">${banquinhoMini()} Controle Financeiro · Manual do usuário</span><span class="pg">${pageNo}</span></div>`
        : ''
    }
  </section>`
}

function banquinhoMini() {
  return `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="${C.blue}"/><path d="M12 4.5 L19 9 L5 9 Z" fill="#fff"/><rect x="5" y="10" width="14" height="1.6" fill="#fff"/><rect x="6.5" y="12.5" width="2" height="5" fill="#fff"/><rect x="11" y="12.5" width="2" height="5" fill="#fff"/><rect x="15.5" y="12.5" width="2" height="5" fill="#fff"/><rect x="5" y="18.4" width="14" height="1.8" fill="#fff"/></svg>`
}

function chapter(num, title, subtitle, iconName, color) {
  toc.push({ num, title, iconName, color, page: pageNo + 1 })
  return `<header class="chapter" style="--c:${color}">
    <div class="ch-badge">${icon(iconName, { size: 30, color: '#fff', stroke: 2.2 })}<span>${num}</span></div>
    <div><div class="ch-kicker">Capítulo ${num}</div><h1>${title}</h1><p class="ch-sub">${subtitle}</p></div>
  </header>`
}

function tip(text, { title = 'Dica do Banquinho', mood = 'happy', arm = 'point', color = C.blue } = {}) {
  return `<div class="tip" style="--c:${color}">
    <div class="tip-m">${banquinho({ size: 74, mood, arm })}</div>
    <div class="bubble"><b>${title}</b><p>${text}</p></div>
  </div>`
}

function callout(kind, title, text) {
  const map = {
    ok: ['circle-check', C.green],
    warn: ['triangle-alert', C.amber],
    info: ['info', C.blue],
    stop: ['octagon-alert', C.red]
  }
  const [ic, color] = map[kind]
  return `<div class="callout" style="--c:${color}">${icon(ic, { size: 22, color })}<div><b>${title}</b> ${text}</div></div>`
}

function steps(items, color = C.blue) {
  return `<ol class="steps" style="--c:${color}">${items
    .map((t, i) => `<li><span class="n">${i + 1}</span><div>${t}</div></li>`)
    .join('')}</ol>`
}

function card(iconName, color, title, body, extra = '') {
  return `<div class="card ${extra}" style="--c:${color}">
    <div class="card-h"><span class="chip-ic">${icon(iconName, { size: 20, color: '#fff' })}</span><h3>${title}</h3></div>
    <div class="card-b">${body}</div>
  </div>`
}

function mock(title, body, { w = '' } = {}) {
  return `<div class="mock" style="${w ? `width:${w}` : ''}">
    <div class="mock-bar"><i></i><i></i><i></i><span>${title}</span></div>
    <div class="mock-b">${body}</div>
  </div>`
}

const btn = (t, ic = 'plus', color = C.blue) =>
  `<span class="btn" style="--c:${color}">${icon(ic, { size: 14, color: '#fff', stroke: 2.5 })}${t}</span>`
const kbd = (t) => `<kbd>${t}</kbd>`
const ui = (t) => `<span class="ui">${t}</span>`

// ---------- páginas ----------
const pages = []

// Capa
pages.push(
  page(
    `<div class="cover">
      <div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div>
      <div class="coins">${[...Array(7)].map((_, i) => `<span class="coin c${i}">R$</span>`).join('')}</div>
      <div class="cover-top">
        <span class="pill">${icon('wifi-off', { size: 15, color: '#fff' })} 100% offline</span>
        <span class="pill">${icon('lock', { size: 15, color: '#fff' })} Seus dados ficam com você</span>
      </div>
      <div class="cover-hero">${banquinho({ size: 340, arm: 'wave', mood: 'happy' })}</div>
      <div class="cover-title">
        <div class="kicker">Manual do usuário</div>
        <h1>Controle<br>Financeiro</h1>
        <p>O guia ilustrado para organizar o seu dinheiro, passo a passo, sem complicação.</p>
      </div>
      <div class="cover-foot">Versão ${VERSION} · Windows e Linux</div>
    </div>`,
    { cls: 'cover-page', footer: false }
  )
)

// Boas-vindas + sumário (o sumário é preenchido depois)
pages.push('__TOC__')
pageNo++

// 1. Instalação
pages.push(
  page(`
  ${chapter(1, 'Instalando o app', 'Escolha o jeito que combina com você. Os três funcionam igualzinho.', 'package', C.blue)}
  <div class="grid3">
    ${card(
      'monitor',
      C.blue,
      'Windows · Instalador',
      `<p class="file">Controle-Financeiro-Setup-${VERSION}.exe</p>
       ${steps(['Dê dois cliques no arquivo.', 'Escolha a pasta e clique em <b>Instalar</b>.', 'Abra pelo menu Iniciar ou pelo atalho da área de trabalho.'])}
       <p class="small">Não precisa ser administrador.</p>`
    )}
    ${card(
      'usb',
      C.orange,
      'Windows · Portátil',
      `<p class="file">Controle-Financeiro-Portatil-${VERSION}.exe</p>
       ${steps(['Copie o arquivo para onde quiser.', 'Dê dois cliques: ele abre direto, sem instalar.'], C.orange)}
       <p class="small">Demora um pouquinho mais para abrir, porque se prepara a cada vez.</p>`
    )}
    ${card(
      'terminal',
      C.green,
      'Linux · AppImage',
      `<p class="file">Controle-Financeiro-${VERSION}-x86_64.AppImage</p>
       ${steps(
         [
           'Botão direito → <b>Propriedades</b> → <b>Permissões</b>.',
           'Marque <b>Permitir executar como programa</b>.',
           'Dê dois cliques para abrir.'
         ],
         C.green
       )}
       <p class="small">Testado para Linux Mint, Ubuntu e parecidos (64 bits).</p>`
    )}
  </div>
  <h2>${icon('shield-check', { size: 24, color: C.blue })} “O Windows protegeu o computador”?</h2>
  <div class="row">
    ${mock(
      'Windows SmartScreen',
      `<div class="smart">
        <div class="smart-title">O Windows protegeu o computador</div>
        <p>O Microsoft Defender SmartScreen impediu a inicialização de um aplicativo não reconhecido.</p>
        <p class="link">Mais informações <span class="hand">${icon('mouse-pointer-click', { size: 18, color: C.orange })}</span></p>
        <div class="smart-btns"><span class="sbtn ghost">Executar assim mesmo <span class="hand">${icon('mouse-pointer-click', { size: 18, color: C.orange })}</span></span><span class="sbtn">Não executar</span></div>
      </div>`,
      { w: '58%' }
    )}
    <div class="col">
      <p>Esse aviso aparece porque o app não tem a assinatura digital paga de uma empresa. <b>Não é um vírus.</b></p>
      ${steps(['Clique em <b>Mais informações</b>.', 'Clique em <b>Executar assim mesmo</b>.'], C.orange)}
      <p class="small">Só acontece na primeira vez.</p>
    </div>
  </div>
  ${tip('Desinstalar o app <b>não apaga</b> os seus dados. Se você reinstalar depois, tudo volta a aparecer do jeitinho que estava.', { mood: 'wink' })}
`)
)

// 2. Primeiros passos
pages.push(
  page(`
  ${chapter(2, 'Primeiros passos', 'Em cinco paradas, o app fica a sua cara.', 'rocket', C.orange)}
  <div class="road">
    ${[
      ['wallet', C.blue, 'Contas e Carteiras', 'Cadastre onde há dinheiro hoje: banco, conta digital, dinheiro físico, VA, VR.'],
      ['credit-card', C.violet, 'Cartões de Crédito', 'Limite, dia de fechamento e dia de vencimento.'],
      ['piggy-bank', C.orange, 'Dívidas e Investimentos', 'O que você já deve e o que já tem aplicado.'],
      ['plus', C.green, 'Nova movimentação', 'Registre o dia a dia: gastos, salário, transferências.'],
      ['target', C.pink, 'Planejamento Mensal', 'Quando quiser, crie limites e metas para o mês.']
    ]
      .map(
        ([ic, color, t, d], i) => `<div class="stop" style="--c:${color}">
          <div class="stop-dot">${icon(ic, { size: 26, color: '#fff' })}<span>${i + 1}</span></div>
          <div class="stop-t"><b>${t}</b><p>${d}</p></div>
        </div>`
      )
      .join('')}
  </div>
  <h2>${icon('sparkles', { size: 24, color: C.orange })} Truques que facilitam a vida</h2>
  <div class="grid2">
    <div class="trick">
      <div class="keypad">${['1', '2', '3', '4', '5'].map((k) => `<kbd>${k}</kbd>`).join('')}<span class="arrow">${icon('arrow-right', { size: 22, color: C.orange })}</span><span class="money">R$ 123,45</span></div>
      <p><b>Valores só com números.</b> Digite <code>12345</code> e o app entende <b>R$ 123,45</b>. Sem vírgula, sem ponto.</p>
    </div>
    <div class="trick">
      <div class="keypad">${kbd('Ctrl')}<span class="plus">+</span>${kbd('N')}<span class="arrow">${icon('arrow-right', { size: 22, color: C.orange })}</span>${btn('Nova movimentação')}</div>
      <p><b>Atalho de teclado.</b> Abre a janela de nova movimentação de qualquer tela.</p>
    </div>
    <div class="trick">
      <div class="keypad"><span class="roundbtn">${icon('eye-off', { size: 20, color: C.blue })}</span><span class="arrow">${icon('arrow-right', { size: 22, color: C.orange })}</span><span class="money hidden">R$ •••••</span></div>
      <p><b>Ocultar valores.</b> O olho, no canto superior direito, esconde todos os números. Ótimo ao compartilhar a tela.</p>
    </div>
    <div class="trick">
      <div class="keypad"><span class="roundbtn">${icon('sun', { size: 20, color: C.amber })}</span><span class="roundbtn dark">${icon('moon', { size: 20, color: '#c7d2fe' })}</span></div>
      <p><b>Tema claro ou escuro.</b> O sol/lua alterna na hora. Datas aparecem sempre como <b>DD/MM/AAAA</b>.</p>
    </div>
  </div>
  ${tip('Não precisa cadastrar tudo de uma vez! Comece só pelas contas e vá completando aos poucos.', { arm: 'wave' })}
`)
)

// 3. Contas e carteiras
pages.push(
  page(`
  ${chapter(3, 'Contas e carteiras', 'Cada lugar onde mora um pouquinho do seu dinheiro.', 'wallet', C.blue)}
  <div class="chips">
    ${[
      ['landmark', 'Conta corrente'],
      ['piggy-bank', 'Poupança'],
      ['laptop', 'Conta digital'],
      ['banknote', 'Dinheiro físico'],
      ['wallet', 'Carteira'],
      ['utensils', 'Vale-alimentação'],
      ['utensils', 'Vale-refeição'],
      ['gift', 'Carteira de benefícios'],
      ['coins', 'Outra conta']
    ]
      .map(([ic, t]) => `<span class="chip">${icon(ic, { size: 16, color: C.blue })}${t}</span>`)
      .join('')}
  </div>
  <h2>${icon('scale', { size: 24, color: C.blue })} Como o saldo é calculado</h2>
  <div class="equation">
    <div class="eq-box" style="--c:${C.blue}"><small>Saldo inicial</small><b>R$ 1.000,00</b><span>na data que você informou</span></div>
    <div class="eq-op">+</div>
    <div class="eq-box" style="--c:${C.green}"><small>Entradas pagas</small><b>R$ 3.000,00</b><span>salário, transferências recebidas…</span></div>
    <div class="eq-op">−</div>
    <div class="eq-box" style="--c:${C.orange}"><small>Saídas pagas</small><b>R$ 1.250,00</b><span>contas, compras, saques…</span></div>
    <div class="eq-op">=</div>
    <div class="eq-box result"><small>Saldo atual</small><b>R$ 2.750,00</b><span>sempre calculado na hora</span></div>
  </div>
  <p class="center small">Valores de exemplo. Editou ou apagou um lançamento? O saldo se corrige sozinho.</p>
  <div class="grid2">
    ${card(
      'refresh-cw',
      C.violet,
      'Ajustar saldo',
      `<p>O saldo do app não bate com o do banco? Use <b>Ajustar saldo</b> e digite o valor real. O app cria um ajuste com a diferença.</p>
       ${callout('info', 'Importante:', 'o ajuste <b>não</b> conta como receita nem como despesa.')}`
    )}
    ${card(
      'archive',
      C.amber,
      'Arquivar ou excluir',
      `<p><b>Arquivar</b> esconde a conta das listas, mas guarda todo o histórico.</p>
       <p><b>Excluir</b> só funciona em conta sem nenhuma movimentação.</p>`
    )}
  </div>
  <div class="grid2">
    ${callout('ok', 'Dinheiro disponível', '= bancos + dinheiro físico. VA e VR ficam separados, porque só servem para comida.')}
    ${callout('warn', 'Pode ficar negativo?', 'Conta bancária pode (cheque especial). Dinheiro físico e benefícios, não.')}
  </div>
`)
)

// 4. Lançamentos
pages.push(
  page(`
  ${chapter(4, 'Receitas, despesas e transferências', 'O dia a dia do seu dinheiro, num só botão.', 'arrow-left-right', C.green)}
  <div class="row">
    ${mock(
      'Nova movimentação',
      `<div class="tabs"><span class="tab on" style="--c:${C.orange}">Despesa</span><span class="tab">Receita</span><span class="tab">Transferência</span></div>
       <div class="field"><label>Valor</label><div class="input big">R$ 45,90</div></div>
       <div class="field2"><div class="field"><label>Data</label><div class="input">11/12/2026</div></div><div class="field"><label>Categoria</label><div class="input">${icon('utensils', { size: 13, color: C.orange })} Mercado</div></div></div>
       <div class="field"><label>Descrição</label><div class="input">Feira da semana</div></div>
       <div class="field2"><div class="field"><label>Pago com</label><div class="input">${icon('landmark', { size: 13, color: C.blue })} Banco</div></div><div class="field"><label>Status</label><div class="input"><span class="dot" style="background:${C.green}"></span> Pago</div></div></div>
       <div class="mock-actions"><span class="sbtn ghost">Cancelar</span>${btn('Salvar', 'check')}</div>`,
      { w: '52%' }
    )}
    <div class="col">
      <div class="kind" style="--c:${C.orange}">${icon('circle-arrow-down', { size: 26, color: C.orange })}<div><b>Despesa</b><p>Saiu dinheiro: mercado, conta de luz, cinema. Em “Pago com” aparecem também os cartões, com as parcelas.</p></div></div>
      <div class="kind" style="--c:${C.green}">${icon('circle-arrow-up', { size: 26, color: C.green })}<div><b>Receita</b><p>Entrou dinheiro: salário, freelance, venda.</p></div></div>
      <div class="kind" style="--c:${C.blue}">${icon('arrow-left-right', { size: 26, color: C.blue })}<div><b>Transferência</b><p>Dinheiro mudando de lugar entre contas suas (ex.: saque). <b>Não é receita nem despesa.</b></p></div></div>
    </div>
  </div>
  <h2>${icon('calendar-days', { size: 24, color: C.green })} Pago ou pendente?</h2>
  <div class="grid2">
    <div class="status-card" style="--c:${C.green}">${icon('circle-check', { size: 34, color: C.green })}<div><b>Pago</b><p>Já aconteceu. Mexe no saldo da conta na hora.</p></div></div>
    <div class="status-card" style="--c:${C.amber}">${icon('calendar-days', { size: 34, color: C.amber })}<div><b>Pendente</b><p>Ainda vai acontecer (uma conta a pagar, um valor a receber). <b>Não mexe no saldo</b> até ser confirmado.</p></div></div>
  </div>
  <p>Quando o pendente acontecer, abra <b>Receitas e Despesas</b> e use ${ui('Confirmar pagamento')} ou ${ui('Confirmar recebimento')}: você escolhe a conta e a data.</p>
  ${tip('Na tela <b>Receitas e Despesas</b> dá para filtrar por período, tipo, status, categoria, conta ou cartão, e ainda buscar pelo texto da descrição.', { title: 'Achou rapidinho!', mood: 'wow' })}
`)
)

// 5. VA/VR + Categorias
pages.push(
  page(`
  ${chapter(5, 'Vale-alimentação e vale-refeição', 'Dinheiro de uso restrito merece um cantinho só dele.', 'utensils', C.orange)}
  <div class="flow">
    <div class="flow-step" style="--c:${C.violet}">${icon('gift', { size: 30, color: C.violet })}<b>Cadastre</b><p>Crie uma conta do tipo VA ou VR com o valor mensal e o dia do crédito.</p></div>
    <div class="flow-arrow">${icon('arrow-right', { size: 26, color: '#94a3b8' })}</div>
    <div class="flow-step" style="--c:${C.green}">${icon('hand-coins', { size: 30, color: C.green })}<b>Registre o crédito</b><p>Quando cair, use <b>Registrar crédito</b> na conta. Não é receita.</p></div>
    <div class="flow-arrow">${icon('arrow-right', { size: 26, color: '#94a3b8' })}</div>
    <div class="flow-step" style="--c:${C.orange}">${icon('utensils', { size: 30, color: C.orange })}<b>Use</b><p>Compra no VA/VR = despesa paga com a conta do benefício.</p></div>
  </div>
  ${callout('info', 'Fica separado:', 'as compras com VA/VR aparecem como <b>“Consumo com VA/VR”</b>, à parte das despesas com o seu dinheiro. Se passou o dia do crédito e você ainda não registrou, o app avisa.')}

  <div class="divider"></div>

  ${chapter(6, 'Categorias', 'Gavetinhas para entender para onde vai o dinheiro.', 'tags', C.violet)}
  <div class="row">
    <div class="col">
      <p>O app já vem com categorias de receita e de despesa, e você pode criar, editar e excluir as suas, com cor e ícone.</p>
      <p>A tela mostra quanto foi gasto em cada categoria no mês, separando <b>dinheiro</b>, <b>cartão</b> e <b>VA/VR</b>.</p>
      ${callout('warn', 'Atenção:', 'categoria que já tem lançamentos não pode ser excluída.')}
    </div>
    <div class="catlist">
      ${[
        ['utensils', C.orange, 'Mercado', 62],
        ['receipt', C.blue, 'Contas da casa', 45],
        ['star', C.violet, 'Lazer', 28],
        ['package', C.green, 'Compras', 18]
      ]
        .map(
          ([ic, color, t, w]) => `<div class="cat"><span class="chip-ic" style="--c:${color}">${icon(ic, { size: 16, color: '#fff' })}</span><span class="cat-t">${t}</span><span class="cat-bar"><i style="width:${w}%;background:${color}"></i></span></div>`
        )
        .join('')}
      <p class="small center">Ilustração de exemplo</p>
    </div>
  </div>
  ${tip('As categorias também são usadas no <b>Planejamento Mensal</b>, para dar um limite de gastos a cada uma.', { arm: 'point', mood: 'happy' })}
`)
)

// 7. Cartões
const monthsTl = ['Dez', 'Jan', 'Fev', 'Mar']
pages.push(
  page(`
  ${chapter(7, 'Cartões de crédito', 'Compra hoje, conta no mês em que a fatura vence.', 'credit-card', C.violet)}
  <div class="row">
    <div class="ccard">
      <div class="cc-chip"></div>
      <div class="cc-name">Meu cartão</div>
      <div class="cc-row"><span>Fecha dia <b>3</b></span><span>Vence dia <b>10</b></span></div>
      <div class="cc-lim">Limite R$ 5.000,00</div>
    </div>
    <div class="col">
      <p>No cadastro, informe <b>nome</b>, <b>limite</b>, <b>dia de fechamento</b> e <b>dia de vencimento</b>. O app mostra como fica o calendário da fatura.</p>
      <p>Para comprar, use <b>Nova movimentação</b> → Despesa → escolha o cartão em “Pago com” e o número de parcelas (até 24x).</p>
    </div>
  </div>
  <h2>${icon('calendar-days', { size: 24, color: C.violet })} Exemplo: TV em 3x de R$ 300,00</h2>
  <div class="timeline">
    ${monthsTl
      .map(
        (m, i) => `<div class="tl-col">
          <div class="tl-m">${m}</div>
          ${i === 0 ? `<div class="tl-ev buy">${icon('credit-card', { size: 15, color: '#fff' })} Compra em 05/12</div>` : '<div class="tl-ev empty"></div>'}
          ${i > 0 ? `<div class="tl-ev due">Fatura vence 10/${String(i).padStart(2, '0')}<b>Parcela ${i}/3 · R$ 300</b></div>` : '<div class="tl-ev note">Comprou depois do fechamento (dia 3): vai para a fatura seguinte</div>'}
        </div>`
      )
      .join('')}
  </div>
  <div class="grid2">
    ${callout('ok', 'Despesa no mês certo:', 'cada parcela conta como despesa no mês em que a fatura <b>vence</b>, e não no dia da compra.')}
    ${callout('info', 'Limite disponível', 'desconta tudo o que ainda não foi pago, inclusive as parcelas futuras.')}
  </div>
  ${callout('info', 'Parcelamento que já estava andando?', 'Ao cadastrar, preencha <b>“Parcelas já pagas antes de usar o app”</b>. TV em 10x com 4 já pagas → o app lança só da <b>5/10 à 10/10</b>. As já pagas não contam como despesa nem ocupam limite.')}
  ${card(
    'receipt',
    C.green,
    'Pagar a fatura',
    `<p>Escolha a conta de onde sai o dinheiro. Dá para pagar só uma parte. O pagamento <b>não é uma nova despesa</b>: as compras já foram contadas, e contar de novo seria contar duas vezes.</p>
     <p class="small">Depois que a fatura de uma compra é paga, só a descrição, a categoria e as observações dela podem ser alteradas.</p>`
  )}
`)
)

// 8. Dívidas + 9. Investimentos
pages.push(
  page(`
  ${chapter(8, 'Dívidas', 'Acompanhe cada parcela até a palavra mais bonita: quitada!', 'piggy-bank', C.red)}
  <div class="row">
    <div class="col">
      <p>Cadastre <b>nome</b>, <b>credor</b>, valor original, valor devido hoje, juros mensais (opcional) e as parcelas.</p>
      <p><b>Pagar:</b> escolha a conta (ou “pago fora das contas do app”) e diga quanto abateu da dívida. O resto é considerado juros e encargos.</p>
      <p>O credor mandou um saldo novo? Use ${ui('Atualizar saldo devedor')}.</p>
    </div>
    <div class="debt">
      <div class="debt-h"><b>Empréstimo</b><span class="tag ok">${icon('circle-check', { size: 13, color: C.green })} Quitada</span></div>
      <div class="meter"><i style="width:100%;background:${C.green}"></i></div>
      <div class="debt-r"><span>12 de 12 parcelas</span><span>R$ 0,00 devendo</span></div>
      <p class="small center">Ilustração de exemplo</p>
    </div>
  </div>
  ${callout('info', 'Pagamento de dívida não é despesa', 'mas reduz a sobra do mês, porque o dinheiro saiu da conta.')}

  <div class="divider"></div>

  ${chapter(9, 'Investimentos e patrimônio', 'Ver o dinheiro trabalhando por você.', 'trending-up', C.green)}
  <div class="grid3 tight">
    ${card('plus', C.green, 'Aplicar', '<p>Dinheiro sai da conta e vai para o investimento.</p>')}
    ${card('refresh-cw', C.blue, 'Atualizar valor', '<p>Informe o valor do extrato e o app calcula o rendimento em R$ e em %.</p>')}
    ${card('circle-arrow-down', C.orange, 'Resgatar', '<p>Dinheiro volta do investimento para a conta.</p>')}
  </div>
  ${callout('ok', 'Aplicar e resgatar só mudam o dinheiro de lugar:', 'não são despesa nem receita.')}
  <div class="formula">
    <span class="f-t">Patrimônio líquido =</span>
    <span class="f plus">contas + VA/VR</span><span class="f plus">+ investimentos</span><span class="f minus">− dívidas</span><span class="f minus">− cartões a pagar</span>
  </div>
  ${tip('Já tinha dinheiro aplicado antes de usar o app? No cadastro, marque <b>“já estava investido”</b>: o investimento entra sem tirar dinheiro de nenhuma conta.', { mood: 'wink', arm: 'point', title: 'Dica de ouro' })}
`)
)

// 10. Planejamento
pages.push(
  page(`
  ${chapter(10, 'Planejamento mensal', 'Combine com você mesmo quanto quer gastar, e acompanhe.', 'target', C.pink)}
  <p>Em <b>Planejamento Mensal</b>, escolha o mês e clique em ${btn('Criar planejamento')}. Defina o que quiser (deixe R$ 0,00 no que não for usar):</p>
  <div class="grid2">
    ${card('wallet', C.blue, 'Limite de gastos do mês', '<p>O teto de tudo o que você quer gastar.</p>')}
    ${card('tags', C.violet, 'Limites por categoria', '<p>A soma não pode passar do limite total. Ao lado aparece quanto você gastou no mês anterior.</p>')}
    ${card('piggy-bank', C.green, 'Meta de economia', '<p>Comparada com a sobra: receitas − despesas − pagamentos de dívidas.</p>')}
    ${card('trending-up', C.orange, 'Meta de investimento', '<p>Comparada com aplicações − resgates do mês.</p>')}
  </div>
  <h2>${icon('flag', { size: 24, color: C.pink })} As cores do semáforo</h2>
  <div class="meters">
    ${[
      ['Mercado', 52, C.green, 'circle-check', 'Dentro do limite', 'abaixo de 80%'],
      ['Lazer', 89, C.amber, 'triangle-alert', 'Perto do limite', 'de 80% a 100%'],
      ['Compras', 112, C.red, 'octagon-alert', 'Limite ultrapassado', 'acima de 100%']
    ]
      .map(
        ([t, pct, color, ic, label, when]) => `<div class="m-row">
          <span class="m-t">${t}</span>
          <span class="meter big"><i style="width:${Math.min(pct, 100)}%;background:${color}"></i><em style="left:58%"></em></span>
          <span class="m-p">${pct}%</span>
          <span class="m-s" style="color:${color}">${icon(ic, { size: 16, color })} ${label}</span>
          <span class="m-w">${when}</span>
        </div>`
      )
      .join('')}
  </div>
  <p class="small">O tracinho na barra mostra quanto do mês já passou, para comparar o ritmo dos gastos. Ilustração de exemplo.</p>
  <div class="grid2">
    ${callout('info', 'Conta o quê?', 'dinheiro e parcelas de cartão. O consumo com VA/VR aparece à parte e não gasta os limites.')}
    ${callout('ok', 'Copiar do mês anterior', 'reaproveita limites e metas. <b>Excluir</b> apaga só o planejamento, nunca os lançamentos.')}
  </div>
  ${tip('Cor nunca vem sozinha: cada estado tem também um ícone e um texto. Assim fica fácil de ler mesmo impresso em preto e branco.', { mood: 'wink', arm: 'up' })}
`)
)

// 11. Dashboard + 12. Relatórios
const bars = [
  [62, 48],
  [58, 52],
  [70, 46],
  [64, 60],
  [72, 50],
  [68, 44]
]
pages.push(
  page(`
  ${chapter(11, 'Dashboard', 'Tudo o que importa, numa olhada só.', 'layout-dashboard', C.blue)}
  ${mock(
    'Dashboard',
    `<div class="dash">
      ${[
        ['wallet', C.blue, 'Disponível'],
        ['circle-arrow-up', C.green, 'Receitas'],
        ['circle-arrow-down', C.orange, 'Despesas'],
        ['scale', C.violet, 'Saldo do mês'],
        ['landmark', C.navy, 'Patrimônio']
      ]
        .map(([ic, color, t]) => `<div class="stat">${icon(ic, { size: 16, color })}<small>${t}</small><b>R$ •••</b></div>`)
        .join('')}
    </div>
    <div class="dash2">
      <div class="minichart">${bars
        .map(([a, b]) => `<div class="pair"><i style="height:${a}%;background:#257de0"></i><i style="height:${b}%;background:#f47230"></i></div>`)
        .join('')}</div>
      <div class="upc"><b>${icon('calendar-days', { size: 14, color: C.blue })} Próximos vencimentos</b>
        <div class="upc-i"><span class="dot" style="background:${C.red}"></span>Atrasados</div>
        <div class="upc-i"><span class="dot" style="background:${C.amber}"></span>Próximos 30 dias</div>
        <div class="upc-i"><span class="dot" style="background:${C.violet}"></span>Faturas de cartão</div>
      </div>
    </div>`
  )}
  <p>Você vê os números do mês, receitas × despesas dos últimos 6 meses, os <b>próximos vencimentos</b>, os maiores gastos, a situação do planejamento, saldos de VA/VR, dívidas, cartões, investimentos e a evolução do patrimônio.</p>

  <div class="divider"></div>

  ${chapter(12, 'Relatórios', 'Olhar para trás para decidir melhor daqui pra frente.', 'chart-column', C.orange)}
  <div class="chips">
    ${['3 meses', '6 meses', '12 meses', 'Este ano', 'Ano passado', 'Personalizado (até 24 meses)']
      .map((t, i) => `<span class="chip ${i === 1 ? 'on' : ''}">${t}</span>`)
      .join('')}
  </div>
  <div class="grid2">
    <ul class="checks">
      ${['Totais, taxa de economia e quanto foi investido', 'Receitas × despesas por mês', 'Gastos por forma de pagamento', 'Gastos e receitas por categoria']
        .map((t) => `<li>${icon('check', { size: 16, color: C.green, stroke: 3 })}${t}</li>`)
        .join('')}
    </ul>
    <ul class="checks">
      ${['Gastos por cartão de crédito', 'Créditos e consumo de VA/VR', 'Evolução do patrimônio líquido', 'Botão <b>Ver em tabela</b> em todo gráfico']
        .map((t) => `<li>${icon('check', { size: 16, color: C.green, stroke: 3 })}${t}</li>`)
        .join('')}
    </ul>
  </div>
  ${tip('Passe o mouse sobre as barras dos gráficos para ver o valor exato de cada mês.', { arm: 'point', mood: 'happy' })}
`)
)

// 13. Configurações
pages.push(
  page(`
  ${chapter(13, 'Configurações', 'Deixe o app do seu jeito.', 'settings', C.navy)}
  <div class="grid2">
    ${card('sun', C.amber, 'Tema', '<p>Claro, escuro ou o mesmo do sistema.</p>')}
    ${card('eye-off', C.blue, 'Ocultar valores', '<p>Troca os valores por ••••• e a escolha fica salva.</p>')}
    ${card('sliders-horizontal', C.violet, 'Menu lateral recolhido', '<p>Mostra só os ícones no menu, sobrando mais espaço.</p>')}
    ${card('shield-check', C.green, 'Privacidade e dados', '<p>Mostra onde fica o arquivo de dados. O botão <b>Limpar valores</b> apaga tudo o que foi lançado, depois de você confirmar, e mantém as categorias.</p>')}
    ${card('circle-user-round', C.pink, 'Perfil', '<p>Seu nome e uma foto (PNG, JPG ou WebP, até 5 MB) no topo do menu. Sem foto, aparecem as iniciais. Tudo opcional.</p>')}
    ${card('file-spreadsheet', C.green, 'Planilha Excel', '<p>Baixar o modelo, importar e exportar. Tem um capítulo só para ela, logo a seguir.</p>')}
    ${card('landmark', '#0f766e', 'Extrato e fatura do banco', '<p>Importar, desfazer e ver as categorias aprendidas. Veja o capítulo 15.</p>')}
    ${card('tags', C.orange, 'Categorias aprendidas', '<p>O app lembra a categoria de cada loja. Dá para trocar ou apagar.</p>')}
  </div>
  <h2>${icon('calendar-days', { size: 24, color: C.navy })} Primeiro dia do mês financeiro</h2>
  <div class="row">
    <div class="col">
      <p>Seu salário cai no dia 5? Então faz sentido o seu “mês” começar no dia 5.</p>
      <p>Com o dia <b>5</b>, “dezembro” vai de <b>05/12 a 04/01</b>.</p>
      <p class="small">Vale para o histórico, as categorias, o planejamento, o Dashboard e os relatórios.</p>
    </div>
    <div class="calendar">
      <div class="cal-h"><span>Dezembro</span><span>Janeiro</span></div>
      <div class="cal-g">
        ${['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d) => `<i class="wd">${d}</i>`).join('')}
        ${(() => {
          // dezembro de 2026 começa numa terça; mostra 01/12 a 09/01
          const out = ['', '']
          for (let d = 1; d <= 31; d++) out.push(`${d}|dez`)
          for (let d = 1; d <= 9; d++) out.push(`${d}|jan`)
          return out
            .map((v) => {
              if (!v) return '<i></i>'
              const [d, m] = v.split('|')
              const n = Number(d)
              const inMonth = (m === 'dez' && n >= 5) || (m === 'jan' && n <= 4)
              const edge = (m === 'dez' && n === 5) || (m === 'jan' && n === 4)
              return `<i class="${inMonth ? 'in' : 'out'} ${edge ? 'edge' : ''} ${m}">${d}</i>`
            })
            .join('')
        })()}
      </div>
      <div class="cal-legend"><span class="sw in"></span> mês financeiro “dezembro”</div>
    </div>
  </div>
  ${tip('Mudou de ideia? Pode trocar o dia quando quiser: os lançamentos não mudam, só a forma de agrupar os meses.', { mood: 'happy', arm: 'wave' })}
`)
)


// 14. Planilha Excel
const XL = '#1d6f42'
const xlTabs = ['Comece aqui', 'Contas', 'Cartões', 'Categorias', 'Lançamentos', 'Compras no cartão', 'Dívidas', '…']
pages.push(
  page(`
  ${chapter(14, 'Planilha Excel', 'Preencha no Excel, confira a prévia e traga tudo para o app.', 'file-spreadsheet', XL)}
  <p>Tem muita coisa para cadastrar? Em <b>Configurações → Planilha Excel</b> você baixa um <b>modelo</b>, preenche no Excel (ou LibreOffice) com calma e importa tudo de uma vez. Os arquivos ficam <b>só no seu computador</b>, no lugar que você escolher.</p>
  <div class="xl">
    <div class="xl-bar"><span class="xl-logo">${icon('file-spreadsheet', { size: 15, color: '#fff' })}</span> Modelo-Controle-Financeiro.xlsx</div>
    <div class="xl-banner">LANÇAMENTOS — uma linha por receita ou despesa paga com conta ou dinheiro.</div>
    <table class="xl-grid">
      <tr class="xl-cols"><td></td><td>A</td><td>B</td><td>C</td><td>D</td><td>E</td><td>F</td></tr>
      <tr class="xl-head"><td>2</td><td>Data *</td><td>Tipo *</td><td>Descrição *</td><td>Valor *</td><td>Categoria</td><td>Conta</td></tr>
      <tr class="xl-ex"><td>3</td><td>05/12/2026</td><td>Despesa</td><td>Mercado do mês</td><td>R$ 450,00</td><td>Mercado</td><td>Nubank</td></tr>
      <tr><td>4</td><td>06/12/2026</td><td class="xl-sel">Receita <span class="xl-dd">${icon('chevron-down', { size: 12, color: '#334155', stroke: 2.5 })}</span>
        <div class="xl-list"><i>Despesa</i><i class="on">Receita</i><i>Crédito de VA/VR</i><i>Ajuste de saldo</i></div></td><td>Salário</td><td>R$ 3.000,00</td><td>Salário</td><td>Nubank</td></tr>
      <tr><td>5</td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
      <tr><td>6</td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
      <tr><td>7</td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
      <tr><td>8</td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
    </table>
    <div class="xl-tabs">${xlTabs.map((t, i) => `<span class="${i === 4 ? 'on' : ''}">${t}</span>`).join('')}</div>
  </div>
  <div class="grid2">
    ${callout('info', 'Uma aba para cada coisa:', 'contas, cartões, categorias, lançamentos, compras no cartão, transferências, dívidas, investimentos… A aba <b>Comece aqui</b> explica tudo.')}
    ${callout('ok', 'Listas suspensas:', 'onde aparece a setinha, é só escolher (tipo, categoria, conta, cartão). Nada de digitar errado!')}
  </div>
  ${steps(
    [
      'Clique em ' + btn('Baixar modelo', 'download', XL) + ' e escolha onde salvar.',
      'Comece pelas abas <b>Contas</b> e <b>Cartões</b>: as outras abas usam os nomes delas.',
      'Colunas com <b>*</b> são obrigatórias. Passe o mouse no cabeçalho para ler a explicação.',
      'A linha <i>cinza em itálico</i> é só um exemplo: pode apagar ou escrever por cima.'
    ],
    XL
  )}
  ${tip('Valores podem ser <b>1.234,56</b> ou <b>R$ 1.234,56</b>, e datas como <b>05/12/2026</b>. Pode preencher as linhas na ordem que quiser.', { mood: 'happy', arm: 'point', color: XL })}
`)
)

pages.push(
  page(`
  <h2>${icon('upload', { size: 24, color: XL })} Importar: primeiro a prévia, depois a gravação</h2>
  <p>Clique em ${btn('Importar planilha', 'upload', C.blue)} e escolha o arquivo. O app <b>analisa sem gravar nada</b> e mostra o que vai acontecer:</p>
  ${mock(
    'Prévia da importação',
    `<div class="pv-file">${icon('file-spreadsheet', { size: 15, color: '#64748b' })} meus-dados.xlsx</div>
     <div class="pv-warn">${icon('triangle-alert', { size: 15, color: '#b45309' })} 2 problemas encontrados. Corrija na planilha e escolha de novo, ou importe só as linhas válidas.</div>
     <table class="pv">
       <tr><th>Aba</th><th>Novos</th><th>Já existiam</th><th>Duplicados</th><th>Com erro</th></tr>
       <tr><td>Contas</td><td class="g">3</td><td>–</td><td>–</td><td>–</td></tr>
       <tr><td>Lançamentos</td><td class="g">58</td><td>–</td><td class="a">1</td><td class="r">2</td></tr>
     </table>
     <table class="pv">
       <tr><th>Aba</th><th>Linha</th><th>Coluna</th><th>O que corrigir</th></tr>
       <tr><td>Lançamentos</td><td>7</td><td>Data</td><td>“31/13/2026” não é uma data válida. Use DD/MM/AAAA.</td></tr>
       <tr><td>Lançamentos</td><td>12</td><td>Conta</td><td>A conta “Inter” não existe na aba Contas nem no app.</td></tr>
     </table>
     <div class="pv-check"><span class="box">${icon('check', { size: 11, color: '#fff', stroke: 3 })}</span> Importar só as linhas válidas</div>
     <div class="mock-actions"><span class="btn ghost">Cancelar</span>${btn('Importar 58 registros', 'upload', C.blue)}</div>`
  )}
  <div style="height:12px"></div>
  <div class="grid3 tight">
    ${card('list-checks', C.blue, 'Problemas', '<p>Cada um diz a <b>aba, a linha e a coluna</b>. Corrija no Excel, salve e importe de novo.</p>')}
    ${card('copy', C.amber, 'Duplicados', '<p>Lançamento igual a um que já está no app fica de fora, a menos que você marque.</p>')}
    ${card('shield-check', C.green, 'Tudo ou nada', '<p>Se algo der errado na gravação, <b>nada</b> é gravado. Importar duas vezes não duplica.</p>')}
  </div>
  <h2>${icon('file-down', { size: 24, color: XL })} Exportar</h2>
  <div class="row">
    <div class="col">
      <p>${btn('Exportar', 'file-spreadsheet', XL)} cria uma planilha com <b>todos os seus dados</b>, no mesmo formato do modelo, mais a aba <b>Resumo</b> com saldos e patrimônio do dia.</p>
      <p class="small">Serve para olhar no Excel, guardar uma cópia ou levar os dados para outro computador (é só importar lá).</p>
    </div>
  </div>
  ${callout('warn', 'A planilha exportada não é criptografada.', 'Quem abrir o arquivo vê seus dados. Guarde em lugar seguro e apague quando não precisar mais.')}
  ${callout('stop', 'Por segurança, o app recusa:', 'arquivos acima de 10 MB ou de 50 mil linhas, com macro, com senha ou no formato antigo .xls. Fórmulas não são executadas: vale o valor que o Excel já calculou.')}
`)
)

// 15. Extrato e fatura do banco
const BK = '#0f766e'
pages.push(
  page(`
  ${chapter(15, 'Extrato e fatura do banco', 'O banco já anotou tudo. O app lê para você.', 'landmark', BK)}
  <p>Baixe o arquivo do banco, escolha no app e confira. A leitura acontece <b>no seu computador</b>, sem internet e sem inteligência artificial.</p>
  <div class="grid2">
    ${card('credit-card', C.violet, 'Nubank', '<p>Fatura do cartão em <b>OFX</b> (melhor) ou <b>CSV</b>.</p>')}
    ${card('landmark', C.orange, 'Itaú', '<p>Extrato da conta em <b>PDF</b>. Se tiver senha, o app pede e não guarda.</p>')}
  </div>
  ${steps(
    [
      'Cadastre antes o <b>cartão</b> (com fechamento e vencimento certos) e a <b>conta</b>.',
      'Em <b>Cartões de Crédito</b> ou <b>Receitas e Despesas</b>, clique em ' + btn('Importar extrato ou fatura', 'upload', C.blue) + '.',
      'Escolha o arquivo, confira o cartão ou a conta e clique em ' + ui('Ver prévia') + '.',
      'Escolha as categorias que faltam, desmarque o que não quiser e clique em <b>Importar</b>.'
    ],
    BK
  )}
  ${mock(
    'Prévia da importação',
    `<div class="pv-file">${icon('file-text', { size: 15, color: '#64748b' })} fatura-exemplo.ofx · Vencimento: janeiro de 2027</div>
     <div class="pv-ok">${icon('circle-check', { size: 15, color: '#15803d' })} Conferência certa: a soma bate com o total do banco.</div>
     <table class="pv">
       <tr><th>Data</th><th>Descrição</th><th>Valor</th><th>Tipo</th><th>Categoria</th></tr>
       <tr><td>08/12/2026</td><td>Mercado Exemplo</td><td class="r">− R$ 120,00</td><td>Compra</td><td>Mercado</td></tr>
       <tr><td>10/12/2026</td><td>Loja Inventada</td><td class="r">− R$ 60,00</td><td>Compra</td><td class="a">Escolher categoria</td></tr>
       <tr><td>12/12/2026</td><td>Estorno Loja Inventada</td><td class="g">+ R$ 20,00</td><td>Estorno</td><td>Vestuário</td></tr>
     </table>
     <div class="mock-actions"><span class="btn ghost">Cancelar</span>${btn('Importar 3 linhas', 'upload', C.blue)}</div>`
  )}
  ${tip('Comece pela fatura <b>mais antiga</b> e deixe o <b>extrato da conta por último</b>. Assim eu reconheço as parcelas e cada pagamento acha a sua fatura.', { mood: 'happy', arm: 'point', color: BK })}
`)
)

pages.push(
  page(`
  <h2>${icon('list-checks', { size: 24, color: BK })} O app confere a soma</h2>
  <div class="grid3 tight">
    ${card('circle-check', C.green, 'Bateu', '<p>Pode importar. O banco às vezes arredonda <b>1 centavo</b>: o app aceita e avisa.</p>')}
    ${card('triangle-alert', C.amber, 'Não bateu', '<p>O app mostra a diferença e só importa se você confirmar.</p>')}
    ${card('circle-help', C.blue, 'Sem total', '<p>Digite o total que aparece no app do banco para conferir.</p>')}
  </div>
  <h2>${icon('sparkles', { size: 24, color: BK })} O que ele reconhece sozinho</h2>
  <div class="grid2">
    ${card('layers', C.violet, 'Parcelas', '<p>A 2/3 de uma compra já importada <b>não vira compra nova</b>.</p>')}
    ${card('receipt', C.green, 'Pagamento da fatura', '<p>No extrato, vem como <b>Pagar fatura</b> e não conta como gasto de novo.</p>')}
    ${card('arrow-left-right', C.blue, 'Entre suas contas', '<p>Transferência, aplicação e resgate não são receita nem despesa.</p>')}
    ${card('copy', C.amber, 'Repetidas', '<p>Importou o mesmo arquivo outra vez? <b>Nada duplica.</b></p>')}
  </div>
  <h2>${icon('tags', { size: 24, color: BK })} Ele aprende com você</h2>
  <p>Escolheu a categoria de uma loja? Na próxima fatura ela já vem pronta. Para trocar ou apagar, vá em <b>Configurações → Extrato e fatura do banco → Categorias aprendidas</b>. Essa lista não vai na planilha exportada.</p>
  ${callout('ok', 'Importou errado?', 'Em <b>Importações feitas</b>, na mesma tela, clique em <b>Desfazer</b>. Só sai o que aquela importação criou. Se a fatura já foi paga, exclua o pagamento antes.')}
  ${callout('info', 'O que fica de fora:', 'linhas de antes da data do saldo inicial da conta e pagamentos de faturas que não estão no app. A prévia mostra o motivo.')}
  ${callout('warn', 'Cuidado com os arquivos do banco.', 'Eles continuam na pasta onde você salvou. Depois de importar, apague ou guarde em lugar seguro.')}
  ${tip('A fatura ainda está aberta? Pode importar mesmo assim. Depois do fechamento, importe de novo: só entram as linhas novas.', { mood: 'wink', arm: 'wave', color: BK })}
`)
)

// 16. Como o app conta
const Y = (t = 'Sim') => `<span class="yes">${icon('check', { size: 14, color: C.green, stroke: 3 })} ${t}</span>`
const N = (t = 'Não') => `<span class="no">${icon('x', { size: 14, color: C.red, stroke: 3 })} ${t}</span>`
const D = '<span class="dash-c">—</span>'
pages.push(
  page(`
  ${chapter(16, 'Como o app conta o dinheiro', 'A regra de ouro: nada é contado duas vezes.', 'scale', C.green)}
  <table class="rules">
    <thead><tr><th>Operação</th><th>É receita?</th><th>É despesa?</th><th>Mexe no saldo da conta?</th></tr></thead>
    <tbody>
      <tr><td>${icon('circle-arrow-up', { size: 16, color: C.green })} Salário, venda, freelance</td><td>${Y()}</td><td>${D}</td><td>${Y('Sim, quando pago')}</td></tr>
      <tr><td>${icon('banknote', { size: 16, color: C.orange })} Compra com conta ou dinheiro</td><td>${D}</td><td>${Y()}</td><td>${Y()}</td></tr>
      <tr><td>${icon('credit-card', { size: 16, color: C.violet })} Compra no cartão</td><td>${D}</td><td>${Y('Sim, cada parcela no mês do vencimento')}</td><td>${N()}</td></tr>
      <tr><td>${icon('receipt', { size: 16, color: C.violet })} Pagamento de fatura</td><td>${N()}</td><td>${N()}</td><td>${Y()}</td></tr>
      <tr><td>${icon('arrow-left-right', { size: 16, color: C.blue })} Transferência entre contas</td><td>${N()}</td><td>${N()}</td><td>${Y('Sim, sai de uma e entra na outra')}</td></tr>
      <tr><td>${icon('gift', { size: 16, color: C.violet })} Crédito de VA/VR</td><td>${N()}</td><td>${D}</td><td>${Y('Sim, na conta do benefício')}</td></tr>
      <tr><td>${icon('utensils', { size: 16, color: C.orange })} Compra com VA/VR</td><td>${D}</td><td>${N('Não: é “consumo com VA/VR”')}</td><td>${Y('Sim, na conta do benefício')}</td></tr>
      <tr><td>${icon('piggy-bank', { size: 16, color: C.red })} Pagamento de dívida</td><td>${N()}</td><td>${N('Não, mas reduz a sobra do mês')}</td><td>${Y()}</td></tr>
      <tr><td>${icon('trending-up', { size: 16, color: C.green })} Aplicação ou resgate</td><td>${N()}</td><td>${N()}</td><td>${Y()}</td></tr>
      <tr><td>${icon('refresh-cw', { size: 16, color: C.blue })} Ajuste de saldo</td><td>${N()}</td><td>${N()}</td><td>${Y()}</td></tr>
      <tr><td>${icon('calendar-days', { size: 16, color: C.amber })} Lançamento pendente</td><td>${D}</td><td>${D}</td><td>${N('Não, até ser confirmado')}</td></tr>
    </tbody>
  </table>
  <div class="why">
    <div class="why-m">${banquinho({ size: 110, mood: 'wow', arm: 'up' })}</div>
    <div class="bubble big"><b>Por que pagar a fatura não é despesa?</b>
      <p>Imagine uma pizza de R$ 60 no cartão. Ela já virou despesa quando a fatura venceu. Se o pagamento da fatura também contasse, o app diria que você gastou R$ 120 com uma pizza só! Por isso o pagamento só tira o dinheiro da conta.</p>
    </div>
  </div>
`)
)

// 16. Seus dados + trocar de computador
pages.push(
  page(`
  ${chapter(17, 'Seus dados, sua privacidade', 'Tudo fica no seu computador. Ponto.', 'shield-check', C.blue)}
  <div class="grid3 tight">
    ${card('wifi-off', C.blue, 'Sem internet', '<p>O app bloqueia qualquer acesso à rede. Não há conta, login nem nuvem.</p>')}
    ${card('hard-drive', C.violet, 'Um único arquivo', '<p>Tudo fica em <b>financas.db</b>, no seu computador.</p>')}
    ${card('eye-off', C.green, 'Nada é enviado', '<p>Sem rastreamento nem estatísticas. Só sai o que <b>você</b> exportar para Excel.</p>')}
  </div>
  <h2>${icon('folder-open', { size: 24, color: C.blue })} Onde fica o arquivo</h2>
  <table class="paths">
    <tr><td>${icon('monitor', { size: 18, color: C.blue })} Windows</td><td><code>%APPDATA%\\Controle Financeiro\\financas.db</code></td></tr>
    <tr><td>${icon('terminal', { size: 18, color: C.green })} Linux</td><td><code>~/.config/Controle Financeiro/financas.db</code></td></tr>
  </table>
  <p class="small">O caminho exato aparece em <b>Configurações → Privacidade e dados</b>. No Linux a pasta <code>.config</code> é oculta: aperte ${kbd('Ctrl')} + ${kbd('H')} no gerenciador de arquivos.</p>

  <h2>${icon('laptop', { size: 24, color: C.orange })} Trocar de computador</h2>
  <div class="move">
    <div class="pc">${icon('laptop', { size: 46, color: C.blue, stroke: 1.6 })}<small>computador antigo</small></div>
    <div class="move-arrow"><span class="file-chip">${icon('hard-drive', { size: 15, color: '#fff' })} financas.db</span><i></i></div>
    <div class="pc">${icon('usb', { size: 40, color: C.orange, stroke: 1.6 })}<small>pendrive</small></div>
    <div class="move-arrow"><i></i></div>
    <div class="pc">${icon('monitor', { size: 46, color: C.green, stroke: 1.6 })}<small>computador novo</small></div>
  </div>
  ${steps(
    [
      '<b>Feche o app</b> no computador antigo.',
      'Copie o <b>financas.db</b> para um pendrive. Se existirem <b>financas.db-wal</b> e <b>financas.db-shm</b> ao lado, copie os três.',
      'No computador novo, instale o app, <b>abra uma vez e feche</b> (isso cria a pasta).',
      'Cole o arquivo na pasta, substituindo o que estiver lá. Apague <b>-wal</b> e <b>-shm</b> antigos dessa pasta, se houver.',
      'Abra o app: está tudo lá! Funciona entre Windows e Linux, nos dois sentidos.'
    ],
    C.orange
  )}
  <div class="grid2">
    ${callout('stop', 'Substituir apaga o que havia no destino.', 'O app não junta dados de dois computadores: escolha um como principal.')}
    ${callout('warn', 'Guarde a cópia com cuidado:', 'o arquivo não é criptografado. Use a mesma versão do app (ou uma mais nova) no destino.')}
  </div>
  <p class="small">${icon('file-spreadsheet', { size: 14, color: '#1d6f42' })} Outro caminho: <b>Exportar</b> no computador antigo e <b>Importar planilha</b> no novo (capítulo 14). Leva lançamentos e cadastros; o perfil, a foto e as categorias aprendidas não vão na planilha.</p>
`)
)

// 17. Perguntas frequentes + contracapa
const faq = [
  ['O app precisa de internet?', 'Não. Ele funciona inteiro sem internet e bloqueia qualquer acesso à rede.'],
  ['Atualizar ou desinstalar apaga meus dados?', 'Não. Lançamentos e categorias ficam no arquivo de dados, que continua na pasta.'],
  ['Posso abrir o app duas vezes?', 'Não: se ele já estiver aberto, a janela que já existe vem para a frente.'],
  ['O saldo do app não bate com o do banco.', 'Confira se há lançamentos pendentes ou faltando. Se a diferença continuar, use <b>Ajustar saldo</b> na conta.'],
  ['O app faz backup?', 'Não sozinho, de propósito: nada sai sem você pedir. Para ter uma cópia, guarde o <b>financas.db</b> (com o app fechado) ou use <b>Exportar</b> na Planilha Excel.'],
  ['Errei um lançamento. E agora?', 'Edite ou exclua no histórico de <b>Receitas e Despesas</b>. Os saldos e relatórios se corrigem na hora.']
]
pages.push(
  page(`
  ${chapter(18, 'Perguntas frequentes', 'As dúvidas que mais aparecem, respondidas.', 'circle-help', C.violet)}
  <div class="faq">
    ${faq
      .map(
        ([q, a], i) => `<div class="qa" style="--c:${[C.blue, C.orange, C.green, C.violet, C.pink, C.amber][i]}">
          <div class="q">${icon('circle-help', { size: 20, color: [C.blue, C.orange, C.green, C.violet, C.pink, C.amber][i] })}<b>${q}</b></div>
          <p>${a}</p>
        </div>`
      )
      .join('')}
  </div>
  <div class="bye">
    <div class="bye-m">${banquinho({ size: 150, arm: 'wave', mood: 'wink' })}</div>
    <div class="bye-t">
      <h2>Pronto! Agora é com você.</h2>
      <p>Um lançamento por dia já faz uma diferença enorme. Bons planos e boas economias!</p>
    </div>
  </div>
`)
)

// ---------- sumário ----------
const tocHtml = page(`
  <div class="hello">
    <div class="hello-m">${banquinho({ size: 170, arm: 'wave', mood: 'happy' })}</div>
    <div class="bubble big hello-b">
      <b>Oi! Eu sou o Banquinho.</b>
      <p>Vou te acompanhar neste manual. O Controle Financeiro organiza o seu dinheiro <b>no seu computador, sem internet</b>: não tem conta, login, nuvem nem sincronização. Seus dados são só seus.</p>
    </div>
  </div>
  <h2 class="toc-h">${icon('list-checks', { size: 26, color: C.blue })} O que tem aqui dentro</h2>
  <div class="toc">
    ${toc
      .map(
        (t) => `<div class="toc-i" style="--c:${t.color}">
          <span class="toc-n">${icon(t.iconName, { size: 18, color: '#fff' })}</span>
          <span class="toc-t"><small>${t.num}</small>${t.title}</span>
          <span class="toc-dots"></span><span class="toc-p">${t.page}</span>
        </div>`
      )
      .join('')}
  </div>
`)
// O sumário foi numerado como página 2 antes dos capítulos; corrige o número no rodapé.
const tocFixed = tocHtml.replace(/<span class="pg">\d+<\/span>/, '<span class="pg">2</span>')
pages[pages.indexOf('__TOC__')] = tocFixed

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'manual.css'), 'utf8')
const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>Manual do usuário · Controle Financeiro</title>
<style>${css}</style></head>
<body>${pages.join('\n')}</body></html>`

mkdirSync(OUT_DIR, { recursive: true })
const htmlPath = join(OUT_DIR, 'manual.html')
writeFileSync(htmlPath, html)
console.log('HTML:', htmlPath, `(${pageNo} páginas)`)

const pdfPath = join(ROOT, 'docs', 'Manual-Controle-Financeiro.pdf')
const electron = (await import('electron')).default
const args = [join(ROOT, 'scripts', 'manual', 'render.cjs'), htmlPath, pdfPath]
if (process.argv.includes('--previews')) args.push(join(OUT_DIR, 'previews'))
const r = spawnSync(electron, args, { stdio: 'inherit' })
process.exit(r.status ?? 1)
