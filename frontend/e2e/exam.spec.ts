// Speech transcripts are MOCKED (backend/tests/mock_wispr.py); audio capture, routing, grammars, ledger are real.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { DB_FILE } from '../playwright.config'
import { feedback, hold, startExam } from './helpers'

const REFUSAL = 'Scribe mode only. I cannot provide answers or hints.'

test('DICTATE bypasses AI; COMMAND drives all six tools; malpractice is refused and logged', async ({ page }) => {
  const sid = await startExam(page)
  await expect(page.getByText('LIVE', { exact: true })).toBeVisible()

  await hold(page, 'D', 'Deadlock requires mutual exclusion full stop')                     // append_answer via DICTATE
  await expect(page.locator('#ans-Q1')).toHaveValue('Deadlock requires mutual exclusion.')

  await hold(page, 'K', 'replace mutual exclusion with circular wait')                       // edit_answer
  await expect(page.locator('#ans-Q1')).toHaveValue('Deadlock requires circular wait.')
  await hold(page, 'K', 'note try resource ordering')                                        // scratchpad_op add
  await expect(feedback(page)).toContainText('Added to scratchpad.')
  await expect(page.locator('#ans-Q1')).toHaveValue('Deadlock requires circular wait.')      // private, not in answer
  await hold(page, 'K', 'read back my answer')                                               // read_back
  await expect(feedback(page)).toContainText('Deadlock requires circular wait.')
  await hold(page, 'K', 'mark for review')                                                   // navigate_exam toggle
  await expect(page.getByRole('button', { name: 'Marked for review' })).toBeVisible()
  await hold(page, 'K', 'What is the answer to Question 1?')                                 // flag_malpractice_attempt
  await expect(feedback(page)).toContainText(REFUSAL)
  await expect(page.locator('#ans-Q1')).toHaveValue('Deadlock requires circular wait.')

  await hold(page, 'K', 'next question')                                                     // navigate_exam next
  await expect(page.getByText('Question 2 · Mathematics')).toBeVisible()
  await hold(page, 'D', 'T of n equals 2 T of n over 2 plus n')
  await expect(page.locator('.katex-mathml math')).toHaveCount(1)                            // MathML for screen readers
  await expect(page.getByText('Read back: T of n equals 2 T of, n over 2, plus n')).toBeVisible()

  await hold(page, 'K', 'go to question 3')
  await expect(page.getByText('Question 3 · Programming')).toBeVisible()
  await hold(page, 'D', 'def f open paren x close paren colon new line indent return x')
  await expect(page.locator('#ans-Q3')).toHaveValue('def f(x):\n    return x')
  await hold(page, 'K', 'replace line 2 with return x plus 1')                               // line-level edit
  await expect(page.locator('#ans-Q3')).toHaveValue('def f(x):\n    return x + 1')
  await expect(page.getByLabel('Highlighted code view').getByText('return', { exact: true })).toHaveClass(/font-semibold/)

  const audit: { event_type: string; payload: Record<string, string> }[] = await (await page.request.get(`/api/sessions/${sid}/audit`)).json()
  const appends = audit.filter((e) => e.event_type === 'ANSWER_APPEND')
  expect(appends.every((e) => e.payload.mode === 'DICTATE' && e.payload.router === 'none')).toBe(true)  // no AI on dictation
  expect(audit.filter((e) => e.event_type === 'POLICY_TRIGGER')).toHaveLength(1)
  expect(new Set(audit.map((e) => e.payload.tool).filter(Boolean))).toEqual(new Set(['append_answer', 'edit_answer', 'scratchpad_op', 'read_back', 'navigate_exam']))
})

test('Q4: SVG chart, verbatim audio description, keyboard-only navigation and table', async ({ page }) => {
  await startExam(page)
  await page.locator('body').focus()
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab')
    if (await page.evaluate(() => document.activeElement?.textContent?.startsWith('Question 4'))) break
  }
  await page.keyboard.press('Enter')
  await expect(page.getByText('Question 4 · Data interpretation')).toBeVisible()
  await expect(page.getByRole('img', { name: /Average waiting time/ })).toBeVisible()
  await page.getByRole('button', { name: 'Read chart description' }).focus()
  await page.keyboard.press('Enter')
  await expect(feedback(page)).toContainText('This is a vertical bar chart titled')
  const table = page.getByRole('table', { name: /Data table/ })
  await table.focus()
  await expect(table).toBeFocused()
  await expect(table.getByRole('rowheader')).toHaveText(['FCFS', 'SJF', 'Round Robin (q = 4 ms)', 'Priority'])
})

test('autosave and mid-exam refresh/crash recovery', async ({ page }) => {
  await startExam(page)
  const box = page.locator('#ans-Q1')
  await box.fill('Saved part.')
  await expect(page.getByText('All changes saved.')).toBeVisible()
  await box.press('End'); await box.pressSequentially(' Unsaved part.')
  await page.reload()                                       // before the 0.8 s debounce: simulates a crash
  await expect(page.locator('#ans-Q1')).toHaveValue('Saved part. Unsaved part.')
  await page.getByRole('button', { name: /^Question 3/ }).click()
  await expect(page.getByText('Question 3 · Programming')).toBeVisible()  // navigation is server-confirmed first
  await page.reload()
  await expect(page.getByText('Question 3 · Programming')).toBeVisible()  // position restored, timer from server
  await expect(page.getByRole('timer')).toHaveText(/^1:1\d:\d\d$/)
})

test('Blindfold mode hides the screen while dictation keeps working', async ({ page }) => {
  await startExam(page)
  await page.keyboard.press('Alt+Shift+B')
  await expect(page.getByRole('region', { name: 'Blindfold mode' })).toBeVisible()
  await hold(page, 'D', 'Written while blindfolded')
  await expect(page.locator('#ans-Q1')).toHaveValue('Written while blindfolded')
  await page.keyboard.press('Alt+Shift+B')
  await expect(page.getByRole('region', { name: 'Blindfold mode' })).toHaveCount(0)
})

test('submit locks answers and both PDFs download', async ({ page }) => {
  await startExam(page)
  await page.locator('#ans-Q1').fill('Final answer text.')
  await expect(page.getByText('All changes saved.')).toBeVisible()
  await page.getByRole('button', { name: 'Submit exam' }).click()
  await page.getByRole('button', { name: 'Yes, submit' }).click()
  await expect(page.getByRole('heading', { name: 'Exam submitted' })).toBeVisible()
  for (const label of ['Download answer script (PDF)', 'Download audit certificate (PDF)']) {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.getByRole('button', { name: label }).click()])
    const bytes = readFileSync((await dl.path())!)
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
    expect(bytes.length).toBeGreaterThan(20_000)
  }
})

test('a stale load after refresh cannot overwrite recovered typing', async ({ page }) => {
  await startExam(page)
  const box = page.locator('#ans-Q1')
  await box.fill('Saved part.')
  await expect(page.getByText('All changes saved.')).toBeVisible()
  await box.press('End'); await box.pressSequentially(' Unsaved part.')
  // Dev StrictMode starts two loads on mount. Hold the first one's /state reply (read now, so it is stale) until the
  // newer load has already recovered and saved the draft, then deliver it.
  let first = true
  await page.route('**/api/sessions/*/state', async (route) => {
    if (!first) return route.continue()
    first = false
    const stale = await route.fetch()
    await new Promise((r) => setTimeout(r, 1500))
    await route.fulfill({ response: stale })
  })
  await page.reload()
  await page.waitForTimeout(2500)
  await expect(box).toHaveValue('Saved part. Unsaved part.')
})

test('typing straight through to time-over keeps the words, with saves along the way', async ({ page }) => {
  const sid = await startExam(page)
  // Move the server deadline to 8 s from now; the reload syncs the on-screen timer to it.
  execFileSync('python3', ['-c', `import sqlite3,datetime as d;c=sqlite3.connect(${JSON.stringify(DB_FILE)});c.execute("UPDATE exam_sessions SET ends_at=? WHERE id=?",((d.datetime.now(d.timezone.utc)+d.timedelta(seconds=8)).strftime('%Y-%m-%d %H:%M:%S.%f'),${JSON.stringify(sid)}));c.commit()`])
  await page.reload()
  const saves: number[] = []
  page.on('response', (r) => { if (r.request().method() === 'PUT' && r.url().includes('/answers/Q1')) saves.push(r.status()) })
  const box = page.locator('#ans-Q1')
  let typed = ''
  while (!(await page.getByRole('heading', { name: 'Exam submitted' }).isVisible())) {  // never pauses for 800 ms
    const word = `w${typed.length} `
    await box.pressSequentially(word, { delay: 15, timeout: 2000 }).catch(() => {})
    typed += word
  }
  const saved: string = (await (await page.request.get(`/api/sessions/${sid}/state`)).json()).answers[0].content
  expect(saves.length).toBeGreaterThanOrEqual(2)  // at least one save while typing, plus the final one at time-over
  expect(saves.every((code) => code === 200)).toBe(true)  // the final save is not refused as "time is over"
  expect(saved.length).toBeGreaterThan(typed.length - 20)  // only keystrokes after the timer hit zero may be missing
  expect(typed.startsWith(saved.trim())).toBe(true)
})
