import { _electron } from 'playwright-core'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const profile = await mkdtemp(path.join(tmpdir(), 'quorum-smoke-'))
const env = { ...process.env, QUORUM_PROFILE_DIR: profile }
delete env.ELECTRON_RUN_AS_NODE
const executablePath = process.argv[2]
const application = await _electron.launch({ executablePath, args: executablePath ? [] : ['desktop'], env, timeout: 90000 })
try {
  const page = await application.firstWindow({ timeout: 90000 })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.getByRole('button', { name: 'Connect an AI', exact: true }).waitFor({ timeout: 60000 })
  await page.locator('canvas').waitFor({ timeout: 60000 })
  await page.getByRole('button', { name: 'Connect an AI', exact: true }).click()
  await page.getByRole('heading', { name: 'Connect an AI' }).waitFor()
  await page.getByRole('button', { name: 'GPT', exact: true }).click()
  await page.getByLabel('GPT API key').waitFor()
  if (errors.length) throw new Error('Renderer errors: ' + errors.join('; '))
  await mkdir('desktop/.stage', { recursive: true })
  await page.screenshot({ path: 'desktop/.stage/packaged-smoke.png' })
  const unauthorized = await fetch(page.url() + 'api/desktop')
  if (unauthorized.status !== 403) throw new Error('Desktop API accepted an unauthenticated request')
  const authenticated = await page.evaluate(async () => {
    const read = await fetch('/api/desktop', { cache: 'no-store' })
    const write = await fetch('/api/desktop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'smoke-unsupported' }) })
    return { read: read.status, write: write.status }
  })
  if (authenticated.read !== 200 || authenticated.write !== 400) throw new Error('Desktop session failed same-origin GET/POST: ' + JSON.stringify(authenticated))
  console.log(JSON.stringify({ packaged: !!executablePath, title: await page.title(), rendererErrors: errors.length, canvas: true, connectPanel: true, authenticatedApi: true }))
} finally {
  await application.close()
  await rm(profile, { recursive: true, force: true })
}
