export type Language = 'en' | 'hi' | 'kn' | 'hinglish'
export type TimeAlert = '50%' | '25%' | '10m' | '5m'

export interface Shortcuts { dictate: string; command: string }

export interface AccessibilitySettings {
  tts_rate: number
  font_size: 'standard' | 'large' | 'x-large'
  zoom: number
  contrast: 'dark' | 'high' | 'light'
  screen_reader_mode: boolean
  shortcuts: Shortcuts
  time_alerts: TimeAlert[]
}

export interface DictTerm { term: string; source: 'syllabus' | 'wispr_mcp' | 'invigilator' }

export interface ExamSession {
  id: string
  candidate_name: string
  udid: string | null
  udid_simulated: boolean
  exam_id: string
  subject: string
  language: Language
  duration_minutes: number
  compensatory_minutes_per_hour: number
  total_minutes: number
  settings: AccessibilitySettings
  status: 'setup' | 'frozen' | 'in_progress' | 'submitted'
  dictionary: DictTerm[] | null
  dictionary_hash: string | null
  dictionary_frozen_at: string | null
  created_at: string
}

export interface ExamSummary { exam_id: string; title: string; subject: string; duration_minutes: number; question_count: number }

export interface SimulatedProfile {
  udid: string
  candidate_name: string
  disability: string
  approved_accommodations: { compensatory_minutes_per_hour: number; scribe_replacement: boolean }
  preferred_language: Language
}

export interface AuditEntry {
  seq: number; event_type: string; payload: Record<string, unknown>
  timestamp: string; prev_hash: string; entry_hash: string; signature: string
}

export interface McpStatus { state: 'NOT_CONNECTED' | 'CONNECTED' | 'ERROR'; detail: string }

export const DEFAULT_SETTINGS: AccessibilitySettings = {
  tts_rate: 1.0, font_size: 'large', zoom: 100, contrast: 'dark', screen_reader_mode: false,
  shortcuts: { dictate: 'Ctrl+Shift+D', command: 'Ctrl+Shift+K' },
  time_alerts: ['50%', '25%', '10m', '5m'],
}

export type QuestionType = 'essay' | 'math' | 'code' | 'data'
export interface ChartData {
  kind: 'bar'; title: string; x_label: string; y_label: string; y_max: number; series: { label: string; value: number }[]
}
export interface Question {
  id: string; number: number; type: QuestionType; marks: number; prompt: string; guidance?: string
  language?: string; chart?: ChartData; audio_description?: string
}
export interface ExamPaper {
  exam_id: string; title: string; subject: string; questions: Question[]
  candidate_name: string; settings: AccessibilitySettings; language: Language; total_minutes: number
}
export interface MathLine { source: string; latex: string | null; spoken: string | null; error: string | null }
export interface AnswerView {
  question_id: string; type: QuestionType; content: string; marked_for_review: boolean; attempted: boolean
  word_count: number; math?: MathLine[]
}
export interface ExamState {
  session_id: string; status: ExamSession['status']; remaining_seconds: number; language: Language
  answers: AnswerView[]; final_root_hash: string | null
}
export interface ActionResult {
  speech: string; tool: string | null; router: string | null; router_note: string | null; question_id: string
  answer: AnswerView; audit_seq: number | null; policy_trigger: boolean; navigate_to?: string; mode?: string
}
export interface SubmitResult { status: string; final_root_hash: string; final_signature: string; public_key: string }

export type IntegrityBadge = 'VERIFIED' | 'POLICY_TRIGGER' | 'CHAIN_INVALID' | 'NOT_STARTED'
export interface Integrity {
  valid: boolean; entries_checked: number; root_hash: string | null; errors: { seq: number | null; reason: string }[]
  badge: IntegrityBadge; policy_triggers: number; finalised: boolean; last_activity: string | null
  public_key?: string; verified_at?: string
}
export interface SessionSummary {
  id: string; candidate_name: string; udid: string | null; udid_simulated: boolean; exam_id: string; language: Language
  status: ExamSession['status']; total_minutes: number; duration_minutes: number; compensatory_minutes_per_hour: number
  remaining_seconds: number | null; attempted: number; flagged: number; question_count: number
  dictionary_hash: string | null; final_root_hash: string | null; created_at: string; integrity: Integrity
}
export interface AuditEvent { seq: number; event_type: string; timestamp: string; entry_hash: string; payload: Record<string, unknown> }
export interface SessionDetail extends SessionSummary {
  questions?: { id: string; number: number; type: QuestionType; marks: number; content: string; marked_for_review: boolean }[]
  events: AuditEvent[]; event_count: number
}
