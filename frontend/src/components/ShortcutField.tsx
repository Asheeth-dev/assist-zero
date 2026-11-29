import { useState } from 'react'
import { announce } from '../lib/a11y'
import { comboFromEvent, isReserved } from '../lib/rules'
import { btnSecondary } from './ui'

interface Props { id: string; label: string; value: string; other: string; onChange: (combo: string) => void }

/** Press "Change", then the new key combination. Escape cancels. */
export function ShortcutField({ id, label, value, other, onChange }: Props) {
  const [recording, setRecording] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function onKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (!recording) return
    if (e.key === 'Escape') { setRecording(false); announce('Shortcut change cancelled'); return }
    if (['Control', 'Shift', 'Alt', 'Meta', 'Tab'].includes(e.key)) return
    e.preventDefault()
    const combo = comboFromEvent(e.nativeEvent)
    const err = !combo ? 'Use Ctrl and/or Alt (optionally Shift) plus a letter or digit.'
      : isReserved(combo) ? `${combo} is reserved by the browser or screen reader.`
      : combo === other ? 'DICTATE and COMMAND need different shortcuts.' : null
    setError(err)
    if (err) { announce(err); return }
    onChange(combo!)
    setRecording(false)
    announce(`${label} set to ${combo}`)
  }

  return (
    <div>
      <span id={`${id}-label`} className="mb-1 block font-medium">{label}</span>
      <div className="flex items-center gap-3">
        <kbd id={`${id}-value`} className="rounded border border-line bg-bg px-3 py-2 font-mono">{value}</kbd>
        <button
          id={id}
          type="button"
          className={btnSecondary}
          aria-describedby={`${id}-value${error ? ` ${id}-err` : ''}`}
          onClick={() => { setRecording(!recording); setError(null); if (!recording) announce('Press the new key combination, or Escape to cancel') }}
          onKeyDown={onKeyDown}
          onBlur={() => setRecording(false)}
        >
          {recording ? 'Press new keys… (Esc to cancel)' : `Change ${label.toLowerCase()}`}
        </button>
      </div>
      {error && <p id={`${id}-err`} className="mt-1 text-sm text-bad">{error}</p>}
    </div>
  )
}
