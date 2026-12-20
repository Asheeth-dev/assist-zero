// Opens Assist Zero in a phone-sized window on this computer, emulating an Android phone (Pixel 7 by default):
// mobile viewport, touch input, Android user agent and a granted microphone.
//   npm run phone:preview                      -> https://localhost:5174 (start `npm run dev:phone` first)
//   npm run phone:preview -- http://localhost:5173 "Galaxy S9+"
import { chromium, devices } from '@playwright/test'

const url = process.argv[2] ?? 'https://localhost:5174'
const deviceName = process.argv[3] ?? 'Pixel 7'
const device = devices[deviceName]
if (!device) {
  console.error(`Unknown device "${deviceName}". Try one of: ${Object.keys(devices).filter((d) => !/landscape/.test(d)).slice(0, 40).join(', ')}…`)
  process.exit(1)
}

const browser = await chromium.launch({
  headless: false,
  executablePath: process.env.CHROME || undefined,
  args: ['--use-fake-ui-for-media-stream', `--window-size=${device.viewport.width + 40},${device.viewport.height + 140}`],
})
const context = await browser.newContext({
  ...device,
  ignoreHTTPSErrors: true,                       // the dev certificate is self-signed
  permissions: ['microphone'],
})
const page = await context.newPage()
await page.goto(url)
console.log(`Showing ${url} as a ${deviceName} (${device.viewport.width}x${device.viewport.height}, touch). Close the window to stop.`)
await new Promise((resolve) => browser.on('disconnected', resolve))
