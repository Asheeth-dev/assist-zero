import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ShortcutField } from './ShortcutField'

describe('ShortcutField', () => {
  it('records a new combo by keyboard and blocks the other mode’s combo', () => {
    const onChange = vi.fn()
    render(<ShortcutField id="d" label="DICTATE hold key" value="Ctrl+Shift+D" other="Ctrl+Shift+K" onChange={onChange} />)
    const btn = screen.getByRole('button', { name: /change dictate/i })
    fireEvent.click(btn)
    fireEvent.keyDown(btn, { key: 'K', code: 'KeyK', ctrlKey: true, shiftKey: true })
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByText(/need different shortcuts/i)).toBeInTheDocument()
    fireEvent.keyDown(btn, { key: 'E', code: 'KeyE', ctrlKey: true, altKey: true })
    expect(onChange).toHaveBeenCalledWith('Ctrl+Alt+E')
  })
})
