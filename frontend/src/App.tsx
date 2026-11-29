import { lazy, Suspense } from 'react'
import { Link, Route, Routes } from 'react-router-dom'
import { Loading } from './components/ui'
import { DictionaryPage } from './pages/DictionaryPage'
import { SetupPage } from './pages/SetupPage'

// Code-split: KaTeX and the console/dashboard load only when those routes open.
const ExamPage = lazy(() => import('./pages/ExamPage').then((m) => ({ default: m.ExamPage })))
const InvigilatorPage = lazy(() => import('./pages/InvigilatorPage').then((m) => ({ default: m.InvigilatorPage })))

function Explainer() {
  const steps = [
    ['DICTATE', 'Student speaks. Words go into the answer verbatim. No AI involved.'],
    ['COMMAND', 'Navigation & editing only. AI picks one of 6 fixed tools; it never writes answers.'],
    ['LEDGER', 'Every action is SHA-256 chained and Ed25519 signed for the invigilator.'],
  ] as const
  return (
    <ol className="grid gap-3 sm:grid-cols-3" aria-label="How Assist Zero works">
      {steps.map(([k, v], i) => (
        <li key={k} className="rounded-md border border-line bg-surface p-3">
          <span className="font-mono text-sm font-bold text-accent">{i + 1}. {k}</span>
          <p className="mt-1 text-sm text-muted">{v}</p>
        </li>
      ))}
    </ol>
  )
}

export default function App() {
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-accent focus:px-3 focus:py-2 focus:text-on-accent">
        Skip to main content
      </a>
      <div id="sr-announcer" aria-live="polite" aria-atomic="true" className="sr-only" />
      <header className="border-b border-line bg-surface">
        <div className="mx-auto max-w-5xl px-4 py-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <Link to="/" className="text-2xl font-bold tracking-tight">Assist Zero</Link>
            <Link to="/invigilator" className="text-sm underline">Invigilator dashboard</Link>
          </div>
          <p className="text-muted">Voice-first exam scribe for blind and low-vision students. The student supplies every word; the AI never answers.</p>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-5xl space-y-6 px-4 py-6">
        <Explainer />
        <Suspense fallback={<Loading label="Loading…" />}>
        <Routes>
          <Route path="/" element={<SetupPage />} />
          <Route path="/setup/:sid/dictionary" element={<DictionaryPage />} />
          <Route path="/exam/:sid" element={<ExamPage />} />
          <Route path="/invigilator" element={<InvigilatorPage />} />
          <Route path="/invigilator/:sid" element={<InvigilatorPage />} />
          <Route path="*" element={<p role="alert">Page not found. <Link className="underline" to="/">Start a new exam setup</Link>.</p>} />
        </Routes>
        </Suspense>
      </main>
    </>
  )
}
