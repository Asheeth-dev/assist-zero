import { afterEach, expect, test, vi } from 'vitest'
import { api } from './api'

afterEach(() => { vi.unstubAllGlobals() })

test('a stalled request gives up at its time limit, so the answer box cannot stay locked', async () => {
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) => new Promise((_, reject) => {
    init.signal?.addEventListener('abort', () => { reject(init.signal!.reason as Error) })
  }))
  await expect(api('/x', { body: {}, timeoutMs: 20 })).rejects.toMatchObject({ status: 0, message: expect.stringContaining('Cannot reach') })
}, 1000)
