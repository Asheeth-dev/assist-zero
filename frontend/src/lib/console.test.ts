import { describe, expect, it } from 'vitest'
import { tokenizeLine } from './python'
import { matchesCombo, releasesCombo } from './shortcuts'

const kd = (code: string, m: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) =>
  ({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...m })

describe('shortcuts', () => {
  it('matches exact modifiers on the physical key', () => {
    expect(matchesCombo(kd('KeyD', { ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+D')).toBe(true)
    expect(matchesCombo(kd('KeyD', { ctrlKey: true }), 'Ctrl+Shift+D')).toBe(false)
    expect(matchesCombo(kd('KeyD', { ctrlKey: true, shiftKey: true, altKey: true }), 'Ctrl+Shift+D')).toBe(false)
    expect(matchesCombo(kd('Digit5', { altKey: true }), 'Alt+5')).toBe(true)
  })
  it('releases on the letter or any modifier of the combo', () => {
    expect(releasesCombo({ key: 'd', code: 'KeyD' }, 'Ctrl+Shift+D')).toBe(true)
    expect(releasesCombo({ key: 'Shift', code: 'ShiftLeft' }, 'Ctrl+Shift+D')).toBe(true)
    expect(releasesCombo({ key: 'Alt', code: 'AltLeft' }, 'Ctrl+Shift+D')).toBe(false)
  })
})

describe('python highlighter', () => {
  it('tokenises without changing the text', () => {
    const line = '    return arr[mid] == "x"  # found'
    const toks = tokenizeLine(line)
    expect(toks.map((t) => t.text).join('')).toBe(line)
    expect(toks.find((t) => t.text === 'return')?.type).toBe('kw')
    expect(toks.find((t) => t.text === '"x"')?.type).toBe('str')
    expect(toks.at(-1)?.type).toBe('comment')
  })
})
