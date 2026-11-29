import { expect, test } from '@playwright/test'
import { hold, setupFrozen, startExam } from './helpers'

test('falls back to browser speech when Wispr credentials are absent (config MOCKED as NOT_CONFIGURED)', async ({ page }) => {
  await page.route('**/speech/config', async (r) => {
    const real = await (await r.fetch()).json()
    await r.fulfill({ json: { ...real, wispr: 'NOT_CONFIGURED' } })
  })
  await setupFrozen(page)
  await expect(page.getByRole('group', { name: /^Voice (FALLBACK|OFFLINE)/ })).toBeVisible()
  await expect(page.getByRole('group', { name: /^Voice / })).toContainText('Wispr Flow is not configured')
})

test('microphone denial: ERROR with retry, answers preserved, keyboard typing still works (denial SIMULATED)', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'))
  })
  await startExam(page)
  await page.locator('#ans-Q1').fill('Typed before the mic failed.')
  await expect(page.getByText('All changes saved.')).toBeVisible()
  await hold(page, 'D', 'this should never arrive')
  await expect(page.getByRole('group', { name: 'Voice ERROR' })).toBeVisible()
  await expect(page.getByRole('alert').filter({ hasText: 'Microphone permission was denied' }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry voice' })).toBeVisible()
  await expect(page.locator('#ans-Q1')).toHaveValue('Typed before the mic failed.')
  await page.locator('#ans-Q1').pressSequentially(' Still typing.')
  await expect(page.getByText('All changes saved.')).toBeVisible()
})

test('network loss shows OFFLINE and voice recovers when the connection returns', async ({ page, context }) => {
  await startExam(page)
  await expect(page.getByRole('group', { name: 'Voice LIVE' })).toBeVisible()
  await context.setOffline(true)
  await expect(page.getByRole('group', { name: 'Voice OFFLINE' })).toBeVisible()
  await context.setOffline(false)
  await expect(page.getByRole('group', { name: 'Voice LIVE' })).toBeVisible()
})
