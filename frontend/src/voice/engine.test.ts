// MOCKED providers and backend calls: exercises the connection state machine only.
import { describe, expect, it, vi } from 'vitest'
import { VoiceEngine, type EngineDeps } from './engine'
import { SpeechError, type SpeechConfig, type SpeechProvider } from './types'

const config = (wispr: SpeechConfig['wispr']): SpeechConfig =>
  ({ wispr, wispr_language: ['en'], web_speech_lang: 'en-IN', language_note: null, disclosure: 'external' })

function provider(kind: SpeechProvider['kind'], over: Partial<SpeechProvider> = {}): SpeechProvider {
  return { kind, start: vi.fn(async () => {}), stop: vi.fn(async () => `${kind} text`), abort: vi.fn(), ...over }
}

function deps(over: Partial<EngineDeps> = {}): EngineDeps {
  return {
    fetchConfig: async () => config('CONFIGURED'),
    mintToken: async () => ({ access_token: 't', expires_in: 900, websocket_url: 'wss://x', language: ['en'], dictionary_context: [] }),
    makeWispr: () => provider('wispr'), makeWebSpeech: () => provider('webspeech'),
    hasWebSpeech: () => true, isOnline: () => true, ...over,
  }
}

describe('VoiceEngine states', () => {
  it('LIVE with Wispr when configured and a token can be minted', async () => {
    const e = new VoiceEngine(deps()); await e.init()
    expect(e.status).toMatchObject({ state: 'LIVE', provider: 'wispr' })
    await e.begin(() => {}); expect(await e.end()).toBe('wispr text')
  })

  it('FALLBACK to browser speech when Wispr credentials are absent', async () => {
    const e = new VoiceEngine(deps({ fetchConfig: async () => config('NOT_CONFIGURED') })); await e.init()
    expect(e.status.state).toBe('FALLBACK'); expect(e.status.detail).toMatch(/not configured/)
    await e.begin(() => {}); expect(await e.end()).toBe('webspeech text')
  })

  it('FALLBACK when Wispr token minting fails', async () => {
    const e = new VoiceEngine(deps({ mintToken: async () => { throw new Error('Wispr Flow is unreachable') } })); await e.init()
    expect(e.status.state).toBe('FALLBACK'); expect(e.status.detail).toMatch(/unreachable/)
  })

  it('OFFLINE when there is neither Wispr nor Web Speech, or no network', async () => {
    const a = new VoiceEngine(deps({ fetchConfig: async () => config('NOT_CONFIGURED'), hasWebSpeech: () => false })); await a.init()
    expect(a.status.state).toBe('OFFLINE')
    await expect(a.begin(() => {})).rejects.toThrow()
    const b = new VoiceEngine(deps({ isOnline: () => false })); await b.init()
    expect(b.status.state).toBe('OFFLINE')
  })

  it('switches the same utterance to the fallback when Wispr fails to start', async () => {
    const web = provider('webspeech')
    const e = new VoiceEngine(deps({ makeWispr: () => provider('wispr', { start: async () => { throw new SpeechError('network', 'down') } }),
      makeWebSpeech: () => web }))
    await e.init(); await e.begin(() => {})
    expect(e.status.state).toBe('FALLBACK'); expect(web.start).toHaveBeenCalled()
  })

  it('ERROR on microphone denial, and Retry re-initialises', async () => {
    let deny = true
    const e = new VoiceEngine(deps({ makeWispr: () => provider('wispr', { start: async () => { if (deny) throw new SpeechError('mic-denied', 'Microphone permission was denied.') } }) }))
    await e.init()
    await expect(e.begin(() => {})).rejects.toMatchObject({ code: 'mic-denied' })
    expect(e.status.state).toBe('ERROR')
    deny = false; await e.init(); expect(e.status.state).toBe('LIVE')
  })

  it('a failed transcription falls back and reports that answers are safe', async () => {
    const e = new VoiceEngine(deps({ makeWispr: () => provider('wispr', { stop: async () => { throw new SpeechError('timeout', 'No transcript.') } }) }))
    await e.init(); await e.begin(() => {})
    await expect(e.end()).rejects.toThrow(/answers are safe/)
    expect(e.status.state).toBe('FALLBACK')
  })

  it('goes OFFLINE when the network drops and recovers when it returns', async () => {
    const e = new VoiceEngine(deps()); await e.init()
    e.setOnline(false); expect(e.status.state).toBe('OFFLINE')
    e.setOnline(true); await vi.waitFor(() => expect(e.status.state).toBe('LIVE'))
  })
})
