import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { invigilatorLogin, setupFrozen, startExam } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'wcag2aaa']

async function scan(page: Page, label: string) {
  // color-contrast-enhanced (AAA 7:1) is disabled by default in axe; tag selection alone does not enable it.
  const r = await new AxeBuilder({ page }).withTags(TAGS).options({ rules: { 'color-contrast-enhanced': { enabled: true } } }).analyze()
  const v = r.violations.map((x) => `${label}: ${x.id} (${x.impact}) ${x.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)
  expect(v, v.join('\n')).toEqual([])
}

async function noHorizontalScroll(page: Page, label: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(over, `${label} overflows horizontally by ${over}px at phone width`).toBeLessThanOrEqual(0)
}

test('setup page passes axe (WCAG 2.2 AA + AAA contrast) in all three themes', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByLabel('Candidate name')).toBeVisible()
  for (const theme of ['dark', 'high', 'light']) {
    await page.getByLabel('Contrast theme').selectOption(theme)
    await scan(page, `setup/${theme}`)
  }
})

test('dictionary, console, Q2–Q4 and invigilator pages pass axe', async ({ page, browser }) => {
  await setupFrozen(page)
  await scan(page, 'dictionary-frozen')
  await page.getByRole('link', { name: 'Go to exam console' }).click()
  await expect(page.getByRole('button', { name: 'Start exam' })).toBeVisible()
  await scan(page, 'console-start')
  await page.getByRole('button', { name: 'Start exam' }).click()
  await expect(page.getByText('Question 1 · Essay')).toBeVisible()
  await scan(page, 'console-q1')
  for (const n of [2, 3, 4]) {
    await page.getByRole('button', { name: new RegExp(`^Question ${n}`) }).click()
    await expect(page.getByText(new RegExp(`^Question ${n} ·`))).toBeVisible()
    await scan(page, `console-q${n}`)
  }
  const inv = await (await browser.newContext()).newPage()
  await inv.goto('/invigilator')
  await expect(inv.getByLabel('Invigilator passcode')).toBeVisible()  // not the loading message
  await scan(inv, 'invigilator-login')
  await invigilatorLogin(inv)
  await scan(inv, 'invigilator-list')
  await inv.getByRole('link', { name: /Open/ }).first().click()
  await expect(inv.getByText(/Live audit feed/)).toBeVisible()
  await scan(inv, 'invigilator-detail')
})

test('phone width (375px): no horizontal page scroll on any screen', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 375, height: 800 } })).newPage()
  await page.goto('/')
  await noHorizontalScroll(page, 'setup')
  const sid = await startExam(page)
  for (const n of [1, 2, 3, 4]) {
    await page.getByRole('button', { name: new RegExp(`^Question ${n}`) }).click()
    await expect(page.getByText(new RegExp(`^Question ${n} ·`))).toBeVisible()
    await noHorizontalScroll(page, `console-q${n}`)
  }
  expect(sid).toBeTruthy()
})
