// MOCKED: a fake WebSocket and fake microphone; the real Wispr Flow service is not contacted.
import { describe, expect, it, vi } from 'vitest'
import { PACKET_SAMPLES } from './pcm'
import type { WisprToken } from './types'
import { WisprProvider } from './wispr'

class FakeSocket {
  static last: FakeSocket
  sent: Record<string, unknown>[] = []
  readyState = 0
  onopen: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  url: string
  constructor(url: string) { this.url = url; FakeSocket.last = this; setTimeout(() => { this.readyState = 1; this.onopen?.() }) }
  send(d: string) { this.sent.push(JSON.parse(d)) }
  close() { this.readyState = 3 }
  reply(m: object) { this.onmessage?.({ data: JSON.stringify(m) }) }
}

const token: WisprToken = { access_token: 'jwt', expires_in: 900, websocket_url: 'wss://example.test/client_ws',
  language: ['en'], dictionary_context: ['Dijkstra', 'heap'] }

function setup() {
  let push: (f: Float32Array, rate: number) => void = () => {}
  const stopMic = vi.fn()
  const capture = vi.fn(async (cb: typeof push) => { push = cb; return stopMic })
  const p = new WisprProvider(async () => token, capture, FakeSocket as unknown as typeof WebSocket)
  return { p, stopMic, speak: (seconds: number) => push(new Float32Array(16000 * seconds).fill(0.1), 16000) }
}

describe('WisprProvider protocol', () => {
  it('authenticates, streams equal 1 s packets with packet positions, commits, returns the final text', async () => {
    const { p, stopMic, speak } = setup()
    const partials: string[] = []
    const started = p.start({ onPartial: (t) => partials.push(t) })
    await vi.waitFor(() => expect(FakeSocket.last.sent.length).toBe(1))
    const ws = FakeSocket.last
    expect(ws.url).toBe('wss://example.test/client_ws?client_key=Bearer%20jwt')
    expect(ws.sent[0]).toEqual({ type: 'auth', access_token: 'jwt', language: ['en'],
      context: { app: { name: 'Assist Zero', type: 'other' }, dictionary_context: ['Dijkstra', 'heap'] } })
    speak(1.5) // spoken before auth completes: queued, not lost
    ws.reply({ status: 'auth' })
    await started
    speak(1)
    const stopped = p.stop()
    const appends = ws.sent.filter((m) => m.type === 'append') as { position: number; audio_packets: { packets: string[]; packet_duration: number; audio_encoding: string; byte_encoding: string } }[]
    expect(appends.map((a) => a.position)).toEqual([0, 1, 2])
    for (const a of appends) {
      expect(atob(a.audio_packets.packets[0]).length).toBe(PACKET_SAMPLES * 2) // every packet exactly 1 s of int16
      expect(a.audio_packets).toMatchObject({ packet_duration: 1, audio_encoding: 'wav', byte_encoding: 'base64' })
    }
    expect(ws.sent.at(-1)).toEqual({ type: 'commit', total_packets: 3 })
    ws.reply({ status: 'text', final: false, body: { text: 'merge sort is' } })
    ws.reply({ status: 'text', final: true, body: { text: 'Merge sort is stable.' } })
    expect(await stopped).toBe('Merge sort is stable.')
    expect(partials).toContain('merge sort is')
    expect(stopMic).toHaveBeenCalled()
  })

  it('returns empty text without committing when nothing was captured', async () => {
    const { p } = setup()
    const started = p.start({ onPartial: () => {} })
    await vi.waitFor(() => expect(FakeSocket.last.sent.length).toBe(1))
    FakeSocket.last.reply({ status: 'auth' })
    await started
    expect(await p.stop()).toBe('')
    expect(FakeSocket.last.sent.some((m) => m.type === 'commit')).toBe(false)
  })

  it('rejects on a provider error status', async () => {
    const { p, speak } = setup()
    const started = p.start({ onPartial: () => {} })
    await vi.waitFor(() => expect(FakeSocket.last.sent.length).toBe(1))
    FakeSocket.last.reply({ status: 'auth' })
    await started
    speak(1)
    const stopped = p.stop()
    FakeSocket.last.reply({ status: 'error', message: 'bad audio' })
    await expect(stopped).rejects.toThrow(/Wispr Flow reported an error/)
  })

  it('maps microphone denial to a mic-denied error', async () => {
    const denied = Object.assign(new Error('denied'), { name: 'NotAllowedError' })
    const p = new WisprProvider(async () => token, async () => { throw denied }, FakeSocket as unknown as typeof WebSocket)
    await expect(p.start({ onPartial: () => {} })).rejects.toMatchObject({ code: 'mic-denied' })
    const odd = Object.assign(new Error('x'), { name: 'NotSupportedError' })
    const q = new WisprProvider(async () => token, async () => { throw odd }, FakeSocket as unknown as typeof WebSocket)
    await expect(q.start({ onPartial: () => {} })).rejects.toMatchObject({ code: 'no-mic' })  // a mic fault, not a Wispr fault
  })
})
