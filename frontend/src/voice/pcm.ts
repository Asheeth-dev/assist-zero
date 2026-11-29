/** 16 kHz, 16-bit, mono PCM in fixed 1-second packets, as Wispr Flow's WebSocket API requires equal durations. */
export const TARGET_RATE = 16000
export const PACKET_SECONDS = 1
export const PACKET_SAMPLES = TARGET_RATE * PACKET_SECONDS

/** Streaming linear-interpolation resampler (any input rate -> 16 kHz), continuous across chunk boundaries.
 * shortcut: no anti-alias low-pass before decimation; fine for speech, add a FIR filter if accuracy suffers. */
export class Resampler {
  private t = 0
  private prev = 0
  private readonly step: number
  constructor(fromRate: number) { this.step = fromRate / TARGET_RATE }

  push(x: Float32Array): Float32Array {
    const out: number[] = []
    const last = x.length - 1
    while (this.t <= last) {
      const i = Math.floor(this.t)
      const frac = this.t - i
      const a = i < 0 ? this.prev : x[i]
      const b = x[Math.min(i + 1, last)]
      out.push(a + (b - a) * frac)
      this.t += this.step
    }
    if (x.length) { this.t -= x.length; this.prev = x[last] }
    return Float32Array.from(out)
  }
}

/** Collects samples into packets of exactly PACKET_SAMPLES; flush() zero-pads the final partial packet. */
export class Packetizer {
  private buf = new Float32Array(PACKET_SAMPLES)
  private n = 0

  push(x: Float32Array): Float32Array[] {
    const done: Float32Array[] = []
    for (let i = 0; i < x.length; i++) {
      this.buf[this.n++] = x[i]
      if (this.n === PACKET_SAMPLES) { done.push(this.buf); this.buf = new Float32Array(PACKET_SAMPLES); this.n = 0 }
    }
    return done
  }

  flush(): Float32Array | null {
    if (!this.n) return null
    const p = this.buf // already zero beyond n
    this.buf = new Float32Array(PACKET_SAMPLES)
    this.n = 0
    return p
  }
}

export function toInt16Base64(x: Float32Array): string {
  const view = new DataView(new ArrayBuffer(x.length * 2))
  for (let i = 0; i < x.length; i++) {
    const s = Math.max(-1, Math.min(1, x[i]))
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true) // little-endian
  }
  const bytes = new Uint8Array(view.buffer)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

export function rms(x: Float32Array): number {
  let sum = 0
  for (let i = 0; i < x.length; i++) sum += x[i] * x[i]
  return x.length ? Math.sqrt(sum / x.length) : 0
}

/** Live microphone capture through an AudioWorklet. Returns a stop function. Audio is never stored. */
export async function captureMicrophone(onFrames: (f: Float32Array, rate: number) => void): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  })
  const ctx = new AudioContext()
  try {
    await ctx.audioWorklet.addModule('/pcm-worklet.js')
    const source = ctx.createMediaStreamSource(stream)
    const node = new AudioWorkletNode(ctx, 'pcm-capture')
    node.port.onmessage = (e: MessageEvent<Float32Array>) => onFrames(e.data, ctx.sampleRate)
    source.connect(node)
    return () => {
      node.port.onmessage = null
      source.disconnect()
      node.disconnect()
      stream.getTracks().forEach((t) => t.stop())
      void ctx.close()
    }
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop())
    void ctx.close()
    throw e
  }
}
