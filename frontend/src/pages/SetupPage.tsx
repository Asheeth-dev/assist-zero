import { ArrowRight, IdCard, Volume2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ShortcutField } from '../components/ShortcutField'
import { Badge, btnPrimary, btnSecondary, ErrorBanner, Field, inputCls, Loading, Notice, Section, Steps } from '../components/ui'
import { announce, applySettings, LANGUAGE_LABELS } from '../lib/a11y'
import { api } from '../lib/api'
import { speak } from '../lib/tts'
import { DEFAULT_SETTINGS, type AccessibilitySettings, type ExamSession, type ExamSummary, type Language, type SimulatedProfile, type TimeAlert } from '../lib/types'

const ALERTS: [TimeAlert, string][] = [['50%', '50% time left'], ['25%', '25% time left'], ['10m', '10 minutes left'], ['5m', '5 minutes left']]

export function SetupPage() {
  const nav = useNavigate()
  const [exams, setExams] = useState<ExamSummary[] | null>(null)
  const [profiles, setProfiles] = useState<SimulatedProfile[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<{ message: string; from: 'demo' | 'form' } | null>(null)
  const [submitting, setSubmitting] = useState<false | 'demo' | 'form'>(false)

  const [name, setName] = useState('')
  const [udid, setUdid] = useState('')
  const [examId, setExamId] = useState('')
  const [duration, setDuration] = useState(60)
  const [comp, setComp] = useState(20)
  const [voiceFailed, setVoiceFailed] = useState(false)
  const [language, setLanguage] = useState<Language>('en')
  const [s, setS] = useState<AccessibilitySettings>(DEFAULT_SETTINGS)
  const set = <K extends keyof AccessibilitySettings>(k: K, v: AccessibilitySettings[K]) => setS((p) => ({ ...p, [k]: v }))

  function load() {
    setLoadError(null)
    Promise.all([api<ExamSummary[]>('/exams'), api<{ profiles: SimulatedProfile[] }>('/profiles/simulated')])
      .then(([e, p]) => { setExams(e); setProfiles(p.profiles); setExamId(e[0]?.exam_id ?? ''); setDuration(e[0]?.duration_minutes ?? 60) })
      .catch((e: Error) => setLoadError(e.message))
  }
  useEffect(load, [])
  useEffect(() => applySettings(s), [s])

  const exam = exams?.find((e) => e.exam_id === examId)
  const total = duration + Math.round((duration * comp) / 60)

  function loadProfile(udidValue: string) {
    const p = profiles.find((x) => x.udid === udidValue)
    if (!p) return
    setName(p.candidate_name); setUdid(p.udid); setLanguage(p.preferred_language)
    setComp(p.approved_accommodations.compensatory_minutes_per_hour)
    announce(`Loaded simulated profile for ${p.candidate_name}`)
  }

  function previewVoice() {
    setVoiceFailed(false)
    void speak(`This is the read-back voice at ${s.tts_rate.toFixed(1)} times speed.`,
      { rate: s.tts_rate, language, screenReaderMode: false }).then((spoken) => setVoiceFailed(!spoken))
  }

  async function create(from: 'demo' | 'form', body: Record<string, unknown>) {
    if (submitting) return
    setSubmitting(from); setSubmitError(null)
    try {
      const created = await api<ExamSession>('/sessions', { body })
      announce('Session created. Opening dictionary review.')
      nav(`/setup/${created.id}/dictionary`)
    } catch (err) {
      setSubmitError({ message: (err as Error).message, from }); announce(`Error: ${(err as Error).message}`)
    } finally { setSubmitting(false) }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    void create('form', { candidate_name: name, udid: udid || null, udid_simulated: true, exam_id: examId, language,
      duration_minutes: duration, compensatory_minutes_per_hour: comp, settings: s })
  }

  // Same request as the form, pre-filled from the first simulated profile: one click from landing to the exam flow.
  function startDemo() {
    const p = profiles[0]
    if (!p) return
    void create('demo', { candidate_name: p.candidate_name, udid: p.udid, udid_simulated: true, exam_id: examId,
      language: p.preferred_language, duration_minutes: duration,
      compensatory_minutes_per_hour: p.approved_accommodations.compensatory_minutes_per_hour, settings: s })
  }

  if (loadError) return <ErrorBanner message={loadError} onRetry={load} />
  if (!exams) return <Loading label="Loading examinations…" />

  const demo = profiles[0]
  return (
    <div className="space-y-8">
    <section aria-labelledby="hero-title" className="space-y-5 rounded-lg border border-line bg-surface p-6">
      <div className="space-y-2">
        <h1 id="hero-title" className="text-3xl font-bold leading-tight">Sit a written exam by voice. Prove the AI never helped.</h1>
        <p className="max-w-3xl text-muted">Blind candidates depend on human scribes who mishear technical terms, can't write equations or code, and leave no record of who wrote what.</p>
      </div>
      <ol className="grid gap-3 sm:grid-cols-3" aria-label="How Assist Zero works">
        {([
          ['DICTATE', 'ok', 'Your words, verbatim', 'Speech becomes the answer. Spoken maths becomes typeset LaTeX, spoken code becomes Python. No AI involved.'],
          ['COMMAND', 'warn', 'Voice navigation', '“Go to question 3”, “replace X with Y”. AI may only press one of six fixed buttons. It cannot add a word.'],
          ['PROOF', 'ok', 'Signed audit trail', 'Every action is hash-chained and Ed25519-signed. The invigilator verifies the whole exam in one click.'],
        ] as const).map(([k, tone, title, text]) => (
          <li key={k} className="rounded-md border border-line bg-bg p-4">
            <Badge tone={tone}>{k}</Badge>
            <p className="mt-2 font-semibold">{title}</p>
            <p className="mt-1 text-sm text-muted">{text}</p>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <button type="button" className={`${btnPrimary} px-5 py-3 text-lg`} onClick={startDemo} disabled={!demo || !!submitting}>
          {submitting === 'demo' ? 'Creating demo session…' : 'Start demo exam'}<ArrowRight aria-hidden className="size-5" />
        </button>
        <p className="text-sm text-muted">{demo ? `As ${demo.candidate_name} (simulated profile), sample GATE CS paper. ` : ''}Or <a href="#setup-title" className="underline">set up a candidate</a> below.</p>
      </div>
      {submitError?.from === 'demo' && <ErrorBanner message={submitError.message} onRetry={startDemo} />}
    </section>

    <form onSubmit={submit} className="space-y-6" aria-labelledby="setup-title">
      <div className="space-y-2">
        <h2 id="setup-title" className="text-2xl font-bold">Pre-exam setup</h2>
        <Steps current={1} />
      </div>

      <Section id="cand" title="Candidate" description="Load a simulated UDID profile or type the details.">
        <Notice tone="warn">
          <strong>Simulated UDID / DigiLocker.</strong> These are fictional demo profiles. Assist Zero does not connect to the real UDID portal or DigiLocker.
        </Notice>
        <Field label="Simulated UDID profile" htmlFor="profile">
          <div className="flex gap-2">
            <IdCard aria-hidden className="mt-2 size-5 text-muted" />
            <select id="profile" className={inputCls} defaultValue="" onChange={(e) => loadProfile(e.target.value)}>
              <option value="" disabled>Choose a simulated profile…</option>
              {profiles.map((p) => <option key={p.udid} value={p.udid}>{p.candidate_name} — {p.udid} (SIMULATED)</option>)}
            </select>
          </div>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Candidate name" htmlFor="name">
            <input id="name" className={inputCls} required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </Field>
          <Field label="UDID number (optional)" htmlFor="udid" hint="Letters, digits and hyphens.">
            <input id="udid" className={inputCls} maxLength={40} pattern="[A-Za-z0-9\-]*" value={udid} onChange={(e) => setUdid(e.target.value)} aria-describedby="udid-hint" />
          </Field>
        </div>
      </Section>

      <Section id="exam" title="Examination">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Examination" htmlFor="exam-id">
            <select id="exam-id" className={inputCls} value={examId} onChange={(e) => setExamId(e.target.value)}>
              {exams.map((x) => <option key={x.exam_id} value={x.exam_id}>{x.exam_id}</option>)}
            </select>
          </Field>
          <Field label="Subject" htmlFor="subject">
            <input id="subject" className={inputCls} value={exam?.subject ?? ''} readOnly />
          </Field>
          <Field label="Exam duration (minutes)" htmlFor="duration">
            <input id="duration" type="number" className={inputCls} min={15} max={360} required value={duration} onChange={(e) => setDuration(Number(e.target.value))} />
          </Field>
          <Field label="Compensatory time (minutes per hour)" htmlFor="comp" hint="Default 20 min/hour. Set according to the candidate's approved accommodations.">
            <input id="comp" type="number" className={inputCls} min={0} max={60} required value={comp} onChange={(e) => setComp(Number(e.target.value))} aria-describedby="comp-hint" />
          </Field>
        </div>
        <p aria-live="polite" className="font-mono">Total time: <strong>{total} minutes</strong> ({duration} + {total - duration} compensatory)</p>
        <Field label="Preferred language" htmlFor="language" hint="Hinglish uses the en-IN recogniser. Hindi and Kannada recognition depends on the speech provider; availability is checked when the voice engine starts.">
          <select id="language" className={inputCls} value={language} onChange={(e) => setLanguage(e.target.value as Language)} aria-describedby="language-hint">
            {Object.entries(LANGUAGE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
      </Section>

      <Section id="a11y" title="Accessibility" description="Display changes apply immediately so you can check them now.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`Read-back speech rate: ${s.tts_rate.toFixed(1)}×`} htmlFor="tts">
            <div className="flex items-center gap-3">
              <input id="tts" type="range" min={1} max={2} step={0.1} value={s.tts_rate} className="flex-1 accent-[var(--accent)]"
                onChange={(e) => set('tts_rate', Number(e.target.value))} aria-valuetext={`${s.tts_rate.toFixed(1)} times`} />
              <button type="button" className={btnSecondary} onClick={previewVoice}><Volume2 aria-hidden className="size-4" />Preview</button>
            </div>
            {voiceFailed && <Notice tone="warn">This browser could not speak. Quit and reopen it, then try Preview again.</Notice>}
          </Field>
          <Field label="Font size" htmlFor="font">
            <select id="font" className={inputCls} value={s.font_size} onChange={(e) => set('font_size', e.target.value as AccessibilitySettings['font_size'])}>
              <option value="standard">Standard</option><option value="large">Large</option><option value="x-large">Extra large</option>
            </select>
          </Field>
          <Field label={`Zoom: ${s.zoom}%`} htmlFor="zoom">
            <input id="zoom" type="range" min={100} max={200} step={10} value={s.zoom} className="w-full accent-[var(--accent)]"
              onChange={(e) => set('zoom', Number(e.target.value))} aria-valuetext={`${s.zoom} percent`} />
          </Field>
          <Field label="Contrast theme" htmlFor="contrast">
            <select id="contrast" className={inputCls} value={s.contrast} onChange={(e) => set('contrast', e.target.value as AccessibilitySettings['contrast'])}>
              <option value="dark">Dark slate (AAA)</option><option value="high">High contrast black/white</option><option value="light">Light (AAA)</option>
            </select>
          </Field>
        </div>
        <label className="flex items-center gap-3">
          <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={s.screen_reader_mode} onChange={(e) => set('screen_reader_mode', e.target.checked)} />
          <span>Screen-reader mode <span className="text-muted">(NVDA / JAWS / VoiceOver: Assist Zero speaks less and leaves reading to your screen reader)</span></span>
        </label>
        <fieldset>
          <legend className="mb-2 font-medium">Remaining-time audio alerts</legend>
          <div className="flex flex-wrap gap-4">
            {ALERTS.map(([k, label]) => (
              <label key={k} className="flex items-center gap-2">
                <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={s.time_alerts.includes(k)}
                  onChange={(e) => set('time_alerts', e.target.checked ? [...s.time_alerts, k] : s.time_alerts.filter((a) => a !== k))} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <ShortcutField id="sc-dictate" label="DICTATE hold key" value={s.shortcuts.dictate} other={s.shortcuts.command}
            onChange={(v) => set('shortcuts', { ...s.shortcuts, dictate: v })} />
          <ShortcutField id="sc-command" label="COMMAND hold key" value={s.shortcuts.command} other={s.shortcuts.dictate}
            onChange={(v) => set('shortcuts', { ...s.shortcuts, command: v })} />
        </div>
        <p className="text-sm text-muted"><Badge tone="ok">DICTATE</Badge> writes your words verbatim. <Badge tone="warn">COMMAND</Badge> navigates and edits only.</p>
      </Section>

      {submitError?.from === 'form' && <ErrorBanner message={submitError.message} />}
      <button type="submit" className={btnPrimary} disabled={!!submitting}>
        {submitting === 'form' ? 'Creating session…' : 'Continue to dictionary review'}
      </button>
    </form>
    </div>
  )
}
