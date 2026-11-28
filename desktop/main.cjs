const { app, BrowserWindow, Menu, dialog, session, shell, utilityProcess, ipcMain } = require('electron')
const { randomBytes } = require('node:crypto')
const { createServer } = require('node:net')
const { mkdir, readFile, writeFile } = require('node:fs/promises')
const path = require('node:path')
const { startVoiceBridge } = require('./voice-bridge.cjs')

app.setName('Quorum')
if (process.env.QUORUM_PROFILE_DIR) app.setPath('userData', path.resolve(process.env.QUORUM_PROFILE_DIR))
let service, window, origin, voiceBridge
let voiceReady = false
const voiceReplies = new Map()
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (window) { window.show(); window.focus() } })
  app.whenReady().then(start).catch(() => { dialog.showErrorBox('Quorum could not start', 'The local service could not start. Reopen Quorum. If this continues, use Help → Open local data to find the startup log.'); app.quit() })
}

async function availablePort(preferred) {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', () => preferred ? availablePort(0).then(resolve, reject) : reject(new Error('No port available')))
    probe.listen(preferred, '127.0.0.1', () => { const port = probe.address().port; probe.close(() => resolve(port)) })
  })
}

async function start() {
  const directory = app.getPath('userData')
  await mkdir(directory, { recursive: true, mode: 0o700 })
  let preferred = 19873
  try { const saved = JSON.parse(await readFile(path.join(directory, 'runtime.json'), 'utf8')); if (Number.isInteger(saved.port) && saved.port > 1024 && saved.port < 65536) preferred = saved.port } catch {}
  const port = await availablePort(preferred)
  await writeFile(path.join(directory, 'runtime.json'), JSON.stringify({ port }), { mode: 0o600 })
  origin = `http://127.0.0.1:${port}`
  const token = randomBytes(32).toString('hex')
  const resources = app.isPackaged ? path.join(process.resourcesPath, 'server') : path.join(__dirname, '.stage/server')
  const entry = path.join(resources, 'src/features/ui/web/server.js')
  service = utilityProcess.fork(entry, [], {
    cwd: directory,
    env: { ...process.env, NODE_ENV: 'production', HOSTNAME: '127.0.0.1', PORT: String(port), NEXT_TELEMETRY_DISABLED: '1', QUORUM_DESKTOP_TOKEN: token, QUORUM_DESKTOP_ORIGIN: origin, QUORUM_DESKTOP_DATA_DIR: directory },
    stdio: 'pipe', serviceName: 'Quorum local workspace',
  })
  let log = ''
  service.stderr?.on('data', (data) => { log = (log + data).slice(-32000); void writeFile(path.join(directory, 'startup.log'), log, { mode: 0o600 }).catch(() => {}) })
  const deadline = Date.now() + 60000
  while (true) {
    try { const response = await fetch(origin, { signal: AbortSignal.timeout(1000) }); if (response.ok) break } catch {}
    if (Date.now() > deadline) throw new Error('Startup timed out')
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  await session.defaultSession.cookies.set({ url: origin, name: 'quorum-desktop', value: token, httpOnly: true, sameSite: 'strict' })
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  session.defaultSession.on('will-download', (_event, item) => item.setSaveDialogOptions({ title: 'Save Quorum result', defaultPath: path.join(app.getPath('downloads'), item.getFilename()) }))
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => callback({
    responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': ["default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; frame-ancestors 'none'"] },
  }))
  window = new BrowserWindow({ width: 1360, height: 900, minWidth: 1000, minHeight: 680, title: 'Quorum', backgroundColor: '#eef1f5', show: false, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true } })
  const trustedRenderer = (event) => event.sender === window?.webContents && event.senderFrame?.routingId === window?.webContents.mainFrame.routingId && event.senderFrame?.processId === window?.webContents.mainFrame.processId
  ipcMain.handle('quorum:voice-setup', async (event) => {
    if (!trustedRenderer(event)) return
    await shell.openPath(app.isPackaged ? path.join(process.resourcesPath, 'voiceos-integration') : path.join(__dirname, '.stage/voiceos-integration'))
  })
  ipcMain.on('quorum:voice-ready', (event) => { if (trustedRenderer(event)) voiceReady = true })
  ipcMain.on('quorum:voice-unready', (event) => { if (trustedRenderer(event)) voiceReady = false })
  ipcMain.on('quorum:voice-reply', (event, reply) => {
    if (!trustedRenderer(event) || !reply || typeof reply.id !== 'string') return
    voiceReplies.get(reply.id)?.(reply)
  })
  window.webContents.on('did-start-navigation', (_event, _url, _inPlace, isMainFrame) => { if (isMainFrame) voiceReady = false })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, url) => { if (new URL(url).origin !== origin) event.preventDefault() })
  window.once('ready-to-show', () => window.show())
  window.on('closed', () => { window = null; app.quit() })
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Quorum', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { type: 'separator' }, { role: 'quit' }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
    { label: 'Help', submenu: [
      { label: 'Connect VoiceOS', click: () => shell.openPath(app.isPackaged ? path.join(process.resourcesPath, 'voiceos-integration') : path.join(__dirname, '.stage/voiceos-integration')) },
      { label: 'Open local data', click: () => shell.openPath(directory) },
      { label: 'Desktop build status', click: () => dialog.showMessageBox(window, { type: 'info', title: 'Quorum Desktop beta', message: 'Real API and local Ollama runs', detail: 'Connect your own provider and exact model ID, launch a request, approve its plan, and save the result as Markdown. Planning can consume tokens.\n\nCLI tools are detected but CLI execution is not yet connected. VoiceOS setup, camera UI, assessed learning mode, PDF/Word export, and automatic ML activation remain pending. API keys and outputs stay in private local application data. This build is not Apple-notarized.' }) },
    ] },
  ]))
  await window.loadURL(origin)
  voiceBridge = await startVoiceBridge({ directory, dispatch: async (command) => {
    if (!window || window.isDestroyed()) throw new Error('Open Quorum and try again.')
    window.show(); window.focus()
    const deadline = Date.now() + 15000
    while (!voiceReady && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100))
    if (!voiceReady) throw new Error('Quorum is still loading. Try again once the window is ready.')
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { voiceReplies.delete(command.id); reject(new Error('Outcome unknown. Check Quorum before sending the task again.')) }, 20000)
      voiceReplies.set(command.id, (reply) => { clearTimeout(timer); voiceReplies.delete(command.id); reply.error ? reject(new Error(String(reply.error).slice(0,500))) : resolve(reply.result) })
      window.webContents.send('quorum:voice-command', command)
    })
  } })
}
app.on('window-all-closed', () => app.quit())
app.on('before-quit', () => { service?.kill(); void voiceBridge?.close() })
