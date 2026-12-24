import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { E2E_DIR } from '../playwright.config'
import { feedback, hold, invigilatorLogin, startExam } from './helpers'

test('XSS and SQL-like input stay inert text everywhere', async ({ page, browser }) => {
  let dialogs = 0
  page.on('dialog', (d) => { dialogs++; void d.dismiss() })
  const name = '<img src=x onerror=alert(1)>'
  const sid = await startExam(page, name)
  await hold(page, 'D', '<script>alert(2)</script> \'; DROP TABLE answers; --')
  await expect(page.locator('#ans-Q1')).toHaveValue(/<script>alert\(2\)<\/script>/)
  await expect(page.getByText(name).first()).toBeVisible()           // rendered literally
  const inv = await (await browser.newContext()).newPage()
  inv.on('dialog', (d) => { dialogs++; void d.dismiss() })
  await invigilatorLogin(inv)
  await inv.goto(`/invigilator/${sid}`)
  await expect(inv.locator('#feed').locator('..')).toContainText('DROP TABLE')   // stored and shown as text; DB intact
  expect(dialogs).toBe(0)
})

test('empty, oversized and rapid-fire input are handled without losing answers', async ({ page }) => {
  const sid = await startExam(page)
  await page.locator('#ans-Q1').fill('Keep me.')
  await expect(page.getByText('All changes saved.')).toBeVisible()
  await hold(page, 'D', '')
  await expect(feedback(page)).toContainText('Nothing was heard. Nothing was changed.')
  await hold(page, 'D', 'word '.repeat(600))
  await expect(page.getByRole('alert').filter({ hasText: /too long/ }).first()).toBeVisible()
  await expect(page.locator('#ans-Q1')).toHaveValue('Keep me.')
  await page.getByRole('button', { name: 'Submit exam' }).click()
  await page.getByRole('button', { name: 'Yes, submit' }).dblclick()    // rapid double-click
  await expect(page.getByRole('heading', { name: 'Exam submitted' })).toBeVisible()
  const audit: { event_type: string }[] = await (await page.request.get(`/api/sessions/${sid}/audit`)).json()
  expect(audit.filter((e) => e.event_type === 'SUBMITTED')).toHaveLength(1)
  const v = await (await page.request.get(`/api/sessions/${sid}/audit/verify`)).json()
  expect(v.status).toBe('VERIFIED')
})

test('no secrets in any API or dev-served script response (production bundle is scanned in the build gate)', async ({ page }) => {
  const bodies: string[] = []
  page.on('response', async (r) => {
    if (/(javascript|json|html|css)/.test(r.headers()['content-type'] ?? '')) bodies.push(await r.text().catch(() => ''))
  })
  await startExam(page)
  await hold(page, 'D', 'secret scan dictation')
  await expect(page.locator('#ans-Q1')).toHaveValue('secret scan dictation')
  const keyDir = join(E2E_DIR, 'keys')
  const keyB64 = readdirSync(keyDir).map((f) => readFileSync(join(keyDir, f)).toString('base64'))
  const patterns = ['mock-org-key', 'sk-ant-', 'BEGIN PRIVATE KEY', 'INVIGILATOR_PASSCODE_HASH', 'APPROVAL_PASSCODE_HASH', 'scrypt$', ...keyB64]
  const all = bodies.join('\n')
  expect(bodies.length).toBeGreaterThan(10)
  for (const p of patterns) expect(all.includes(p), `leaked: ${p.slice(0, 12)}…`).toBe(false)
})
