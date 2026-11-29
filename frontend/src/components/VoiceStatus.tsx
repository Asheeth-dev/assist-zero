import { Mic, MicOff, Radio, WifiOff } from 'lucide-react'
import type { EngineStatus } from '../voice/types'
import { Badge } from './ui'

const TONE = { LIVE: 'ok', FALLBACK: 'warn', CONNECTING: 'neutral', OFFLINE: 'bad', ERROR: 'bad' } as const
const NAME = { wispr: 'Wispr Flow', webspeech: 'Browser speech' } as const

export function VoiceStatus({ status }: { status: EngineStatus }) {
  const Icon = status.state === 'LIVE' ? Radio : status.state === 'OFFLINE' ? WifiOff : status.state === 'ERROR' ? MicOff : Mic
  return (
    <div role="group" className="flex flex-wrap items-center gap-2" aria-label={`Voice ${status.state}`}>
      <Icon aria-hidden className="size-5 text-muted" />
      <Badge tone={TONE[status.state]}>{status.state}</Badge>
      {status.provider && <span className="text-sm font-medium">{NAME[status.provider]}</span>}
      <span className="text-sm text-muted">{status.detail}</span>
    </div>
  )
}
