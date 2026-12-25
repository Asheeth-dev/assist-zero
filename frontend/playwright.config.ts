import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig } from '@playwright/test'

/* E2E stack, started fresh for every run:
 *   MOCK Wispr Flow (backend/tests/mock_wispr.py) :8765  - not the real service; returns scripted transcripts
 *   FastAPI backend :8100 (fresh SQLite DB + keys in a temp dir; Wispr pointed at the mock; Claude not configured)
 *   Vite :5180 proxying /api -> :8100 */
export const E2E_DIR = join(tmpdir(), 'assist-zero-e2e')
export const SCRIPT_FILE = join(E2E_DIR, 'next-transcript.txt')
export const DB_FILE = join(E2E_DIR, 'e2e.db')
export const PASSCODE = 'e2e-invigilator-pass'
export const APPROVAL = 'e2e-approval-pass'

const isMain = !process.env.AZ_E2E_INIT
if (isMain) {
  process.env.AZ_E2E_INIT = '1'
  rmSync(E2E_DIR, { recursive: true, force: true })
  mkdirSync(E2E_DIR, { recursive: true })
  const hash = (passcode: string) => execSync(`uv run --quiet python -m app.security hash ${passcode}`, { cwd: '../backend' }).toString().trim()
  process.env.AZ_E2E_HASH = hash(PASSCODE)
  process.env.AZ_E2E_APPROVAL_HASH = hash(APPROVAL)
}
const chromium = '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome'
const backendEnv = {
  DATABASE_URL: `sqlite:///${DB_FILE}`, KEY_DIR: join(E2E_DIR, 'keys'), INVIGILATOR_PASSCODE_HASH: process.env.AZ_E2E_HASH!,
  APPROVAL_PASSCODE_HASH: process.env.AZ_E2E_APPROVAL_HASH!,
  WISPR_API_KEY: 'mock-org-key', WISPR_API_BASE: 'http://127.0.0.1:8765/api/v1/dash',
  WISPR_WS_URL: 'ws://127.0.0.1:8765/api/v1/dash/client_ws', ANTHROPIC_API_KEY: '',
  ...(existsSync(chromium) ? { PDF_CHROMIUM_PATH: chromium } : {}),
}

export default defineConfig({
  testDir: './e2e',
  workers: 1, // specs share the mock's scripted-transcript file
  timeout: 60_000,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5180',
    trace: 'off',
    permissions: ['microphone'],
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  },
  webServer: [
    { command: 'uv run --quiet uvicorn tests.mock_wispr:app --port 8765', cwd: '../backend', url: 'http://127.0.0.1:8765/docs',
      env: { MOCK_WISPR_SCRIPT: SCRIPT_FILE }, reuseExistingServer: false, timeout: 60_000 },
    { command: 'uv run --quiet uvicorn app.main:app --port 8100', cwd: '../backend', url: 'http://127.0.0.1:8100/api/health',
      env: backendEnv, reuseExistingServer: false, timeout: 60_000 },
    { command: 'npx vite --port 5180 --strictPort', url: 'http://localhost:5180', env: { API_TARGET: 'http://127.0.0.1:8100' },
      reuseExistingServer: false, timeout: 60_000 },
  ],
})
