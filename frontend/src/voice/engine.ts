/** Voice engine: picks a provider and exposes a truthful connection state.
 *  CONNECTING  minting a Wispr token / opening the first connection
 *  LIVE        Wispr Flow reachable and authenticated
 *  FALLBACK    browser Web Speech in use (Wispr not configured, or it failed: reason in `detail`)
 *  OFFLINE     no speech service usable (no network, or no Web Speech and no Wispr) - typing still works
 *  ERROR       a blocking problem the student must fix (e.g. microphone permission denied); Retry re-runs init */
import { api } from '../lib/api'
import { SpeechError, type EngineStatus, type SpeechConfig, type SpeechProvider, type WisprToken } from './types'
import { webSpeechCtor, WebSpeechProvider } from './webspeech'
import { WisprProvider } from './wispr'

export interface EngineDeps {
  fetchConfig: () => Promise<SpeechConfig>
  mintToken: () => Promise<WisprToken>
  makeWispr: (getToken: () => Promise<WisprToken>) => SpeechProvider
  makeWebSpeech: (lang: string) => SpeechProvider
  hasWebSpeech: () => boolean
  isOnline: () => boolean
}

export function defaultDeps(sid: string): EngineDeps {
  return {
    fetchConfig: () => api<SpeechConfig>(`/sessions/${sid}/speech/config`),
    mintToken: () => api<WisprToken>(`/sessions/${sid}/speech/token`, { method: 'POST' }),
    makeWispr: (getToken) => new WisprProvider(getToken),
    makeWebSpeech: (lang) => new WebSpeechProvider(lang),
    hasWebSpeech: () => webSpeechCtor() !== null,
    isOnline: () => navigator.onLine,
  }
}

export class VoiceEngine {
  status: EngineStatus = { state: 'CONNECTING', provider: null, detail: 'Starting the voice engine…' }
  config: SpeechConfig | null = null
  private listeners = new Set<(s: EngineStatus) => void>()
  private token: { value: WisprToken; until: number } | null = null
  private active: SpeechProvider | null = null

  private readonly deps: EngineDeps
  constructor(deps: EngineDeps) { this.deps = deps }

  subscribe(fn: (s: EngineStatus) => void): () => void {
    this.listeners.add(fn); fn(this.status)
    return () => { this.listeners.delete(fn) }
  }

  private set(state: EngineStatus['state'], provider: EngineStatus['provider'], detail: string) {
    this.status = { state, provider, detail }
    this.listeners.forEach((fn) => fn(this.status))
  }

  private async getToken(): Promise<WisprToken> {
    if (this.token && Date.now() < this.token.until) return this.token.value
    const value = await this.deps.mintToken()
    this.token = { value, until: Date.now() + Math.max(30, value.expires_in - 60) * 1000 }
    return value
  }

  private fallback(reason: string) {
    if (!this.deps.isOnline()) this.set('OFFLINE', null, 'No network connection. Keyboard typing still works; voice resumes when the connection returns.')
    else if (this.deps.hasWebSpeech()) this.set('FALLBACK', 'webspeech', `Browser speech recognition in use. ${reason}`)
    else this.set('OFFLINE', null, `No speech service available in this browser. ${reason} Keyboard typing still works.`)
  }

  async init(): Promise<void> {
    this.set('CONNECTING', null, 'Checking speech providers…')
    try {
      this.config = await this.deps.fetchConfig()
    } catch (e) {
      this.set('ERROR', null, (e as Error).message); return
    }
    if (!this.deps.isOnline()) { this.fallback(''); return }
    if (this.config.wispr !== 'CONFIGURED') { this.fallback('Wispr Flow is not configured on this server.'); return }
    this.set('CONNECTING', 'wispr', 'Connecting to Wispr Flow…')
    try {
      this.token = null
      await this.getToken()
      this.set('LIVE', 'wispr', 'Wispr Flow real-time transcription ready.')
    } catch (e) {
      this.fallback(`Wispr Flow unavailable: ${(e as Error).message}`)
    }
  }

  setOnline(online: boolean) {
    if (!online) this.set('OFFLINE', null, 'No network connection. Keyboard typing still works; voice resumes when the connection returns.')
    else if (this.status.state === 'OFFLINE') void this.init()
  }

  get busy() { return this.active !== null }

  /** Begin one utterance. Throws SpeechError if no provider can start; answers are never affected. */
  async begin(onPartial: (t: string) => void): Promise<void> {
    if (this.active) return
    const { state } = this.status
    if (state === 'OFFLINE' || state === 'ERROR' || state === 'CONNECTING' || !this.config)
      throw new SpeechError('unsupported', this.status.detail)
    const useWispr = state === 'LIVE'
    const p = useWispr ? this.deps.makeWispr(() => this.getToken()) : this.deps.makeWebSpeech(this.config.web_speech_lang)
    this.active = p
    try {
      await p.start({ onPartial })
    } catch (e) {
      this.active = null
      const err = e instanceof SpeechError ? e : new SpeechError('provider', String(e))
      if (err.code === 'mic-denied' || err.code === 'no-mic') { this.set('ERROR', null, err.message); throw err }
      if (useWispr) {
        // Wispr failed to start: switch to the browser fallback and start it for this same utterance.
        this.fallback(`Wispr Flow failed (${err.message}).`)
        if (this.status.state === 'FALLBACK') return this.begin(onPartial)
      } else {
        this.fallback(err.message)
      }
      throw err
    }
  }

  /** End the utterance and return the final transcript ('' if nothing was heard). */
  async end(): Promise<string> {
    const p = this.active
    if (!p) return ''
    try {
      return await p.stop()
    } catch (e) {
      const err = e instanceof SpeechError ? e : new SpeechError('provider', String(e))
      if (p.kind === 'wispr') this.fallback(`Wispr Flow failed (${err.message}).`)
      throw new SpeechError(err.code, `${err.message} Nothing was added; please say it again. Your answers are safe.`)
    } finally {
      this.active = null
    }
  }

  abort() { this.active?.abort(); this.active = null }
}
