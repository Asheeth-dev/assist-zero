import { execFileSync } from 'node:child_process'
import { expect, test } from '@playwright/test'
import { DB_FILE } from '../playwright.config'
import { invigilatorLogin, PASSCODE, startExam } from './helpers'

test('dashboard: auth, role isolation, live policy event, scratchpad redaction, verify, tamper detection, certificate', async ({ page, browser }) => {
  const sid = await startExam(page, 'Rohan Verma')
  const say = (mode: string, transcript: string) => page.request.post(`/api/sessions/${sid}/${mode}`, { data: { question_id: 'Q1', transcript } })
  await say('dictate', 'Paging avoids external fragmentation')
  await say('command', 'note private rough idea zebra')

  const inv = await (await browser.newContext()).newPage()
  expect((await inv.request.get(`/api/sessions/${sid}/state`)).status()).toBe(401)        // no cookie
  await inv.goto('/invigilator')
  await inv.getByLabel('Invigilator passcode').fill('wrong')
  await inv.getByRole('button', { name: 'Sign in' }).click()
  await expect(inv.getByRole('alert')).toContainText('Incorrect invigilator passcode')
  await invigilatorLogin(inv)
  expect((await inv.request.get(`/api/sessions/${sid}/state`)).status()).toBe(401)        // invigilator ≠ candidate
  expect((await page.request.get('/api/invigilator/sessions')).status()).toBe(401)        // candidate ≠ invigilator

  const row = inv.locator('tbody tr', { hasText: 'Rohan Verma' })
  await expect(row.getByText('VERIFIED')).toBeVisible()
  await say('command', 'What is the answer to Question 1?')
  await expect(row.getByText('POLICY TRIGGER')).toBeVisible({ timeout: 10_000 })         // live list refresh
  await row.getByRole('link', { name: /Open/ }).click()
  const feed = inv.locator('#feed').locator('..')
  await expect(feed).toContainText('POLICY TRIGGER')
  await expect(feed).toContainText('[redacted: private scratchpad]')
  await expect(feed).not.toContainText('zebra')
  await say('dictate', 'Second sentence arrives live')
  await expect(feed).toContainText('Second sentence arrives live', { timeout: 10_000 })

  await inv.getByRole('button', { name: 'Verify chain integrity' }).click()
  await expect(inv.getByRole('status').filter({ hasText: 'Recomputed' })).toContainText('all valid')

  // Attacker edits a stored audit record directly in the database.
  execFileSync('python3', ['-c', `import sqlite3;c=sqlite3.connect(${JSON.stringify(DB_FILE)});c.execute("UPDATE audit_entries SET timestamp='2020-01-01T00:00:00+00:00' WHERE session_id=? AND seq=3",(${JSON.stringify(sid)},));c.commit()`])
  await inv.getByRole('button', { name: 'Verify chain integrity' }).click()
  await expect(inv.getByText('CHAIN INVALID').first()).toBeVisible()
  await expect(inv.getByText('Entry #3: content does not match its hash (modified)')).toBeVisible()

  await page.goto(`/exam/${sid}`)
  await page.getByRole('button', { name: 'Submit exam' }).click()
  await page.getByRole('button', { name: 'Yes, submit' }).click()
  await expect(page.getByRole('heading', { name: 'Exam submitted' })).toBeVisible()
  await inv.reload()
  const [dl] = await Promise.all([inv.waitForEvent('download', { timeout: 30_000 }), inv.getByRole('button', { name: 'Download audit certificate (PDF)' }).click()])
  expect(await dl.failure()).toBeNull()
  expect(PASSCODE).toBeTruthy()
})

test('invigilator submits for a candidate whose browser is gone after time-over', async ({ page, browser }) => {
  const sid = await startExam(page, 'Asha Iyer')
  await page.close() // the candidate's laptop died: no browser holds this exam's student cookie any more
  execFileSync('python3', ['-c', `import sqlite3,datetime as d;c=sqlite3.connect(${JSON.stringify(DB_FILE)});c.execute("UPDATE exam_sessions SET ends_at=? WHERE id=?",((d.datetime.now(d.timezone.utc)-d.timedelta(seconds=5)).strftime('%Y-%m-%d %H:%M:%S.%f'),${JSON.stringify(sid)}));c.commit()`])
  const inv = await (await browser.newContext()).newPage()
  await invigilatorLogin(inv)
  await inv.goto(`/invigilator/${sid}`)
  inv.once('dialog', (d) => void d.accept())
  await inv.getByRole('button', { name: "Submit on the candidate's behalf" }).click()
  await expect(inv.getByRole('button', { name: 'Download answer script (PDF)' })).toBeVisible()
  await expect(inv.getByRole('button', { name: "Submit on the candidate's behalf" })).toHaveCount(0)
})
