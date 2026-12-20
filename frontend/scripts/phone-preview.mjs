// Shows Assist Zero inside a phone frame, centred in a full-size window on this computer.
// The app runs at an Android phone's screen size (Pixel 7 by default) with touch input, an Android user agent
// and a granted microphone.
//   npm run phone:preview                      -> https://localhost:5174 (start `npm run dev:phone` first)
//   npm run phone:preview -- http://localhost:5173 "Galaxy S9+"
import { readFileSync } from 'node:fs'
import { chromium, devices } from '@playwright/test'

const url = new URL(process.argv[2] ?? 'https://localhost:5174')
const deviceName = process.argv[3] ?? 'Pixel 7'
const device = devices[deviceName]
if (!device) {
  console.error(`Unknown device "${deviceName}". Try one of: ${Object.keys(devices).filter((d) => !/landscape/.test(d)).slice(0, 40).join(', ')}…`)
  process.exit(1)
}

const frame = readFileSync(new URL('./phone-frame.html', import.meta.url), 'utf8')
  .replaceAll('__WIDTH__', String(device.viewport.width))
  .replaceAll('__HEIGHT__', String(device.viewport.height))
  .replaceAll('__DEVICE__', deviceName)
const framePath = `${url.origin}/__phone-preview`

async function open(scale) {
  const browser = await chromium.launch({
    headless: false,
    executablePath: process.env.CHROME || undefined,
    args: ['--start-maximized', '--use-fake-ui-for-media-stream', ...(scale ? [`--force-device-scale-factor=${scale}`] : [])],
  })
  const context = await browser.newContext({
    viewport: null,                              // use the whole maximised window; the frame centres itself
    userAgent: device.userAgent,
    hasTouch: true,
    ignoreHTTPSErrors: true,                     // the dev certificate is self-signed
    permissions: ['microphone'],
  })
  // Serve the frame from the app's own origin so the app inside it keeps its SameSite=Strict login cookies.
  await context.route(framePath, (route) => route.fulfill({ contentType: 'text/html', body: frame }))
  const page = await context.newPage()
  await page.goto(framePath)
  return { browser, page }
}

let { browser, page } = await open()
// If the phone is taller than the window, scale the whole window (not the page) so the phone fits.
// Scaling inside the page would put the app on fractional pixels, which makes Chrome draw page text over fixed bars.
const fit = await page.evaluate(() => {
  const need = document.getElementById('stage').offsetHeight + 28 + 24
  return { need, have: innerHeight, dpr: devicePixelRatio }
})
if (fit.have < fit.need) {
  const scale = Math.floor((fit.dpr * fit.have / fit.need) * 20) / 20
  await browser.close()
  ;({ browser, page } = await open(scale))
}
console.log(`Showing ${url.origin} in a ${deviceName} frame (${device.viewport.width}x${device.viewport.height}, touch). Close the window to stop.`)
await new Promise((resolve) => browser.on('disconnected', resolve))
