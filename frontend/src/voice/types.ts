export type ConnState = 'CONNECTING' | 'LIVE' | 'FALLBACK' | 'OFFLINE' | 'ERROR'
export type ProviderKind = 'wispr' | 'webspeech'

export interface EngineStatus { state: ConnState; provider: ProviderKind | null; detail: string }

export interface SpeechConfig {
  wispr: 'CONFIGURED' | 'NOT_CONFIGURED'
  wispr_language: string[]
  web_speech_lang: string
  language_note: string | null
  disclosure: string
}

export interface WisprToken {
  access_token: string; expires_in: number; websocket_url: string; language: string[]; dictionary_context: string[]
}

export interface StartOptions { onPartial: (text: string) => void }

/** One utterance at a time: start() on key/button down, stop() on release resolves the final transcript. */
export interface SpeechProvider {
  readonly kind: ProviderKind
  start(opts: StartOptions): Promise<void>
  stop(): Promise<string>
  abort(): void
}

export type ErrorCode = 'mic-denied' | 'no-mic' | 'network' | 'provider' | 'timeout' | 'unsupported'

export class SpeechError extends Error {
  readonly code: ErrorCode
  constructor(code: ErrorCode, message: string) { super(message); this.code = code }
}

export function micError(e: unknown): SpeechError {
  const name = (e as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return new SpeechError('mic-denied', 'Microphone permission was denied. Keyboard typing still works. Allow the microphone in your browser, then choose Retry.')
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return new SpeechError('no-mic', 'No microphone was found. Keyboard typing still works. Connect a microphone, then choose Retry.')
  if (name === 'NotReadableError')
    return new SpeechError('no-mic', 'The microphone is in use by another application. Keyboard typing still works. Close it, then choose Retry.')
  // Any other getUserMedia failure is still a microphone problem, never a speech-provider one.
  return new SpeechError('no-mic', `The microphone could not be started (${name ?? 'unknown error'}). Keyboard typing still works. Choose Retry.`)
}
