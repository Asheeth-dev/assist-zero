/** Browser Web Speech API fallback (Chrome/Edge/Safari). Audio is processed by the browser vendor's service. */
import { SpeechError, type SpeechProvider, type StartOptions } from './types'

interface Alternative { transcript: string }
interface Result { isFinal: boolean; 0: Alternative }
interface ResultEvent { resultIndex: number; results: ArrayLike<Result> }
interface Recognition {
  lang: string; continuous: boolean; interimResults: boolean
  onresult: ((e: ResultEvent) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  onstart: (() => void) | null
  start(): void; stop(): void; abort(): void
}
type RecognitionCtor = new () => Recognition

export function webSpeechCtor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

const ERRORS: Record<string, [SpeechError['code'], string]> = {
  'not-allowed': ['mic-denied', 'Microphone permission was denied. Keyboard typing still works. Allow the microphone in your browser, then choose Retry.'],
  'service-not-allowed': ['mic-denied', 'The browser speech service is blocked. Keyboard typing still works.'],
  'audio-capture': ['no-mic', 'No microphone was found. Keyboard typing still works.'],
  network: ['network', 'The browser speech service is unreachable. Keyboard typing still works.'],
  'language-not-supported': ['unsupported', 'This browser cannot recognise the chosen language.'],
}

export class WebSpeechProvider implements SpeechProvider {
  readonly kind = 'webspeech' as const
  private rec: Recognition | null = null
  private finals: string[] = []
  private interim = ''
  private ended: Promise<void> = Promise.resolve()
  private error: SpeechError | null = null

  private readonly lang: string
  private readonly Ctor: RecognitionCtor | null
  constructor(lang: string, Ctor: RecognitionCtor | null = webSpeechCtor()) { this.lang = lang; this.Ctor = Ctor }

  start({ onPartial }: StartOptions): Promise<void> {
    if (!this.Ctor) return Promise.reject(new SpeechError('unsupported', 'This browser has no built-in speech recognition. Keyboard typing still works.'))
    const rec = new this.Ctor()
    this.rec = rec; this.finals = []; this.interim = ''; this.error = null
    rec.lang = this.lang; rec.continuous = true; rec.interimResults = true
    rec.onresult = (e) => {
      this.interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        if (r.isFinal) this.finals.push(r[0].transcript.trim()); else this.interim += r[0].transcript
      }
      onPartial([...this.finals, this.interim.trim()].filter(Boolean).join(' '))
    }
    return new Promise((resolve, reject) => {
      let started = false
      this.ended = new Promise((done) => { rec.onend = () => { done(); if (!started) reject(this.error ?? new SpeechError('provider', 'Speech recognition stopped unexpectedly.')) } })
      rec.onstart = () => { started = true; resolve() }
      rec.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return
        const [code, msg] = ERRORS[e.error] ?? ['provider', `Speech recognition error: ${e.error}.`]
        this.error = new SpeechError(code, msg)
        if (!started) reject(this.error)
      }
      try { rec.start() } catch (err) { reject(new SpeechError('provider', String(err))) }
    })
  }

  async stop(): Promise<string> {
    this.rec?.stop()
    await this.ended
    this.rec = null
    if (this.error && !this.finals.length) throw this.error
    // Words still interim at release are kept: they are the student's own speech.
    return [...this.finals, this.interim.trim()].filter(Boolean).join(' ').trim()
  }

  abort(): void { this.rec?.abort(); this.rec = null }
}
