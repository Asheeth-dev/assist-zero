import { describe, expect, it } from 'vitest'
import { PACKET_SAMPLES, Packetizer, Resampler, rms, toInt16Base64 } from './pcm'

describe('Resampler', () => {
  it('converts 48 kHz to 16 kHz continuously across chunks', () => {
    const r = new Resampler(48000)
    const total = [0, 1, 2, 3, 4].reduce((n) => n + r.push(new Float32Array(2048).fill(0.5)).length, 0)
    expect(Math.abs(total - (5 * 2048) / 3)).toBeLessThanOrEqual(1)
  })
  it('interpolates values linearly', () => {
    expect(Array.from(new Resampler(32000).push(Float32Array.from([0, 1, 0, 1])))).toEqual([0, 0])
    expect(Array.from(new Resampler(8000).push(Float32Array.from([0, 1])))).toEqual([0, 0.5, 1])
  })
})

describe('Packetizer', () => {
  it('emits only equal 1-second packets and zero-pads the last one', () => {
    const p = new Packetizer()
    const out = p.push(new Float32Array(PACKET_SAMPLES * 2 + 100).fill(0.25))
    expect(out.map((x) => x.length)).toEqual([PACKET_SAMPLES, PACKET_SAMPLES])
    const last = p.flush()!
    expect(last.length).toBe(PACKET_SAMPLES)
    expect(last[99]).toBe(0.25)
    expect(last[100]).toBe(0)
    expect(p.flush()).toBeNull()
  })
})

describe('encoding', () => {
  it('writes 16-bit little-endian PCM as base64 and clamps', () => {
    const bytes = Uint8Array.from(atob(toInt16Base64(Float32Array.from([0, 1, -1, 2]))), (c) => c.charCodeAt(0))
    const v = new DataView(bytes.buffer)
    expect([v.getInt16(0, true), v.getInt16(2, true), v.getInt16(4, true), v.getInt16(6, true)]).toEqual([0, 32767, -32768, 32767])
  })
  it('computes RMS volume', () => { expect(rms(Float32Array.from([0.5, -0.5]))).toBeCloseTo(0.5) })
})
