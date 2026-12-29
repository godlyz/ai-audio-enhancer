// MP3 encoding for the cleaned recording, in the browser. Pure TypeScript plus
// lamejs (compiled into the page): no file or audio leaves the device.
// The export is always 320 kbps, which MPEG-1 Layer III allows at 32, 44.1 and
// 48 kHz only, so a recording at another sample rate is resampled to 44.1 kHz
// first. A recording shorter than one second is padded with silence so that
// every player can open the file.

import type { Channels } from "./enhance";

const MP3_RATES = new Set([32000, 44100, 48000]);
const TARGET_RATE = 44100;
const BLOCK = 1152;
const Kbps = 320;

export function resample(data: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return data;
  const ratio = from / to;
  const length = Math.max(1, Math.round(data.length * to / from));
  const out = new Float32Array(length);
  const last = data.length - 1;
  for (let i = 0; i < length; i++) {
    const position = i * ratio;
    const index = Math.floor(position);
    const fraction = position - index;
    const a = data[Math.min(index, last)] ?? 0;
    const b = data[Math.min(index + 1, last)] ?? a;
    out[i] = a + (b - a) * fraction;
  }
  return out;
}

function toPcm(block: Float32Array): Int16Array {
  const out = new Int16Array(block.length);
  for (let i = 0; i < block.length; i++) {
    const sample = Math.max(-1, Math.min(1, block[i] ?? 0));
    out[i] = sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767);
  }
  return out;
}

export async function encodeMp3(
  input: Channels,
  onProgress?: (fraction: number) => void,
  signal?: { cancelled: boolean },
): Promise<ArrayBuffer> {
  const { Mp3Encoder } = await import("@breezystack/lamejs");
  let channels = input.channels;
  let sampleRate = input.sampleRate;
  const length = channels[0]?.length ?? 0;
  if (length < sampleRate) {
    const minimum = Math.max(sampleRate, 1);
    channels = channels.map((data) => {
      const padded = new Float32Array(minimum);
      padded.set(data.subarray(0, Math.min(data.length, minimum)));
      return padded;
    });
  }
  if (!MP3_RATES.has(sampleRate)) {
    channels = channels.map((data) => resample(data, sampleRate, TARGET_RATE));
    sampleRate = TARGET_RATE;
  }
  const left = channels[0] ?? new Float32Array(sampleRate);
  const right = channels.length > 1 ? channels[1] : undefined;
  const encoder = new Mp3Encoder(right ? 2 : 1, sampleRate, Kbps);
  const parts: Uint8Array[] = [];
  const step = BLOCK * 20;
  let written = 0;
  const total = left.length;
  for (let offset = 0; offset < total; offset += step) {
    if (signal?.cancelled) throw new DOMException("Cancelled", "AbortError");
    const end = Math.min(offset + step, total);
    const frames = Math.floor((end - offset) / BLOCK) * BLOCK;
    if (frames > 0) {
      const l = toPcm(left.subarray(offset, offset + frames));
      const chunk = right ? encoder.encodeBuffer(l, toPcm(right.subarray(offset, offset + frames))) : encoder.encodeBuffer(l);
      if (chunk.length) parts.push(chunk);
    }
    written = end;
    onProgress?.(total ? written / total : 1);
    // Let the page paint and answer a press between blocks.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  const tail = encoder.flush();
  if (tail.length) parts.push(tail);
  onProgress?.(1);
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes.buffer;
}
