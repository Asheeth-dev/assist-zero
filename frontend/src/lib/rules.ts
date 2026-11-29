// Mirrors backend app/dictionary.py and app/schemas.py so errors show before submit; the server stays authoritative.
const TERM = /^[\p{L}\p{N}\p{M}_][\p{L}\p{N}\p{M}_\-' ]*$/u

export const normaliseTerm = (t: string) => t.split(/\s+/).filter(Boolean).join(' ')

export function termError(raw: string): string | null {
  const t = normaliseTerm(raw)
  if (!t) return 'Enter a term.'
  if (t.length > 40) return 'Terms must be 40 characters or fewer.'
  if (t.split(' ').length > 3) return 'Single terms only (max 3 words). Sentences and definitions are not allowed.'
  if (!TERM.test(t)) return 'No punctuation or symbols. Formulas and sentences are not allowed.'
  return null
}

const RESERVED = new Set(['Ctrl+Shift+N', 'Ctrl+Shift+T', 'Ctrl+Shift+W', 'Ctrl+Shift+Q', 'Ctrl+Shift+I',
  'Ctrl+Shift+J', 'Ctrl+Shift+C', 'Ctrl+Shift+R', 'Ctrl+Shift+P', 'Ctrl+Shift+B', 'Ctrl+Alt+N', 'Ctrl+Alt+T'])

/** Returns "Ctrl+Shift+D"-style combo for a keydown, or null if it is not a valid binding. */
export function comboFromEvent(e: Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'code'>): string | null {
  const m = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(e.code)
  if (!m || e.metaKey || !(e.ctrlKey || e.altKey)) return null
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', m[1] ?? m[2]].filter(Boolean).join('+')
}

export const isReserved = (combo: string) => RESERVED.has(combo)
