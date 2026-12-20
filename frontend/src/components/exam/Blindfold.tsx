import { EyeOff } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'

/** Opaque privacy screen. Everything underneath stays live: voice, shortcuts, typing, TTS, autosave, alerts.
 *  The waveform reads the microphone only while a voice key is held, and nothing is recorded. */
export function Blindfold({ mode, questionNumber, onExit, children }: { mode: 'IDLE' | 'DICTATE' | 'COMMAND'; questionNumber: number; onExit: () => void; children?: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const c = canvas.current
    const g = c?.getContext('2d')
    if (!c || !g) return
    const flat = () => { g.clearRect(0, 0, c.width, c.height); g.strokeStyle = '#64748b'; g.beginPath(); g.moveTo(0, c.height / 2); g.lineTo(c.width, c.height / 2); g.stroke() }
    flat()
    if (mode === 'IDLE') return
    let raf = 0, stream: MediaStream | null = null, ctx: AudioContext | null = null, alive = true
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    navigator.mediaDevices?.getUserMedia({ audio: true }).then((s) => {
      if (!alive) { s.getTracks().forEach((t) => t.stop()); return }
      stream = s; ctx = new AudioContext()
      const an = ctx.createAnalyser(); an.fftSize = 1024
      ctx.createMediaStreamSource(s).connect(an)
      const buf = new Float32Array(an.fftSize)
      const draw = () => {
        an.getFloatTimeDomainData(buf)
        g.clearRect(0, 0, c.width, c.height)
        g.strokeStyle = mode === 'DICTATE' ? '#34d399' : '#fbbf24'; g.lineWidth = 3; g.beginPath()
        for (let i = 0; i < buf.length; i += 4) {
          const x = (i / buf.length) * c.width, yy = c.height / 2 + buf[i] * c.height * (reduced ? 0.4 : 1.2)
          if (i) g.lineTo(x, yy); else g.moveTo(x, yy)
        }
        g.stroke()
        raf = requestAnimationFrame(draw)
      }
      draw()
    }).catch(flat)  // no waveform without mic access; voice itself reports its own state
    return () => { alive = false; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); void ctx?.close(); flat() }
  }, [mode])

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 overflow-y-auto bg-black p-6 text-[#f1f5f9]" role="region" aria-label="Blindfold mode">
      <EyeOff aria-hidden className="size-10" />
      <p className="text-2xl font-semibold">Blindfold mode</p>
      <p className="font-mono text-lg" aria-hidden>{mode === 'IDLE' ? `Question ${questionNumber} · listening for keys` : `${mode} · speaking`}</p>
      <canvas ref={canvas} width={640} height={120} className="w-full max-w-2xl" aria-hidden />
      <p className="max-w-xl text-center text-[#cbd5e1]">The screen is hidden. Voice, keyboard shortcuts, typing, read-back and time alerts all continue.</p>
      <button type="button" onClick={onExit} className="rounded-md border border-[#f1f5f9] px-4 py-2 font-semibold focus-visible:outline-[#fde047]">
        Exit blindfold mode (Alt+Shift+B)
      </button>
      {/* Touch controls stay usable under the screen, since a phone has no keyboard shortcuts. */}
      {children && <div className="w-full min-w-0 lg:hidden">{children}</div>}
    </div>
  )
}
