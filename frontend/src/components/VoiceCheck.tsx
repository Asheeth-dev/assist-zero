import { Mic } from 'lucide-react'
import { useState } from 'react'
import { useVoice } from '../voice/useVoice'
import { btnPrimary, btnSecondary, ErrorBanner, Notice, Section } from './ui'
import { VoiceStatus } from './VoiceStatus'

/** Pre-exam microphone check: hold to speak, hear nothing saved. Uses the same engine as the exam console. */
export function VoiceCheck({ sid }: { sid: string }) {
  const v = useVoice(sid)
  const [final, setFinal] = useState<string | null>(null)
  const ready = v.status.state === 'LIVE' || v.status.state === 'FALLBACK'

  async function release() {
    const t = await v.release()
    if (t !== null) setFinal(t || '(nothing was heard)')
  }
  const keyDown = (e: React.KeyboardEvent) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); setFinal(null); v.press() }
  }
  const keyUp = (e: React.KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); void release() }
  }

  return (
    <Section id="voice-check" title="Microphone check" description="Hold the button (or hold Space) and speak a sentence. Nothing said here is saved.">
      <VoiceStatus status={v.status} />
      {v.config && <Notice tone="warn"><p>{v.config.disclosure}</p>{v.config.language_note && <p className="mt-1">{v.config.language_note}</p>}</Notice>}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={`${btnPrimary} select-none ${v.holding ? 'ring-4 ring-[var(--focus)]' : ''}`}
          disabled={!ready}
          aria-pressed={v.holding}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setFinal(null); v.press() }}
          onPointerUp={() => void release()}
          onPointerCancel={() => void release()}
          onKeyDown={keyDown}
          onKeyUp={keyUp}
        >
          <Mic aria-hidden className="size-4" />{v.holding ? 'Listening… release to finish' : 'Hold to speak'}
        </button>
        {(v.status.state === 'ERROR' || v.status.state === 'OFFLINE') && (
          <button type="button" className={btnSecondary} onClick={v.retry}>Retry</button>
        )}
      </div>
      {v.error && <ErrorBanner message={v.error} />}
      <div aria-live="polite" className="min-h-12 rounded-md border border-line bg-bg p-3">
        {final !== null ? <p><span className="text-sm text-muted">Heard: </span>{final}</p>
          : v.holding ? <p className="text-muted">{v.partial || 'Listening…'}</p>
          : <p className="text-muted">Your words will appear here.</p>}
      </div>
    </Section>
  )
}
