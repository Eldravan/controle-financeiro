import { app, BrowserWindow, Menu, nativeTheme, net, protocol, session } from 'electron'
import { join, normalize, relative, isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import { openDatabase, type Db } from './db/connection'
import { migrate } from './db/migrator'
import { registerIpcHandlers } from './ipc'
import { setSenderGuard } from './ipc/register'
import { createServices } from './services'
import { createFileDialogs } from './fileDialogs'
import { createPdfReader } from './statements/pdfWindow'
import { processPhoto } from './profile/photoProcessor'
import type { Theme } from '@shared/schemas/settings'

/**
 * Processo principal: único dono do banco de dados.
 * Segurança: interface isolada (contextIsolation + sandbox), sem Node na interface,
 * protocolo próprio app:// com CSP restritiva e bloqueio de toda requisição externa.
 */

const isDev = !app.isPackaged && !!process.env['ELECTRON_RENDERER_URL']
const devUrl = process.env['ELECTRON_RENDERER_URL']
const devOrigin = devUrl ? new URL(devUrl).origin : null
const APP_ORIGIN = 'app://controle'
const rendererDir = join(__dirname, '../renderer')

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'"
].join('; ')

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }
])

app.enableSandbox()
// Sem tráfego de rede em segundo plano do Chromium (verificações, métricas, componentes).
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')
app.commandLine.appendSwitch('disable-domain-reliability')
app.commandLine.appendSwitch('no-pings')
app.setAppUserModelId('br.pessoal.controlefinanceiro')
// Interface e seletores nativos (datas) sempre em português do Brasil.
app.commandLine.appendSwitch('lang', 'pt-BR')

if (!app.requestSingleInstanceLock()) {
  // Já existe uma instância aberta usando o mesmo banco.
  app.quit()
}

let mainWindow: BrowserWindow | null = null
let db: Db | null = null

function toThemeSource(theme: Theme): 'light' | 'dark' | 'system' {
  return theme === 'claro' ? 'light' : theme === 'escuro' ? 'dark' : 'system'
}

/** Páginas do próprio app: únicas que podem ser abertas na janela e chamar o IPC. */
function isAppPage(url: string): boolean {
  if (url.startsWith(`${APP_ORIGIN}/`)) return true
  return !!devOrigin && (url.startsWith(`${devOrigin}/`) || url === devOrigin)
}

/** Requisições de rede aceitas: o próprio app (e, só em desenvolvimento, o servidor local do Vite). */
function isAllowedRequest(url: string): boolean {
  if (isAppPage(url)) return true
  if (devOrigin && url.startsWith(devOrigin.replace(/^http/, 'ws'))) return true // HMR do Vite em dev
  return isDev && url.startsWith('devtools://')
}

function registerAppProtocol(): void {
  protocol.handle('app', async (request) => {
    const { pathname } = new URL(request.url)
    const requested = normalize(join(rendererDir, decodeURIComponent(pathname)))
    const rel = relative(rendererDir, requested)
    if (rel.startsWith('..') || isAbsolute(rel)) {
      return new Response('Não encontrado', { status: 404 })
    }
    const target = rel === '' ? join(rendererDir, 'index.html') : requested
    const res = await net.fetch(pathToFileURL(target).toString())
    const headers = new Headers(res.headers)
    headers.set('Content-Security-Policy', CSP)
    headers.set('X-Content-Type-Options', 'nosniff')
    return new Response(res.body, { status: res.status, headers })
  })
}

function hardenSession(): void {
  const ses = session.defaultSession

  // Nenhuma permissão (câmera, notificações, geolocalização...) é concedida.
  ses.setPermissionRequestHandler((_wc, _perm, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)

  // Bloqueia qualquer requisição de rede que não seja do próprio app.
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, cb) => {
    const allowed = isAllowedRequest(details.url)
    if (!allowed) console.warn('[segurança] requisição bloqueada:', details.url)
    cb({ cancel: !allowed })
  })
}

function createWindow(darkBackground: boolean): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    show: false,
    title: 'Controle Financeiro',
    backgroundColor: darkBackground ? '#0b1120' : '#f8fafc',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
      devTools: isDev
    }
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  if (isDev && devUrl) {
    void mainWindow.loadURL(devUrl)
  } else {
    void mainWindow.loadURL(`${APP_ORIGIN}/index.html`)
  }
}

app.on('web-contents-created', (_event, contents) => {
  // Sem janelas novas; links externos nunca abrem dentro do app.
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event, url) => {
    if (!isAppPage(url)) event.preventDefault()
  })
  contents.on('will-redirect', (event, url) => {
    if (!isAppPage(url)) event.preventDefault()
  })
  contents.on('will-attach-webview', (event) => event.preventDefault())
})

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  }
})

app.whenReady().then(() => {
  const dbFile = join(app.getPath('userData'), isDev ? 'financas-dev.db' : 'financas.db')
  db = openDatabase(dbFile)
  migrate(db)

  const services = createServices(db, { version: app.getVersion(), databasePath: dbFile })
  setSenderGuard((event) => {
    const url = event.senderFrame?.url ?? ''
    return mainWindow !== null && event.sender === mainWindow.webContents && event.senderFrame === mainWindow.webContents.mainFrame && isAppPage(url)
  })
  registerIpcHandlers(services, {
    onSettingsChanged: (s) => {
      nativeTheme.themeSource = toThemeSource(s.theme)
    },
    files: createFileDialogs(() => mainWindow),
    processPhoto,
    readPdf: createPdfReader(`${isDev && devUrl ? devUrl.replace(/\/$/, '') : APP_ORIGIN}/pdf.html`)
  })

  registerAppProtocol()
  hardenSession()
  if (!isDev) Menu.setApplicationMenu(null)

  nativeTheme.themeSource = toThemeSource(services.settings.get().theme)
  createWindow(nativeTheme.shouldUseDarkColors)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(nativeTheme.shouldUseDarkColors)
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('will-quit', () => {
  db?.close()
  db = null
})
