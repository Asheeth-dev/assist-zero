import { announce } from './a11y'

const LANG: Record<string, string> = { en: 'en-IN', hinglish: 'en-IN', hi: 'hi-IN', kn: 'kn-IN' }

export interface SpeakOptions { rate: number; language: string; screenReaderMode: boolean }

/** Speak feedback aloud, or hand it to the user's screen reader (via the live region) in screen-reader mode
 *  so the two voices never talk over each other. Returns when speech ends. */
export function speak(text: string, o: SpeakOptions): Promise<void> {
  if (!text) return Promise.resolve()
  if (o.screenReaderMode || !('speechSynthesis' in window)) { announce(text); return Promise.resolve() }
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.rate = o.rate
  u.lang = LANG[o.language] ?? 'en-IN'
  return new Promise((resolve) => {
    u.onend = () => resolve()
    u.onerror = () => resolve()
    speechSynthesis.speak(u)
  })
}

export function stopSpeaking() {
  if ('speechSynthesis' in window) speechSynthesis.cancel()
}
