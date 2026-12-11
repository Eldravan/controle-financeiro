// Processo Electron que transforma o manual HTML em PDF (A4) e, opcionalmente,
// salva uma imagem de cada página para revisão.
// Uso: electron scripts/manual/render.cjs <manual.html> <saida.pdf> [pasta-previews]
const { app, BrowserWindow, session } = require('electron')
const { writeFileSync, mkdirSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { pathToFileURL } = require('node:url')

const [htmlPath, pdfPath, previewDir] = process.argv.slice(2).filter((a) => !a.startsWith('--')).slice(-3)
const PAGE_W = 794 // A4 a 96 dpi
const PAGE_H = 1123

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  // O manual é 100% local: qualquer pedido que não seja file:// é bloqueado.
  session.defaultSession.webRequest.onBeforeRequest((details, cb) => {
    cb({ cancel: !details.url.startsWith('file:') && !details.url.startsWith('data:') })
  })
  const win = new BrowserWindow({
    show: false,
    width: PAGE_W,
    height: PAGE_H,
    useContentSize: true,
    webPreferences: { sandbox: true, contextIsolation: true, javascript: true }
  })
  await win.loadURL(pathToFileURL(resolve(htmlPath)).href)
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)')

  // Cada página ganha um zoom (até 1,2x) para ocupar bem a folha, sem estourar.
  await win.webContents.executeJavaScript(`
    (() => {
      const used = (p) => {
        const inner = p.querySelector('.content')
        const top = p.getBoundingClientRect().top
        let worst = 0
        inner.querySelectorAll('*').forEach((el) => { const b = el.getBoundingClientRect().bottom - top; if (b > worst) worst = b })
        return worst
      }
      document.querySelectorAll('.page:not(.cover-page)').forEach((p) => {
        const avail = p.getBoundingClientRect().height - (p.querySelector('.footer')?.offsetHeight || 0) - 18
        const inner = p.querySelector('.content')
        for (let k = 0; k < 4; k++) {
          const z = Number(inner.style.zoom || 1)
          const next = Math.min(1.2, z * (avail / used(p)))
          inner.style.zoom = String(Math.max(0.85, next))
        }
        while (used(p) > avail && Number(inner.style.zoom) > 0.85) inner.style.zoom = String(Number(inner.style.zoom) - 0.01)
      })
    })()
  `)
  const zooms = await win.webContents.executeJavaScript(`[...document.querySelectorAll('.page')].map(p => Number(p.querySelector('.content').style.zoom || 1).toFixed(2)).join(' ')`)
  console.log('Zoom por página:', zooms)

  const overflow = await win.webContents.executeJavaScript(`
    [...document.querySelectorAll('.page')].map((p, i) => {
      if (p.classList.contains('cover-page')) return { page: i + 1, sobra: 0 }
      const inner = p.querySelector('.content') || p
      const limit = p.getBoundingClientRect().bottom - (p.querySelector('.footer')?.offsetHeight || 0)
      let worst = 0
      inner.querySelectorAll('*').forEach((el) => { const b = el.getBoundingClientRect().bottom; if (b > worst) worst = b })
      return { page: i + 1, sobra: Math.round(limit - worst) }
    })
  `)
  const problems = overflow.filter((o) => o.sobra < 0)
  console.log('Páginas:', overflow.length)
  console.log('Espaço livre por página (px):', overflow.map((o) => `${o.page}:${o.sobra}`).join(' '))
  if (problems.length) console.log('ESTOURO nas páginas:', problems.map((p) => p.page).join(', '))

  if (previewDir) {
    // Janela fora da tela: não depende do tamanho nem da escala do monitor.
    mkdirSync(previewDir, { recursive: true })
    // O Windows limita a janela à altura da tela, então a página é mostrada reduzida.
    const ZOOM = 0.55
    const shot = new BrowserWindow({
      show: false,
      width: Math.round(PAGE_W * ZOOM),
      height: Math.round(PAGE_H * ZOOM),
      useContentSize: true,
      webPreferences: { offscreen: true, sandbox: true, contextIsolation: true }
    })
    shot.webContents.setFrameRate(1)
    await shot.loadURL(pathToFileURL(resolve(htmlPath)).href)
    shot.webContents.setZoomFactor(ZOOM)
    await shot.webContents.insertCSS('::-webkit-scrollbar{display:none} body{background:#fff}')
    await shot.webContents.executeJavaScript(`
      const z = '${zooms}'.split(' ');
      document.querySelectorAll('.page').forEach((p, i) => { p.querySelector('.content').style.zoom = z[i] }); true`)
    await shot.webContents.executeJavaScript('document.fonts.ready.then(() => true)')
    for (let i = 0; i < overflow.length; i++) {
      await shot.webContents.executeJavaScript(`window.scrollTo(0, ${i * PAGE_H}); new Promise(r => setTimeout(r, 150))`)
      shot.webContents.invalidate()
      await new Promise((r) => setTimeout(r, 300))
      const img = await shot.webContents.capturePage()
      writeFileSync(join(previewDir, `pagina-${String(i + 1).padStart(2, '0')}.png`), img.toPNG())
    }
    shot.destroy()
  }

  const pdf = await win.webContents.printToPDF({
    pageSize: 'A4',
    printBackground: true,
    margins: { marginType: 'none' },
    preferCSSPageSize: true,
    generateDocumentOutline: true,
    generateTaggedPDF: true
  })
  writeFileSync(pdfPath, pdf)
  console.log('PDF:', pdfPath, (pdf.length / 1e6).toFixed(2), 'MB')
  app.exit(problems.length ? 2 : 0)
})
