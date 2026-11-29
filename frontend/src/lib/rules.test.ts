import { describe, expect, it } from 'vitest'
import { comboFromEvent, termError } from './rules'

const ev = (code: string, mods: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) =>
  ({ ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, code, ...mods })

describe('termError', () => {
  it('accepts single domain terms in English, Hindi and Kannada', () => {
    for (const t of ['big O', 'context-free grammar', 'IPv4', 'प्रायिकता', 'ಸಂಭವನೀಯತೆ']) expect(termError(t)).toBeNull()
  })
  it('rejects formulas, sentences and markup', () => {
    for (const t of ['T(n) = 2T(n/2)', 'A heap is a tree', '<script>', '', 'x'.repeat(41)]) expect(termError(t)).not.toBeNull()
  })
})

describe('comboFromEvent', () => {
  it('formats valid combos and rejects unmodified keys', () => {
    expect(comboFromEvent(ev('KeyD', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+D')
    expect(comboFromEvent(ev('Digit5', { altKey: true }))).toBe('Alt+5')
    expect(comboFromEvent(ev('KeyD', { shiftKey: true }))).toBeNull()
    expect(comboFromEvent(ev('Space', { ctrlKey: true }))).toBeNull()
  })
})
