import katex from 'katex'
import 'katex/dist/katex.min.css'
import { useEffect, useRef } from 'react'
import { tokenizeLine, type TokType } from '../../lib/python'
import type { ChartData, MathLine } from '../../lib/types'

const editorCls = 'w-full rounded-md border border-line bg-bg p-3 text-fg leading-relaxed'

interface EditorProps { id: string; label: string; value: string; onChange: (v: string) => void; disabled: boolean; readOnly?: boolean; mono?: boolean; rows?: number; describedBy?: string }

/** Keyboard editing always works; every change autosaves (debounced) and is logged as KEYBOARD_EDIT. */
export function Editor({ id, label, value, onChange, disabled, readOnly, mono, rows = 10, describedBy }: EditorProps) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-medium">{label}</label>
      <textarea id={id} className={`${editorCls} ${mono ? 'font-mono text-sm' : ''}`} rows={rows} value={value} spellCheck={!mono}
        disabled={disabled} readOnly={readOnly} aria-describedby={describedBy} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

/** KaTeX renders into the element via its DOM API (no dangerouslySetInnerHTML); htmlAndMathml keeps MathML for screen readers. */
export function MathRender({ latex }: { latex: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (ref.current) katex.render(latex, ref.current, { throwOnError: false, output: 'htmlAndMathml', trust: false, strict: 'ignore', maxExpand: 100 })
  }, [latex])
  return <span ref={ref} className="text-xl" />
}

export function MathPreview({ lines }: { lines: MathLine[] }) {
  if (!lines.length) return <p className="text-muted">No expressions yet. Hold DICTATE and speak, e.g. “T of n equals 2 T of n over 2 plus n”.</p>
  return (
    <ol className="space-y-3" aria-label="Rendered mathematics">
      {lines.map((m, i) => (
        <li key={i} className="rounded-md border border-line bg-bg p-3">
          <span className="mr-3 font-mono text-sm text-muted">{i + 1}.</span>
          {m.latex ? <MathRender latex={m.latex} /> : (
            <span className="text-warn">⚠ {m.error} <span className="text-fg">“{m.source}”</span></span>
          )}
          {m.spoken && <p className="mt-1 text-sm text-muted">Read back: {m.spoken}</p>}
        </li>
      ))}
    </ol>
  )
}

const TOK: Record<TokType, string> = { kw: 'text-accent font-semibold', builtin: 'text-ok', str: 'text-warn', num: 'text-warn',
  comment: 'text-muted italic', op: 'text-fg', text: 'text-fg' }

/** Display-only Python highlighting with line numbers. Code is never executed, completed or corrected. */
export function CodeView({ code }: { code: string }) {
  const lines = code ? code.split('\n') : []
  if (!lines.length) return <p className="text-muted">No code yet. Hold DICTATE and say e.g. “def f open paren x close paren colon new line indent return x”.</p>
  return (
    <pre className="overflow-x-auto rounded-md border border-line bg-bg p-3 font-mono text-sm" aria-label="Highlighted code view">
      <code>
        {lines.map((ln, i) => (
          <div key={i} className="whitespace-pre">
            <span className="mr-4 inline-block w-6 select-none text-right text-muted" aria-hidden>{i + 1}</span>
            {tokenizeLine(ln).map((t, j) => <span key={j} className={TOK[t.type]}>{t.text}</span>)}
          </div>
        ))}
      </code>
    </pre>
  )
}

/** Setter-authored chart: SVG for sighted users, the verbatim audio description, and a keyboard-navigable table. */
export function DataChart({ chart, description, qid }: { chart: ChartData; description: string; qid: string }) {
  const W = 560, H = 300, L = 48, B = 56, T = 16
  const plotH = H - B - T, slot = (W - L - 8) / chart.series.length, barW = slot * 0.6
  const ticks = Array.from({ length: Math.floor(chart.y_max / 5) + 1 }, (_, i) => i * 5)
  const y = (v: number) => T + plotH - (v / chart.y_max) * plotH
  return (
    <figure className="space-y-3">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-2xl" role="img" aria-labelledby={`${qid}-ct ${qid}-cd`}>
        <title id={`${qid}-ct`}>{chart.title}</title>
        <desc id={`${qid}-cd`}>{description}</desc>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - 8} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={t ? 0.5 : 1.5} />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="12" fill="var(--muted)">{t}</text>
          </g>
        ))}
        {chart.series.map((s, i) => {
          const x = L + i * slot + (slot - barW) / 2
          return (
            <g key={s.label}>
              <rect x={x} y={y(s.value)} width={barW} height={T + plotH - y(s.value)} fill="var(--accent)" rx="3" />
              <text x={x + barW / 2} y={y(s.value) - 6} textAnchor="middle" fontSize="12" fill="var(--fg)">{s.value}</text>
              <text x={x + barW / 2} y={H - B + 18} textAnchor="middle" fontSize="11" fill="var(--fg)">{s.label.replace(/ \(.*\)/, '')}</text>
            </g>
          )
        })}
        <text x={W / 2} y={H - 8} textAnchor="middle" fontSize="12" fill="var(--muted)">{chart.x_label}</text>
      </svg>
      <figcaption className="text-sm text-muted">{chart.title}</figcaption>
      <table className="w-full max-w-2xl border-collapse text-left" tabIndex={0} aria-label={`Data table: ${chart.title}`}>
        <caption className="sr-only">{chart.title}</caption>
        <thead><tr><th scope="col" className="border-b border-line p-2">{chart.x_label}</th><th scope="col" className="border-b border-line p-2">{chart.y_label}</th></tr></thead>
        <tbody>
          {chart.series.map((s) => (
            <tr key={s.label}><th scope="row" className="border-b border-line p-2 font-medium">{s.label}</th><td className="border-b border-line p-2 font-mono">{s.value}</td></tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}
