import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { speak, stopSpeaking } from './tts'

type Fake = { text: string; lang: string; voice: SpeechSynthesisVoice | null; onstart?: () => void; onend?: () => void; onerror?: (e: { error: string }) => void }
let spoken: Fake[]
let synth: { speaking: boolean; pending: boolean; cancel: ReturnType<typeof vi.fn>; speak: (u: Fake) => void; getVoices: () => SpeechSynthesisVoice[] }
const voice = (lang: string, isDefault = false) => ({ lang, default: isDefault, name: lang }) as SpeechSynthesisVoice

beforeEach(() => {
  spoken = []
  synth = { speaking: false, pending: false, cancel: vi.fn(), speak: (u) => { spoken.push(u) }, getVoices: () => [voice('en-US', true)] }
  vi.stubGlobal('speechSynthesis', synth)
  vi.stubGlobal('SpeechSynthesisUtterance', class { text: string; lang = ''; rate = 1; voice = null; constructor(t: string) { this.text = t } })
  document.body.innerHTML = '<div id="sr-announcer"></div>'
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

const opts = { rate: 1, language: 'en', screenReaderMode: false }

describe('speak', () => {
  it('does not cancel when nothing is playing (Chrome drops speech right after cancel)', () => {
    void speak('hello', opts)
    expect(synth.cancel).not.toHaveBeenCalled()
    expect(spoken).toHaveLength(1)
  })

  it('cancels speech that is already playing', () => {
    synth.speaking = true
    void speak('hello', opts)
    expect(synth.cancel).toHaveBeenCalled()
  })

  it('uses the default voice when none matches the language, instead of failing', () => {
    void speak('hello', opts)
    expect(spoken[0].voice?.lang).toBe('en-US')
  })

  it('prefers a voice for the requested language', () => {
    synth.getVoices = () => [voice('en-US', true), voice('en-IN')]
    void speak('hello', opts)
    expect(spoken[0].voice?.lang).toBe('en-IN')
  })

  it('gives up and announces the text when speech never starts (Chrome can hang without an error)', async () => {
    vi.useFakeTimers()
    synth.cancel = vi.fn(() => spoken[0].onerror?.({ error: 'canceled' }))
    const done = speak('hello', opts)
    vi.advanceTimersByTime(1900)
    expect(synth.cancel).not.toHaveBeenCalled()
    vi.advanceTimersByTime(200)
    expect(await done).toBe(false)
    expect(synth.cancel).toHaveBeenCalledTimes(1)
    expect(document.getElementById('sr-announcer')?.textContent).toBe('hello')
  })

  it('does not interrupt speech that started in time', async () => {
    vi.useFakeTimers()
    const done = speak('hello', opts)
    spoken[0].onstart?.()
    vi.advanceTimersByTime(10_000)
    expect(synth.cancel).not.toHaveBeenCalled()
    spoken[0].onend?.()
    expect(await done).toBe(true)
  })

  it('does not announce text that was stopped before it started', () => {
    vi.useFakeTimers()
    void speak('hello', opts)
    stopSpeaking()
    vi.advanceTimersByTime(10_000)
    expect(synth.cancel).toHaveBeenCalledTimes(1)
    expect(document.getElementById('sr-announcer')?.textContent).toBe('')
  })

  it('announces the text when the browser cannot speak', async () => {
    vi.useFakeTimers()
    const done = speak('hello', opts)
    spoken[0].onerror?.({ error: 'synthesis-failed' })
    await done
    vi.advanceTimersByTime(50)
    expect(document.getElementById('sr-announcer')?.textContent).toContain('hello')
  })
})
