import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

// Guards against a silently non-functional scanner: a known AAA contrast failure must be reported.
test('axe scanner detects an injected AAA contrast failure', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    const p = Object.assign(document.createElement('p'), { textContent: 'low contrast probe' })
    p.style.cssText = 'color:#6b6b6b;background:#ffffff' // ~5.3:1: passes AA, fails AAA
    document.querySelector('main')!.append(p)
  })
  const r = await new AxeBuilder({ page }).withTags(['wcag2aaa']).options({ rules: { 'color-contrast-enhanced': { enabled: true } } }).analyze()
  expect(r.violations.map((v) => v.id)).toContain('color-contrast-enhanced')
  const clean = await new AxeBuilder({ page }).withTags(['wcag2aa', 'wcag2aaa']).options({ rules: { 'color-contrast-enhanced': { enabled: true } } }).exclude('main > p:last-child').analyze()
  console.log(`axe incomplete (needs manual review): ${clean.incomplete.map((i) => `${i.id}×${i.nodes.length}`).join(', ') || 'none'}`)
})
