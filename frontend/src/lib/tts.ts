import { announce } from './a11y'

const LANG: Record<string, string> = { en: 'en-IN', hinglish: 'en-IN', hi: 'hi-IN', kn: 'kn-IN' }

export interface SpeakOptions { rate: number; language: string; screenReaderMode: boolean }

/** Speak feedback aloud, or hand it to the user's screen reader (via the live region) in screen-reader mode
 *  so the two voices never talk over each other. Returns when speech ends. */
export function speak(text: string, o: SpeakOptions): Promise<void> {
  if (!text) return Promise.resolve()
  if (o.screenReaderMode || !('speechSynthesis' in window)) { announce(text); return Promise.resolve() }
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
    u.onend = () => { playing.delete(u); resolve() }
    u.onerror = (e) => {
      playing.delete(u)
      // 'interrupted'/'canceled' are our own cancel(); anything else means no audio, so show the text instead.
      if (e.error !== 'interrupted' && e.error !== 'canceled') announce(text)
      resolve()
    }
    speechSynthesis.speak(u)
  })
}

const playing = new Set<SpeechSynthesisUtterance>()

export function stopSpeaking() {
  if ('speechSynthesis' in window) speechSynthesis.cancel()
}
