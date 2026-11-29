/** Wispr Flow real-time provider. Protocol per api-docs.wisprflow.ai (websocket_api, websocket_quickstart):
 *  open {websocket_url}?client_key=Bearer%20<JWT> -> {type:"auth",...} -> {status:"auth"}
 *  -> {type:"append", position, audio_packets:{packets,volumes,packet_duration,audio_encoding,byte_encoding}}*
 *  -> {type:"commit", total_packets} -> {status:"text", final, body:{text}}.
 *  Audio: 16 kHz mono int16 PCM, base64, fixed 1-second packets; `position` counts packets sent before this append. */
import { captureMicrophone, PACKET_SECONDS, Packetizer, Resampler, rms, toInt16Base64 } from './pcm'
import { micError, SpeechError, type SpeechProvider, type StartOptions, type WisprToken } from './types'

type Capture = typeof captureMicrophone
const AUTH_TIMEOUT_MS = 6000
const FINAL_TIMEOUT_MS = 15000

export class WisprProvider implements SpeechProvider {
  readonly kind = 'wispr' as const
  private ws: WebSocket | null = null
  private stopMic: (() => void) | null = null
  private resampler: Resampler | null = null
  private packetizer = new Packetizer()
  private sent = 0
  private authed = false
  private closed = false
  private queue: string[] = []
  private latest = ''
  private finalText: ((t: string) => void) | null = null
  private failed: ((e: SpeechError) => void) | null = null

  private readonly getToken: () => Promise<WisprToken>
  private readonly capture: Capture
  private readonly Socket: typeof WebSocket

  constructor(getToken: () => Promise<WisprToken>, capture: Capture = captureMicrophone, Socket: typeof WebSocket = WebSocket) {
    this.getToken = getToken; this.capture = capture; this.Socket = Socket
  }

  async start({ onPartial }: StartOptions): Promise<void> {
    this.packetizer = new Packetizer()
    this.sent = 0; this.authed = false; this.closed = false; this.queue = []; this.latest = ''
    const token = await this.getToken()
    const ws = new this.Socket(`${token.websocket_url}?client_key=${encodeURIComponent(`Bearer ${token.access_token}`)}`)
    this.ws = ws

    const authed = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new SpeechError('timeout', 'Wispr Flow did not respond in time.')), AUTH_TIMEOUT_MS)
      ws.onopen = () => ws.send(JSON.stringify({
        type: 'auth',
        access_token: token.access_token,
        language: token.language,
        context: { app: { name: 'Assist Zero', type: 'other' }, dictionary_context: token.dictionary_context },
      }))
      ws.onerror = () => { clearTimeout(timer); reject(new SpeechError('network', 'Could not connect to Wispr Flow.')) }
      ws.onclose = () => {
        clearTimeout(timer)
        this.closed = true
        reject(new SpeechError('network', 'Wispr Flow closed the connection.'))
        this.finalText?.(this.latest)  // after commit, a close ends the utterance with the last text received
      }
      ws.onmessage = (ev: MessageEvent<string>) => {
        let m: { status?: string; final?: boolean; body?: { text?: string }; error?: unknown; message?: unknown }
        try { m = JSON.parse(ev.data) } catch { return }
        if (m.status === 'auth') {
          clearTimeout(timer); this.authed = true
          this.queue.forEach((q) => ws.send(q)); this.queue = []
          resolve()
        } else if (m.status === 'text') {
          this.latest = m.body?.text ?? this.latest
          onPartial(this.latest)
          if (m.final) this.finalText?.(this.latest)
        } else if (m.status === 'error' || m.error) {
          const err = new SpeechError('provider', 'Wispr Flow reported an error.')
          clearTimeout(timer); reject(err); this.failed?.(err)
        }
      }
    })

    try {
      // Microphone starts immediately so no speech is lost while the socket authenticates; packets queue meanwhile.
      this.stopMic = await this.capture((frames, rate) => this.onFrames(frames, rate)).catch((e) => { throw micError(e) })
      await authed
    } catch (e) {
      this.abort()
      throw e instanceof SpeechError ? e : new SpeechError('provider', String(e))
    }
  }

  private onFrames(frames: Float32Array, rate: number) {
    this.resampler ??= new Resampler(rate)
    for (const p of this.packetizer.push(this.resampler.push(frames))) this.sendPacket(p)
  }

  private sendPacket(p: Float32Array) {
    const msg = JSON.stringify({
      type: 'append',
      position: this.sent,
      audio_packets: { packets: [toInt16Base64(p)], volumes: [rms(p)], packet_duration: PACKET_SECONDS,
        audio_encoding: 'wav', byte_encoding: 'base64' },
    })
    this.sent += 1
    if (this.authed) this.ws?.send(msg); else this.queue.push(msg)
  }

  async stop(): Promise<string> {
    this.stopMic?.(); this.stopMic = null
    const last = this.packetizer.flush()
    if (last) this.sendPacket(last)
    this.resampler = null
    const ws = this.ws
    if (!ws || this.sent === 0) { this.abort(); return '' }
    if (this.closed) { this.abort(); throw new SpeechError('network', 'The Wispr Flow connection dropped during dictation.') }
    const result = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new SpeechError('timeout', 'Wispr Flow did not return a transcript in time.')), FINAL_TIMEOUT_MS)
      this.finalText = (t) => { clearTimeout(timer); resolve(t) }
      this.failed = (e) => { clearTimeout(timer); reject(e) }
    })
    ws.send(JSON.stringify({ type: 'commit', total_packets: this.sent }))
    try { return (await result).trim() } finally { this.abort() }
  }

  abort(): void {
    this.stopMic?.(); this.stopMic = null
    const ws = this.ws
    this.ws = null; this.finalText = null; this.failed = null
    if (ws) { ws.onclose = null; ws.onmessage = null; ws.onerror = null; if (ws.readyState <= 1) ws.close() }
  }
}
