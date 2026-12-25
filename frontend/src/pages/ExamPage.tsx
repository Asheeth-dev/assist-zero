import { BookmarkCheck, Bookmark, ChevronLeft, ChevronRight, EyeOff, FileCheck2, Mic, MessageSquareText, ShieldCheck, Volume2 } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link, useParams } from 'react-router-dom'
import { CodeView, DataChart, Editor, MathPreview } from '../components/exam/Workspaces'
import { Blindfold } from '../components/exam/Blindfold'
import { Badge, btnPrimary, btnSecondary, ErrorBanner, Hash, Loading, Notice, Section, SessionLoadError, Steps } from '../components/ui'
import { DownloadPdf } from '../components/DownloadPdf'
import { VoiceStatus } from '../components/VoiceStatus'
import { announce, applySettings } from '../lib/a11y'
import { api, ApiError } from '../lib/api'
import { matchesCombo, releasesCombo } from '../lib/shortcuts'
import { speak, stopSpeaking } from '../lib/tts'
import type { ActionResult, AnswerView, ExamPaper, ExamState, Question, SubmitResult } from '../lib/types'
import { useVoice } from '../voice/useVoice'

type Mode = 'IDLE' | 'DICTATE' | 'COMMAND'
type SaveState = 'saved' | 'pending' | 'saving' | 'error'
const TYPE = { essay: 'Essay', math: 'Mathematics', code: 'Programming (Python)', data: 'Data interpretation' } as const
const SAVE_DELAY_MS = 800
const SAVE_MAX_WAIT_MS = 5000 // typing with no 800 ms pause still reaches the server this often
const LAST_WORDS_MS = 6000 // the server takes answers for 5 seconds after the end, and this page's clock can be a second early
const GIVE_UP_MS = 25_000 // the answer box can be locked meanwhile; the server's slowest reply (Claude, one retry) takes about 17 s

const store = {
  get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* private mode: server copy still saved */ } },
  del: (k: string) => { try { localStorage.removeItem(k) } catch { /* ignore */ } },
}

function fmt(s: number) {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(sec).padStart(2, '0')}`
}

export function ExamPage() {
  const { sid = '' } = useParams()
  const [paper, setPaper] = useState<ExamPaper | null>(null)
  const [answers, setAnswers] = useState<Record<string, AnswerView>>({})
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [saves, setSaves] = useState<Record<string, SaveState>>({})
  const [status, setStatus] = useState<ExamState['status'] | null>(null)
  const [deadline, setDeadline] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const [current, setCurrent] = useState<string>(() => store.get(`az:${sid}:q`) ?? 'Q1')
  const [mode, setMode] = useState<Mode>('IDLE')
  const [busy, setBusy] = useState<string | false>(false)  // what is happening, shown to the candidate
  const [rewriting, setRewriting] = useState(false)  // a voice action may be changing the answer: no typing meanwhile
  const [receipt, setReceipt] = useState<ActionResult | null>(null)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [blindfold, setBlindfold] = useState(false)
  const [confirmSubmit, setConfirmSubmit] = useState(false)
  const [submitted, setSubmitted] = useState<SubmitResult | null>(null)
  const voice = useVoice(sid)

  const timers = useRef<Record<string, number>>({})
  const unsavedSince = useRef<Record<string, number>>({})
  const loadGen = useRef(0)
  const live = useRef({ mode, current, busy, paper, status })
  useLayoutEffect(() => { live.current = { mode, current, busy, paper, status } })
  const lastSave = useRef<Record<string, Promise<unknown>>>({})
  const saveRef = useRef<(qid: string) => Promise<unknown>>(async () => null)

  const say = useCallback((text: string) => {
    setFeedback(text)
    const p = live.current.paper
    if (p) void speak(text, { rate: p.settings.tts_rate, language: p.language, screenReaderMode: p.settings.screen_reader_mode })
  }, [])

  const applyAnswer = useCallback((a: AnswerView) => {
    setAnswers((x) => ({ ...x, [a.question_id]: a }))
    // Typing that is not saved yet stays on the screen; its own save follows.
    if (store.get(`az:${sid}:draft:${a.question_id}`) === null) setDrafts((x) => ({ ...x, [a.question_id]: a.content }))
  }, [sid])

  // ------------------------------------------------------------ load + crash recovery
  const load = useCallback(async () => {
    const gen = ++loadGen.current
    setLoadError(null)
    try {
      const [p, st] = await Promise.all([api<ExamPaper>(`/sessions/${sid}/exam`), api<ExamState>(`/sessions/${sid}/state`)])
      // Only the newest load may apply: an older one holds stale server text and would overwrite recovered typing.
      if (gen !== loadGen.current) return
      applySettings(p.settings)
      setPaper(p); setStatus(st.status)
      setDeadline(Date.now() + st.remaining_seconds * 1000)
      // Unsaved typing from before a crash/refresh wins over the server copy and goes through normal autosave,
      // which deletes the local draft only after the server confirms that exact text (safe if loads overlap).
      const recovered = st.status === 'in_progress'
        ? st.answers.flatMap((a) => { const d = store.get(`az:${sid}:draft:${a.question_id}`); return d !== null && d !== a.content ? [[a.question_id, d] as const] : [] })
        : []
      setAnswers(Object.fromEntries(st.answers.map((a) => [a.question_id, a])))
      setDrafts({ ...Object.fromEntries(st.answers.map((a) => [a.question_id, a.content])), ...Object.fromEntries(recovered) })
      if (!p.questions.some((q) => q.id === live.current.current)) setCurrent('Q1')
      if (st.status === 'submitted') setSubmitted({ status: 'submitted', final_root_hash: st.final_root_hash ?? '', final_signature: '', public_key: '' })
      for (const [qid] of recovered) {
        setSaves((x) => ({ ...x, [qid]: 'pending' }))
        void saveRef.current(qid)
        announce(`Recovered unsaved typing for question ${qid.slice(1)}.`)
      }
    } catch (e) { if (gen === loadGen.current) setLoadError((e as Error).message) }
  }, [sid])
  useEffect(() => { void load() }, [load])
  useEffect(() => { store.set(`az:${sid}:q`, current) }, [sid, current])

  // ------------------------------------------------------------ autosave of keyboard edits
  /** Saves a question's unsaved typing, after any save of it already on its way. Resolves to the error if it failed. */
  const save = useCallback((qid: string) => {
    window.clearTimeout(timers.current[qid]); delete timers.current[qid]; delete unsavedSince.current[qid]
    return (lastSave.current[qid] = Promise.resolve(lastSave.current[qid]).then(async () => {
      const value = store.get(`az:${sid}:draft:${qid}`)
      if (value === null) return null
      setSaves((x) => ({ ...x, [qid]: 'saving' }))
      try {
        const r = await api<ActionResult>(`/sessions/${sid}/answers/${qid}`, { method: 'PUT', body: { content: value }, timeoutMs: GIVE_UP_MS })
        setAnswers((x) => ({ ...x, [qid]: r.answer }))
        if (store.get(`az:${sid}:draft:${qid}`) === value) store.del(`az:${sid}:draft:${qid}`)
        setSaves((x) => ({ ...x, [qid]: 'saved' }))
        return null
      } catch (e) {
        setSaves((x) => ({ ...x, [qid]: 'error' }))
        if (!(e instanceof ApiError && e.status === 409)) timers.current[qid] = window.setTimeout(() => void saveRef.current(qid), 3000)
        return e
      }
    }))
  }, [sid])

  useEffect(() => { saveRef.current = save }, [save])

  const onType = useCallback((qid: string, v: string) => {
    setDrafts((x) => ({ ...x, [qid]: v }))
    store.set(`az:${sid}:draft:${qid}`, v)
    setSaves((x) => ({ ...x, [qid]: 'pending' }))
    window.clearTimeout(timers.current[qid])
    const since = (unsavedSince.current[qid] ??= Date.now())
    timers.current[qid] = window.setTimeout(() => void save(qid), Math.min(SAVE_DELAY_MS, since + SAVE_MAX_WAIT_MS - Date.now()))
  }, [sid, save])

  /** Brings everything typed so far to the server before the action that follows. Resolves to the errors by question. */
  const flushSaves = useCallback(async () => Object.fromEntries(
    await Promise.all((live.current.paper?.questions ?? []).map(async (x) => [x.id, await save(x.id)] as const))), [save])

  // ------------------------------------------------------------ actions (voice + buttons)
  const handle = useCallback((r: ActionResult) => {
    applyAnswer(r.answer)
    if (r.navigate_to) setCurrent(r.navigate_to)
    setReceipt(r)
    say(r.speech)
    setError(null)
  }, [applyAnswer, say])

  const fail = useCallback((e: unknown) => {
    const msg = (e as Error).message
    setError(msg); say(msg)
    if (e instanceof ApiError && e.status === 409) void load()
  }, [say, load])

  const send = useCallback(async (m: Exclude<Mode, 'IDLE'>, transcript: string) => {
    const qid = live.current.current
    // Voice changes the saved answer, so typing is saved first. The box locks before that (flushSync: at once), because
    // anything typed later would still be based on the old answer, and saving it would undo the spoken words.
    flushSync(() => { setRewriting(true); setBusy(m === 'DICTATE' ? 'Writing your words into the answer' : 'Checking and routing your command') })
    try {
      const unsaved = (await flushSaves())[qid]
      if (unsaved) throw unsaved
      handle(await api<ActionResult>(`/sessions/${sid}/${m === 'DICTATE' ? 'dictate' : 'command'}`, { body: { question_id: qid, transcript }, timeoutMs: GIVE_UP_MS }))
    } catch (e) { fail(e) } finally { setRewriting(false); setBusy(false) }
  }, [sid, flushSaves, handle, fail])

  const button = useCallback(async (tool: string, args: Record<string, unknown>) => {
    setBusy('Working')
    await flushSaves()
    try { handle(await api<ActionResult>(`/sessions/${sid}/action`, { body: { question_id: live.current.current, tool, args } })) }
    catch (e) { fail(e) } finally { setBusy(false) }
  }, [sid, flushSaves, handle, fail])

  const begin = useCallback((m: Exclude<Mode, 'IDLE'>) => {
    const l = live.current
    if (l.mode !== 'IDLE' || l.busy || l.status !== 'in_progress') return
    stopSpeaking()
    setMode(m)
    announce(m === 'DICTATE' ? 'Dictation mode. Speak your answer.' : 'Command mode. Speak a command.')
    voice.press()
  }, [voice])

  const { release } = voice
  const lastWords = useRef<Promise<void>>(Promise.resolve())
  /** Ends the recording, if there is one. Resolves once the words spoken last are in the answer, or could not be added. */
  const finish = useCallback(() => {
    const m = live.current.mode
    if (m !== 'IDLE') {
      setMode('IDLE')
      lastWords.current = release().then(async (text) => {
        if (text === null) return          // the voice engine already reported why
        if (!text.trim()) { say('Nothing was heard. Nothing was changed.'); return }
        await send(m, text)
      })
    }
    return lastWords.current
  }, [release, send, say])

  // ------------------------------------------------------------ global hold-to-talk + blindfold shortcut
  useEffect(() => {
    const sc = paper?.settings.shortcuts
    if (!sc) return
    const down = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && !e.ctrlKey && e.code === 'KeyB') { e.preventDefault(); setBlindfold((b) => !b); return }
      // Ctrl+Shift+Q reads the question; Ctrl+Shift+Arrow moves between questions (Right/Down = next, Left/Up = previous).
      if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey) {
        const action = e.code === 'KeyQ' ? 'read_question'
          : e.code === 'ArrowRight' || e.code === 'ArrowDown' ? 'next'
          : e.code === 'ArrowLeft' || e.code === 'ArrowUp' ? 'previous' : null
        if (action) {
          e.preventDefault()
          const l = live.current
          if (!e.repeat && l.mode === 'IDLE' && !l.busy && l.status === 'in_progress') void button('navigate_exam', { action, question_number: null })
          return
        }
      }
      const m: Mode | null = matchesCombo(e, sc.dictate) ? 'DICTATE' : matchesCombo(e, sc.command) ? 'COMMAND' : null
      if (!m) return
      e.preventDefault()
      if (!e.repeat) begin(m)
    }
    const up = (e: KeyboardEvent) => {
      const m = live.current.mode
      if (m !== 'IDLE' && releasesCombo(e, m === 'DICTATE' ? sc.dictate : sc.command)) { e.preventDefault(); void finish() }
    }
    const blur = () => { if (live.current.mode !== 'IDLE') void finish() }
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', blur)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur) }
  }, [paper, begin, finish, button])

  useEffect(() => { announce(blindfold ? 'Blindfold mode on. Screen hidden; everything else continues. Press Alt Shift B to exit.' : 'Blindfold mode off.') }, [blindfold])

  // ------------------------------------------------------------ server-authoritative timer + alerts
  const remaining = Math.max(0, Math.round((deadline - now) / 1000))
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    const sync = window.setInterval(() => {
      api<ExamState>(`/sessions/${sid}/state`).then((st) => { setDeadline(Date.now() + st.remaining_seconds * 1000); setStatus(st.status) }, () => {})
    }, 30000)
    return () => { window.clearInterval(t); window.clearInterval(sync) }
  }, [sid])

  const thresholds = useMemo(() => {
    if (!paper) return []
    const total = paper.total_minutes * 60
    const at = { '50%': total / 2, '25%': total / 4, '10m': 600, '5m': 300 } as const
    const say = { '50%': 'Half of your time remains', '25%': 'A quarter of your time remains', '10m': 'Ten minutes remain', '5m': 'Five minutes remain' } as const
    return paper.settings.time_alerts.filter((a) => at[a] < total).map((a) => ({ key: a, at: at[a], text: say[a] }))
  }, [paper])

  useEffect(() => {
    if (status !== 'in_progress' || !deadline) return
    const firedKey = `az:${sid}:alerts`
    const fired = new Set((store.get(firedKey) ?? '').split(',').filter(Boolean))
    const initial = !fired.has('init')
    for (const t of thresholds) {
      if (remaining <= t.at && !fired.has(t.key)) {
        fired.add(t.key)
        if (!initial) say(`Time alert: ${t.text}. ${Math.floor(remaining / 60)} minutes ${remaining % 60} seconds left.`)
      }
    }
    fired.add('init')
    store.set(firedKey, [...fired].join(','))
  }, [remaining, thresholds, status, deadline, sid, say])

  const submit = useCallback(async (timeOver = false) => {
    setConfirmSubmit(false)
    // The words spoken last count too, even if the key is still held. A speech engine that never answers must not hold this up.
    await Promise.race([finish(), new Promise((r) => window.setTimeout(r, LAST_WORDS_MS))])
    setBusy('Locking your answers and signing the audit record')
    try {
      const unsaved = Object.values(await flushSaves()).find(Boolean)
      if (unsaved && !timeOver) throw unsaved  // at time-over the server takes no more typing, so submit what it has
      const r = await api<SubmitResult>(`/sessions/${sid}/submit`, { method: 'POST' })
      setSubmitted(r); setStatus('submitted')
      say('Exam submitted. Your answers are locked and the audit record is signed.')
    } catch (e) { fail(e) } finally { setBusy(false) }
  }, [sid, finish, flushSaves, say, fail])

  useEffect(() => {
    if (status === 'in_progress' && deadline && remaining === 0) { say('Time is over. Submitting your answers.'); void submit(true) }
  }, [remaining, status, deadline, submit, say])

  // ------------------------------------------------------------ render
  if (loadError) return <SessionLoadError message={loadError} onRetry={load} />
  if (!paper || !status) return <Loading label="Loading your exam…" />
  if (status === 'frozen') return <StartPanel sid={sid} onStarted={load} />
  if (submitted) return <Submitted sid={sid} result={submitted} answered={paper.questions.filter((x) => answers[x.id]?.attempted).length} total={paper.questions.length} />

  const q = paper.questions.find((x) => x.id === current) ?? paper.questions[0]
  const a = answers[q.id]
  const locked = status !== 'in_progress' || !!busy
  const sc = paper.settings.shortcuts

  return (
    <div className="space-y-4 pb-40 lg:pb-0">
      <div className="z-10 flex sm:sticky sm:top-0 flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-line bg-surface p-3 shadow-lg shadow-black/30">
        <div className="min-w-0 flex-1 basis-48">
          <h1 className="truncate text-lg font-bold">{paper.title}</h1>
          <p className="text-sm text-muted">{paper.candidate_name}</p>
        </div>
        <div role="timer" aria-label={`Time remaining ${Math.floor(remaining / 60)} minutes`} className={`font-mono text-2xl font-bold ${remaining <= 300 ? 'text-bad' : remaining <= 600 ? 'text-warn' : ''}`}>
          {fmt(remaining)}
        </div>
        <ModeBadge mode={mode} busy={!!busy} />
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className={btnSecondary} onClick={() => setBlindfold(true)} aria-keyshortcuts="Alt+Shift+B">
            <EyeOff aria-hidden className="size-4" />Blindfold
          </button>
          <button type="button" className={btnPrimary} onClick={() => setConfirmSubmit(true)} disabled={!!busy}>
            <FileCheck2 aria-hidden className="size-4" />Submit exam
          </button>
        </div>
      </div>

      {confirmSubmit && (
        <div role="alertdialog" aria-labelledby="confirm-title" className="rounded-lg border border-warn bg-raised p-4">
          <p id="confirm-title" className="font-semibold">Submit the exam now? Answers cannot be changed afterwards.</p>
          <p className="text-sm text-muted">Unattempted: {paper.questions.filter((x) => !answers[x.id]?.attempted).map((x) => x.number).join(', ') || 'none'}.</p>
          <div className="mt-3 flex gap-2">
            <button type="button" className={btnPrimary} onClick={() => void submit()} autoFocus>Yes, submit</button>
            <button type="button" className={btnSecondary} onClick={() => setConfirmSubmit(false)}>Keep working</button>
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[14rem_1fr]">
        <nav aria-label="Questions" className="rounded-lg border border-line bg-surface p-3">
          <ol className="grid grid-cols-2 gap-2 lg:grid-cols-1">
            {paper.questions.map((x) => {
              const ax = answers[x.id]
              return (
                <li key={x.id}>
                  <button type="button" aria-current={x.id === q.id ? 'step' : undefined} disabled={!!busy}
                    onClick={() => void button('navigate_exam', { action: 'goto', question_number: x.number })}
                    className={`w-full rounded-md border px-3 py-2 text-left ${x.id === q.id ? 'border-accent bg-raised' : 'border-line'}`}>
                    <span className="font-semibold">Question {x.number}</span>
                    <span className="block text-sm text-muted">{TYPE[x.type]} · {ax?.attempted ? 'answered' : 'not attempted'}{ax?.marked_for_review ? ' · review' : ''}</span>
                  </button>
                </li>
              )
            })}
          </ol>
        </nav>

        <div className="min-w-0 space-y-4">
          <Section id="question" title={`Question ${q.number} · ${TYPE[q.type]} · ${q.marks} marks`}>
            <p className="text-lg leading-relaxed">{q.prompt}</p>
            {q.guidance && <p className="text-sm text-muted">{q.guidance}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnSecondary} disabled={locked} aria-keyshortcuts="Control+Shift+Q" onClick={() => void button('navigate_exam', { action: 'read_question', question_number: null })}>
                <Volume2 aria-hidden className="size-4" />Read question (Ctrl+Shift+Q)
              </button>
              <button type="button" className={btnSecondary} disabled={locked} onClick={() => void button('read_back', { target: 'answer' })}>
                <MessageSquareText aria-hidden className="size-4" />Read my answer
              </button>
              <button type="button" className={btnSecondary} disabled={locked} aria-pressed={!!a?.marked_for_review}
                onClick={() => void button('navigate_exam', { action: 'toggle_review', question_number: null })}>
                {a?.marked_for_review ? <BookmarkCheck aria-hidden className="size-4" /> : <Bookmark aria-hidden className="size-4" />}
                {a?.marked_for_review ? 'Marked for review' : 'Mark for review'}
              </button>
            </div>
            {q.type === 'data' && q.chart && q.audio_description && (
              <>
                <DataChart chart={q.chart} description={q.audio_description} qid={q.id} />
                <button type="button" className={btnSecondary} disabled={locked} onClick={() => void button('navigate_exam', { action: 'read_chart', question_number: null })}>
                  <Volume2 aria-hidden className="size-4" />Read chart description
                </button>
              </>
            )}
          </Section>

          <Section id="voice" title="Voice">
            <VoiceStatus status={voice.status} />
            <div className="flex flex-wrap gap-3">
              <HoldButton label="Hold to dictate" combo={sc.dictate} variant="dictate" active={mode === 'DICTATE'} disabled={locked} onDown={() => begin('DICTATE')} onUp={() => void finish()} />
              <HoldButton label="Hold for command" combo={sc.command} variant="command" active={mode === 'COMMAND'} disabled={locked} onDown={() => begin('COMMAND')} onUp={() => void finish()} />
              {(voice.status.state === 'ERROR' || voice.status.state === 'OFFLINE') && <button type="button" className={btnSecondary} onClick={voice.retry}>Retry voice</button>}
            </div>
            <p className="text-sm text-muted">
              <strong className="text-ok">DICTATE</strong> writes your words straight into the answer, with no AI.{' '}
              <strong className="text-warn">COMMAND</strong> navigates, edits and reads back. It can never add words or give answers.
            </p>
            {mode !== 'IDLE' && <p className="rounded-md border border-line bg-bg p-3 text-muted" aria-hidden>{voice.partial || 'Listening…'}</p>}
            {busy && <Loading label={`${busy}…`} />}
            {voice.error && <ErrorBanner message={voice.error} />}
            {error && <ErrorBanner message={error} />}
            {feedback && (
              <div className="space-y-2 rounded-md border border-line bg-bg p-3">
                <p><span className="text-sm text-muted">Assist Zero: </span>{feedback}</p>
                {receipt && <Receipt r={receipt} />}
              </div>
            )}
          </Section>

          <Section id="answer" title="Your answer">
            <Workspace q={q} a={a} value={drafts[q.id] ?? ''} onType={(v) => onType(q.id, v)} disabled={status !== 'in_progress'} readOnly={rewriting || remaining === 0} />
            <p className="text-sm text-muted" aria-live="polite">
              {{ saved: 'All changes saved.', pending: 'Typing…', saving: 'Saving…', error: 'Not saved yet — retrying. Your typing is kept on this device.' }[saves[q.id] ?? 'saved']}
              {q.type !== 'code' && q.type !== 'math' && ` · ${a?.word_count ?? 0} words`}
            </p>
          </Section>
        </div>
      </div>
      {/* Phones and tablets have no keyboard shortcuts: keep the voice keys and navigation under the thumb. */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-4px_12px_rgba(0,0,0,0.3)] lg:hidden">
        <TouchControls mode={mode} locked={locked} onDown={begin} onUp={() => void finish()}
          onNav={(action) => void button('navigate_exam', { action, question_number: null })} />
      </div>
      {blindfold && (
        <Blindfold mode={mode} questionNumber={q.number} onExit={() => setBlindfold(false)}>
          <TouchControls mode={mode} locked={locked} onDown={begin} onUp={() => void finish()}
            onNav={(action) => void button('navigate_exam', { action, question_number: null })} />
        </Blindfold>
      )}
    </div>
  )
}

function TouchControls({ mode, locked, onDown, onUp, onNav }: { mode: Mode; locked: boolean; onDown: (m: Exclude<Mode, 'IDLE'>) => void; onUp: () => void; onNav: (action: 'previous' | 'read_question' | 'next') => void }) {
  const nav = `${btnSecondary} min-w-0 flex-1 gap-1 px-2`
  return (
    <div className="mx-auto w-full max-w-2xl space-y-2">
      <div className="flex gap-2">
        <button type="button" className={nav} disabled={locked} onClick={() => onNav('previous')} aria-keyshortcuts="Control+Shift+ArrowLeft">
          <ChevronLeft aria-hidden className="size-5 shrink-0" />Previous
        </button>
        <button type="button" className={nav} disabled={locked} onClick={() => onNav('read_question')} aria-keyshortcuts="Control+Shift+Q">
          <Volume2 aria-hidden className="size-5" />Read
        </button>
        <button type="button" className={nav} disabled={locked} onClick={() => onNav('next')} aria-keyshortcuts="Control+Shift+ArrowRight">
          Next<ChevronRight aria-hidden className="size-5 shrink-0" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <HoldButton label="Dictate" combo="" variant="dictate" active={mode === 'DICTATE'} disabled={locked} onDown={() => onDown('DICTATE')} onUp={onUp} className="min-h-16 w-full px-2" />
        <HoldButton label="Command" combo="" variant="command" active={mode === 'COMMAND'} disabled={locked} onDown={() => onDown('COMMAND')} onUp={onUp} className="min-h-16 w-full px-2" />
      </div>
    </div>
  )
}

function Workspace({ q, a, value, onType, disabled, readOnly }: { q: Question; a?: AnswerView; value: string; onType: (v: string) => void; disabled: boolean; readOnly: boolean }) {
  if (q.type === 'math') return (
    <div className="space-y-3">
      <MathPreview lines={a?.math ?? []} />
      <Editor id={`ans-${q.id}`} label="Spoken-math source (one expression per line; typing allowed)" value={value} onChange={onType} disabled={disabled} readOnly={readOnly} rows={4} />
    </div>
  )
  if (q.type === 'code') return (
    <div className="space-y-3">
      <CodeView code={a?.content ?? ''} />
      <Editor id={`ans-${q.id}`} label="Code (typing allowed; never run or auto-corrected)" value={value} onChange={onType} disabled={disabled} readOnly={readOnly} mono rows={8} />
    </div>
  )
  return <Editor id={`ans-${q.id}`} label="Answer text (typing allowed)" value={value} onChange={onType} disabled={disabled} readOnly={readOnly} rows={q.type === 'data' ? 6 : 12} />
}

function ModeBadge({ mode, busy }: { mode: Mode; busy: boolean }) {
  if (busy) return <Badge tone="neutral">PROCESSING</Badge>
  if (mode === 'DICTATE') return <Badge tone="ok">● DICTATE</Badge>
  if (mode === 'COMMAND') return <Badge tone="warn">● COMMAND</Badge>
  return <Badge tone="neutral">READY</Badge>
}

// How each action was handled, straight from the API response: the visible proof that dictation never touches AI.
const ROUTE: Record<string, ['ok' | 'warn' | 'bad', string]> = {
  none: ['ok', 'Dictation · no AI'], ui_button: ['ok', 'Button · no AI'], offline_rules: ['ok', 'Command · offline rules · no AI'],
  claude: ['warn', 'Command · Claude chose a tool · validated'], policy_guard: ['bad', 'Refused by policy guard'],
}

function Receipt({ r }: { r: ActionResult }) {
  const [tone, label] = r.policy_trigger ? (['bad', 'Help request refused · logged'] as const) : ROUTE[r.router ?? ''] ?? (['warn', 'Not recognised · nothing changed'] as const)
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <Badge tone={tone}>{label}</Badge>
      {r.tool && !r.policy_trigger && <span className="font-mono text-muted">{r.tool}</span>}
      {r.audit_seq !== null && (
        <span className="inline-flex items-center gap-1 text-muted">
          <ShieldCheck aria-hidden className="size-4 text-ok" />Audit entry #{r.audit_seq} · hash-chained · Ed25519-signed
        </span>
      )}
    </p>
  )
}

function HoldButton({ label, combo, variant, active, disabled, onDown, onUp, className = '' }: { label: string; combo: string; variant: 'dictate' | 'command'; active: boolean; disabled: boolean; onDown: () => void; onUp: () => void; className?: string }) {
  const key = (e: React.KeyboardEvent, fn: () => void) => { if ((e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); if (!e.repeat) fn() } }
  const look = variant === 'dictate' ? btnPrimary : `${btnSecondary} border-warn`
  return (
    <button type="button" className={`${look} hold-touch px-5 py-3 text-lg ${className} ${active ? 'ring-4 ring-[var(--focus)]' : ''}`} disabled={disabled} aria-pressed={active} aria-keyshortcuts={combo || undefined}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); onDown() }} onPointerUp={onUp} onPointerCancel={onUp}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => key(e, onDown)} onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onUp() } }}>
      <Mic aria-hidden className={`size-5 shrink-0 ${active ? 'animate-pulse' : ''}`} />{active ? 'Listening… release to finish' : label}
      {combo && <kbd aria-hidden className="hidden rounded border sm:inline border-current px-1.5 font-mono text-sm font-normal">{combo}</kbd>}
    </button>
  )
}

function StartPanel({ sid, onStarted }: { sid: string; onStarted: () => void }) {
  const [starting, setStarting] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  async function start() {
    setStarting(true); setErr(null)
    try { await api(`/sessions/${sid}/start`, { method: 'POST' }); onStarted() }
    catch (e) { setErr((e as Error).message) } finally { setStarting(false) }
  }
  return (
    <div className="space-y-4">
    <h1 className="text-2xl font-bold">Exam console</h1>
    <Steps current={3} />
    <Section id="start" title="Ready to start" description="The timer is controlled by the server and starts when you press Start.">
      {err && <ErrorBanner message={err} onRetry={start} />}
      <button type="button" className={btnPrimary} onClick={() => void start()} disabled={starting} autoFocus>
        {starting ? 'Starting…' : 'Start exam'}
      </button>
    </Section>
    </div>
  )
}

const STAT_TONE = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad', fg: 'text-fg' } as const
interface Verify { valid: boolean; entries_checked: number; policy_triggers: number; errors: { seq: number | null; reason: string }[] }

function Submitted({ sid, result, answered, total }: { sid: string; result: SubmitResult; answered: number; total: number }) {
  const [v, setV] = useState<Verify | null>(null)
  const [vError, setVError] = useState<string | null>(null)
  const check = useCallback(() => {
    setVError(null)
    api<Verify>(`/sessions/${sid}/audit/verify`).then(setV, (e: Error) => setVError(e.message))
  }, [sid])
  useEffect(check, [check])

  const stats: [string, string, 'ok' | 'warn' | 'bad' | 'fg'][] = [
    ['Questions answered', `${answered} / ${total}`, 'fg'],
    ['Audit entries', v ? String(v.entries_checked) : '…', 'fg'],
    ['Signed chain', v ? (v.valid ? 'Verified' : 'Invalid') : '…', v ? (v.valid ? 'ok' : 'bad') : 'fg'],
    ['Help requests refused', v ? String(v.policy_triggers) : '…', v?.policy_triggers ? 'warn' : 'fg'],
  ]
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold">Exam submitted</h1>
        <Steps current={4} />
      </div>
      <Notice tone="ok"><p><Badge tone="ok">LOCKED</Badge> <span className="ml-2">Your answers are locked. The audit chain was finalised and signed.</span></p></Notice>

      <section aria-labelledby="result-title" className="space-y-4 rounded-lg border border-line bg-surface p-5">
        <h2 id="result-title" className="text-lg font-semibold">Result</h2>
        {!v && !vError && <Loading label="Re-checking every hash and signature in the audit chain…" />}
        {vError && <ErrorBanner message={`The answers are safely submitted, but the integrity check could not run: ${vError}`} onRetry={check} />}
        <dl className="grid gap-3 sm:grid-cols-4">
          {stats.map(([k, val, tone]) => (
            <div key={k} className="rounded-md border border-line bg-bg p-3">
              <dt className="text-xs uppercase tracking-wide text-muted">{k}</dt>
              <dd className={`mt-1 text-2xl font-bold ${STAT_TONE[tone]}`}>{val}</dd>
            </div>
          ))}
        </dl>
        {v && !v.valid && <ul className="list-inside list-disc text-bad">{v.errors.map((e, i) => <li key={i}>{e.seq ? `Entry #${e.seq}: ` : ''}{e.reason}</li>)}</ul>}
        <div className="flex flex-wrap gap-3">
          <DownloadPdf path={`/sessions/${sid}/documents/answer-script.pdf`} label="Download answer script (PDF)" filename={`answer-script-${sid.slice(0, 8)}.pdf`} />
          <DownloadPdf path={`/sessions/${sid}/documents/audit-certificate.pdf`} label="Download audit certificate (PDF)" filename={`audit-certificate-${sid.slice(0, 8)}.pdf`} />
        </div>
      </section>

      <details className="rounded-lg border border-line bg-surface p-5">
        <summary className="cursor-pointer font-semibold">Cryptographic record (for independent verification)</summary>
        <dl className="mt-4 space-y-3">
          <Hash label="Final root hash (SHA-256)" value={result.final_root_hash} />
          {result.final_signature && <Hash label="Ed25519 signature" value={result.final_signature} />}
          <Hash label="Session" value={sid} />
        </dl>
        <p className="mt-3 text-sm text-muted">Anyone can re-check this exam with only the public key: export <span className="font-mono">/api/sessions/&lt;id&gt;/audit/export</span> and run <span className="font-mono">verify_audit.py</span>.</p>
      </details>
      <Link className="underline" to="/">Return to setup</Link>
    </div>
  )
}
