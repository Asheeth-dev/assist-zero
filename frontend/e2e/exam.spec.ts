// Speech transcripts are MOCKED (backend/tests/mock_wispr.py); audio capture, routing, grammars, ledger are real.
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { endsIn, feedback, hold, press, startExam } from './helpers'

const REFUSAL = 'Scribe mode only. I cannot provide answers or hints.'
const onServer = async (page: Page, sid: string): Promise<string> => (await (await page.request.get(`/api/sessions/${sid}/state`)).json()).answers[0].content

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

test('typing straight through to time-over keeps every word, even when the last save arrives late', async ({ page }) => {
  const sid = await startExam(page)
  const saves: number[] = []
  page.on('response', (r) => { if (r.request().method() === 'PUT' && r.url().includes('/answers/Q1')) saves.push(r.status()) })
  await page.route('**/answers/Q1', async (r) => { await page.waitForTimeout(1500); await r.continue() })  // a slow network
  endsIn(sid, 8)
  await page.reload()
  const box = page.locator('#ans-Q1')
  for (let n = 0; await box.isEditable({ timeout: 3000 }); n++) await box.pressSequentially(`w${n} `, { delay: 15, timeout: 2000 }).catch(() => {})  // never pauses for 800 ms
  const typed = await box.inputValue()  // the box closes when the time is up
  await expect(page.getByRole('heading', { name: 'Exam submitted' })).toBeVisible()
  expect(await onServer(page, sid)).toBe(typed)
  expect(saves.length).toBeGreaterThanOrEqual(2)  // at least one save while typing, plus the final one at time-over
})

for (const [when, speak] of [['just before', hold], ['until after', press]] as const) {
  test(`words spoken ${when} the time runs out are kept`, async ({ page }) => {
    const sid = await startExam(page)
    let submits = 0
    page.on('request', (r) => { if (r.url().endsWith('/submit')) submits++ })
    await page.route('**/dictate', async (r) => { await page.waitForTimeout(2500); await r.continue() })  // a slow network
    endsIn(sid, 7)
    await page.reload()
    await expect(page.getByText('LIVE', { exact: true })).toBeVisible()
    await expect(page.getByRole('timer')).toHaveText('0:03')
    await speak(page, 'D', 'spoken to the very end full stop')  // hold lets go after a second, press never does
    await expect(page.getByRole('heading', { name: 'Exam submitted' })).toBeVisible({ timeout: 15_000 })
    expect(await onServer(page, sid)).toBe('spoken to the very end.')
    expect(submits).toBe(1)
  })
}

test('a speech engine that never answers cannot hold up the submission at time-over', async ({ page }) => {
  await page.route('**/speech/config', async (r) => { await r.fulfill({ json: { ...await (await r.fetch()).json(), wispr: 'NOT_CONFIGURED' } }) })
  await page.addInitScript(() => {  // the browser's own engine, which has no time limit: it starts and then never ends
    class Silent { onstart?: () => void; start() { setTimeout(() => this.onstart?.()) } stop() {} abort() {} }
    Object.assign(window, { SpeechRecognition: Silent, webkitSpeechRecognition: Silent })
  })
  const sid = await startExam(page)
  endsIn(sid, 5)
  await page.reload()
  await expect(page.getByText('FALLBACK', { exact: true })).toBeVisible()
  await press(page, 'D', '')
  await expect(page.getByRole('heading', { name: 'Exam submitted' })).toBeVisible({ timeout: 14_000 })
})

test('the approver sees the exam time the candidate entered, before approving it', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Candidate name').fill('Extra Time')
  await page.getByLabel('Exam duration (minutes)').fill('360')
  await page.getByLabel(/Compensatory time/).fill('60')
  await page.getByRole('button', { name: /continue to dictionary/i }).click()
  await expect(page.locator('form', { has: page.getByLabel('Approval passcode') })).toContainText('720 minutes (360 + 360 compensatory)')
})

// The screen and the server must agree on the answer, whatever the student types around a voice action.
const PAST_AUTOSAVE = 1500

test('typing while a spoken answer is on its way cannot undo it', async ({ page }) => {
  const sid = await startExam(page)
  const box = page.locator('#ans-Q1')
  await page.route('**/dictate', async (r) => { const reply = await r.fetch(); await page.waitForTimeout(800); await r.fulfill({ response: reply }) })
  await box.pressSequentially('First.')
  await page.waitForTimeout(PAST_AUTOSAVE)
  await hold(page, 'D', 'spoken sentence full stop')
  await expect(page.getByText('Writing your words into the answer…')).toBeVisible()
  await box.pressSequentially(' More.')
  await expect(box).toHaveValue('First. spoken sentence.')
  await page.waitForTimeout(PAST_AUTOSAVE)
  expect(await onServer(page, sid)).toBe(await box.inputValue())
})

test('a spoken answer waits for typing that is still being saved', async ({ page }) => {
  const sid = await startExam(page)
  const box = page.locator('#ans-Q1')
  await page.route('**/answers/Q1', async (r) => { await page.waitForTimeout(2500); await r.continue() })  // a slow network
  await box.pressSequentially('Typed.')
  await page.waitForTimeout(900)  // the autosave has just left
  await hold(page, 'D', 'then spoken full stop')
  await expect(feedback(page)).toContainText('Added.')
  await page.waitForTimeout(2500)
  await expect(box).toHaveValue('Typed. then spoken.')
  expect(await onServer(page, sid)).toBe('Typed. then spoken.')
})

test('a spoken answer is not sent while the typing before it cannot be saved', async ({ page }) => {
  const sid = await startExam(page)
  const box = page.locator('#ans-Q1')
  let down = true, sent = 0
  await page.route('**/answers/Q1', (r) => (down ? r.abort() : r.continue()))
  page.on('request', (r) => { if (r.url().endsWith('/dictate')) sent++ })
  await box.pressSequentially('Typed words.')
  await hold(page, 'D', 'spoken words full stop')
  await expect(page.getByRole('alert')).toContainText('Cannot reach the Assist Zero server')
  expect(sent).toBe(0)
  await expect(box).toHaveValue('Typed words.')
  down = false
  await expect(page.getByText('All changes saved.')).toBeVisible({ timeout: 8000 })  // it retries by itself
  await hold(page, 'D', 'spoken words full stop')
  await expect(box).toHaveValue('Typed words. spoken words.')
  expect(await onServer(page, sid)).toBe('Typed words. spoken words.')
})

test('typing while the question is read out stays on the screen and is saved', async ({ page }) => {
  const sid = await startExam(page)
  const box = page.locator('#ans-Q1')
  await page.route('**/action', async (r) => { const reply = await r.fetch(); await page.waitForTimeout(600); await r.fulfill({ response: reply }) })
  await box.pressSequentially('One.')
  await page.waitForTimeout(PAST_AUTOSAVE)
  await page.keyboard.press('Control+Shift+KeyQ')
  await page.waitForTimeout(200)
  await box.pressSequentially(' Two.')
  await expect(feedback(page)).toContainText('Question 1.')
  await page.waitForTimeout(PAST_AUTOSAVE)
  await expect(box).toHaveValue('One. Two.')
  expect(await onServer(page, sid)).toBe('One. Two.')
})

test('the student cannot submit over unsaved typing, but time-over always submits', async ({ page }) => {
  const sid = await startExam(page)
  const done = page.getByRole('heading', { name: 'Exam submitted' })
  await page.route('**/answers/Q1', (r) => r.abort())
  await page.locator('#ans-Q1').pressSequentially('Last words.')
  await page.getByRole('button', { name: 'Submit exam' }).click()
  await page.getByRole('button', { name: 'Yes, submit' }).click()
  await expect(page.getByRole('alert')).toContainText('Cannot reach the Assist Zero server')
  await expect(done).toBeHidden()
  endsIn(sid, 4)
  await page.reload()
  await expect(done).toBeVisible({ timeout: 12_000 })
})
