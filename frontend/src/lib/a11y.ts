import type { AccessibilitySettings } from './types'

export function applySettings(s: Pick<AccessibilitySettings, 'contrast' | 'font_size' | 'zoom'>) {
  const root = document.documentElement
  root.dataset.contrast = s.contrast
  root.dataset.font = s.font_size
  root.style.setProperty('zoom', s.zoom === 100 ? '' : `${s.zoom}%`)
}

/** Polite screen-reader announcement through the single app-wide live region. */
export function announce(message: string) {
  const el = document.getElementById('sr-announcer')
  if (!el) return
  el.textContent = ''
  window.setTimeout(() => { el.textContent = message }, 30)
}

export const LANGUAGE_LABELS = { en: 'English', hi: 'Hindi', kn: 'Kannada', hinglish: 'Hinglish' } as const
