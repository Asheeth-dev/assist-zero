import { announce } from './a11y'

const LANG: Record<string, string> = { en: 'en-IN', hinglish: 'en-IN', hi: 'hi-IN', kn: 'kn-IN' }

export interface SpeakOptions { rate: number; language: string; screenReaderMode: boolean }

/** Speak feedback aloud, or hand it to the user's screen reader (via the live region) in screen-reader mode
 *  so the two voices never talk over each other. Resolves when speech ends: false if the browser could not speak
 *  and the text was announced instead. */
export function speak(text: string, o: SpeakOptions): Promise<boolean> {
  if (!text) return Promise.resolve(true)
  if (o.screenReaderMode || !('speechSynthesis' in window)) { announce(text); return Promise.resolve(o.screenReaderMode) }
  window.clearTimeout(watchdog)
  // Chrome can silently drop an utterance queued right after cancel(), so only cancel real speech.
  if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  const lang = LANG[o.language] ?? 'en-IN'
  const voices = speechSynthesis.getVoices()
  // Many systems have no en-IN/hi-IN/kn-IN voice; asking for one then fails. Fall back to the browser's default voice.
  u.voice = voices.find((v) => v.lang === lang) ?? voices.find((v) => v.lang.startsWith(lang.slice(0, 2))) ?? voices.find((v) => v.default) ?? null
  u.lang = u.voice?.lang ?? lang
  u.rate = o.rate
  playing.add(u) // Chrome garbage-collects unreferenced utterances and never fires onend
  return new Promise((resolve) => {
    const finish = (spoken: boolean) => {
      playing.delete(u)
      window.clearTimeout(timer)
      if (!spoken) announce(text)
      resolve(spoken)
    }
    // A stuck Chrome accepts speech but never starts it or reports an error.
    const timer = watchdog = window.setTimeout(() => {
      u.onerror = null // the cancel below is ours, and the text is already announced
      finish(false)
      speechSynthesis.cancel()
    }, START_TIMEOUT_MS)
    u.onstart = () => window.clearTimeout(timer)
    u.onend = () => finish(true)
    // 'interrupted'/'canceled' are our own cancel(); anything else means no audio.
    u.onerror = (e) => finish(e.error === 'interrupted' || e.error === 'canceled')
    speechSynthesis.speak(u)
  })
}

const START_TIMEOUT_MS = 2000
let watchdog: number | undefined
const playing = new Set<SpeechSynthesisUtterance>()

export function stopSpeaking() {
  window.clearTimeout(watchdog)
  if ('speechSynthesis' in window) speechSynthesis.cancel()
}
