/** True when a keydown matches a stored combo like "Ctrl+Shift+D" (exact modifiers, physical key). */
export function matchesCombo(e: Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'code'>, combo: string): boolean {
  const parts = combo.split('+')
  const key = parts.at(-1)!
  const code = /^\d$/.test(key) ? `Digit${key}` : `Key${key}`
  return e.code === code && !e.metaKey && e.ctrlKey === parts.includes('Ctrl') && e.altKey === parts.includes('Alt')
    && e.shiftKey === parts.includes('Shift')
}

/** True when a keyup releases any key that belongs to the combo (letter or a modifier). */
export function releasesCombo(e: Pick<KeyboardEvent, 'key' | 'code'>, combo: string): boolean {
  const parts = combo.split('+')
  const key = parts.at(-1)!
  const code = /^\d$/.test(key) ? `Digit${key}` : `Key${key}`
  return e.code === code || (e.key === 'Control' && parts.includes('Ctrl')) || (e.key === 'Alt' && parts.includes('Alt'))
    || (e.key === 'Shift' && parts.includes('Shift'))
}
