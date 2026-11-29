// MOCKED SpeechRecognition constructor: the browser speech service is not contacted.
import { describe, expect, it } from 'vitest'
import { WebSpeechProvider } from './webspeech'

class FakeRec {
  static last: FakeRec
  lang = ''; continuous = false; interimResults = false
  onresult: ((e: unknown) => void) | null = null
  onerror: ((e: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  onstart: (() => void) | null = null
  constructor() { FakeRec.last = this }
  start() { setTimeout(() => this.onstart?.()) }
  stop() { setTimeout(() => this.onend?.()) }
  abort() {}
  emit(results: [string, boolean][], resultIndex = 0) {
    this.onresult?.({ resultIndex, results: results.map(([t, f]) => Object.assign([{ transcript: t }], { isFinal: f })) })
  }
}

describe('WebSpeechProvider', () => {
  it('uses the session language and returns final plus trailing interim words', async () => {
    const p = new WebSpeechProvider('hi-IN', FakeRec as never)
    const partials: string[] = []
    await p.start({ onPartial: (t) => partials.push(t) })
    expect(FakeRec.last).toMatchObject({ lang: 'hi-IN', continuous: true, interimResults: true })
    FakeRec.last.emit([['the heap', true], [' prop', false]])
    expect(partials.at(-1)).toBe('the heap prop')
    expect(await p.stop()).toBe('the heap prop')
  })

  it('reports microphone denial', async () => {
    class Denied extends FakeRec { start() { setTimeout(() => { this.onerror?.({ error: 'not-allowed' }); this.onend?.() }) } }
    await expect(new WebSpeechProvider('en-IN', Denied as never).start({ onPartial: () => {} })).rejects.toMatchObject({ code: 'mic-denied' })
  })

  it('is unsupported when the browser has no recogniser', async () => {
    await expect(new WebSpeechProvider('en-IN', null).start({ onPartial: () => {} })).rejects.toMatchObject({ code: 'unsupported' })
  })
})
