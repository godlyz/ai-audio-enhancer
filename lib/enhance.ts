// The speech-cleaning engine of AI Audio Enhancer. Pure TypeScript, no DOM: it runs on the
// visitor's device and never sends audio anywhere. Three passes over the signal:
//   1. a spectral gate on a short-time Fourier transform: the noise floor of every frequency band
//      is tracked over time (minimum statistics) and each band is turned down in proportion to how
//      close its energy is to that floor, scaled by the noise-reduction setting;
//   2. a high-shelf lift that adds back the air a room and a laptop microphone absorb (brightness);
//   3. a loudness normalisation to a speech level with a peak ceiling.
// Each call yields between blocks of frames, so the page can show progress and stay responsive.

export type Channels = { sampleRate: number; channels: Float32Array[] };

const FRAME = 2048;
const HOP = 512;
const BINS = FRAME / 2 + 1;

export function frameCount(length: number): number {
  return length <= FRAME ? 1 : Math.ceil((length - FRAME) / HOP) + 1;
}

// ---- FFT (iterative radix-2, in place) ----
const tables = new Map<number, { rev: Uint32Array; cos: Float64Array; sin: Float64Array }>();
function table(n: number) {
  let t = tables.get(n);
  if (t) return t;
  const bits = Math.log2(n);
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >>> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  const cos = new Float64Array(n / 2);
  const sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((-2 * Math.PI * i) / n);
    sin[i] = Math.sin((-2 * Math.PI * i) / n);
  }
  t = { rev, cos, sin };
  tables.set(n, t);
  return t;
}

function fft(re: Float64Array, im: Float64Array, inverse = false) {
  const n = re.length;
  const { rev, cos, sin } = table(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) {
      let s = re[i]; re[i] = re[j]; re[j] = s;
      s = im[i]; im[i] = im[j]; im[j] = s;
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const c = cos[k];
        const s = inverse ? -sin[k] : sin[k];
        const a = i + j;
        const b = a + half;
        const xr = re[b] * c - im[b] * s;
        const xi = re[b] * s + im[b] * c;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

// ---- WAV reader (PCM 8/16/24/32-bit and IEEE float; the Web Audio decoder refuses some valid short files) ----
export function readWav(bytes: ArrayBuffer): Channels | null {
  const v = new DataView(bytes);
  if (bytes.byteLength < 12 || v.getUint32(0, false) !== 0x52494646 || v.getUint32(8, false) !== 0x57415645) return null;
  let format = 0, channels = 0, sampleRate = 0, bits = 0, dataOff = -1, dataLen = 0;
  let pos = 12;
  while (pos + 8 <= bytes.byteLength) {
    const id = v.getUint32(pos, false);
    const size = v.getUint32(pos + 4, false);
    const body = pos + 8;
    if (id === 0x666d7420 && body + 16 <= bytes.byteLength) {
      format = v.getUint16(body, true);
      channels = v.getUint16(body + 2, true);
      sampleRate = v.getUint32(body + 4, true);
      bits = v.getUint16(body + 14, true);
    } else if (id === 0x64617461) {
      dataOff = body;
      dataLen = Math.min(size, bytes.byteLength - body);
    }
    pos = body + size + (size & 1);
  }
  if (dataOff < 0 || !channels || !sampleRate) return null;
  if (format === 0xfffe && v.getUint32(dataOff - 8 + 24 - 8 + 0, true) === 0) {
    // WAVE_FORMAT_EXTENSIBLE: the real format is the first two bytes of the sub-format GUID.
    format = v.getUint16(dataOff - 8 + 24 - 8 + 0, true) || v.getUint16(12 + 8 + 24, true);
  }
  const bytesPerSample = bits / 8;
  const frames = Math.floor(dataLen / (bytesPerSample * channels));
  const out: Float32Array[] = [];
  for (let c = 0; c < channels; c++) out.push(new Float32Array(frames));
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const o = dataOff + (i * channels + c) * bytesPerSample;
      let s = 0;
      if (format === 3 && bits === 32) s = v.getFloat32(o, true);
      else if (format === 3 && bits === 64) s = v.getFloat64(o, true);
      else if (bits === 16) s = v.getInt16(o, true) / 32768;
      else if (bits === 24) { const x = (v.getUint8(o) << 16) | (v.getUint8(o + 1) << 8) | v.getUint8(o + 2); s = (x & 0x800000 ? x - 16777216 : x) / 8388608; }
      else if (bits === 32) s = v.getInt32(o, true) / 2147483648;
      else if (bits === 8) s = (v.getUint8(o) - 128) / 128;
      out[c][i] = s;
    }
  }
  return { sampleRate, channels: out };
}

export function wavBlob({ sampleRate, channels }: Channels): ArrayBuffer {
  const frames = channels[0].length;
  const buffer = new ArrayBuffer(44 + frames * channels.length * 2);
  const v = new DataView(buffer);
  const write = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  write(0, "RIFF"); v.setUint32(4, 36 + frames * channels.length * 2, true); write(8, "WAVE");
  write(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, channels.length, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * channels.length * 2, true); v.setUint16(32, channels.length * 2, true); v.setUint16(34, 16, true);
  write(36, "data"); v.setUint32(40, frames * channels.length * 2, true);
  let o = 44;
  for (let i = 0; i < frames; i++) for (const ch of channels) {
    const s = Math.max(-1, Math.min(1, ch[i]));
    v.setInt16(o, s < 0 ? s * 32768 : s * 32767, true);
    o += 2;
  }
  return buffer;
}

export function durationSeconds({ sampleRate, channels }: Channels): number {
  return channels.length ? channels[0].length / sampleRate : 0;
}

/** Root-mean-square level in dBFS of the whole programme (a loudness reading a person can compare). */
export function levelDb(channels: Float32Array[]): number {
  let sum = 0, n = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i += 4) { sum += ch[i] * ch[i]; n++; }
  return n ? 20 * Math.log10(Math.sqrt(sum / n) + 1e-9) : -120;
}

export type EnhanceSettings = { noiseReduction: number; brightness: number };
export type Progress = { stage: "noise" | "brightness" | "encode" | "measure"; fraction: number };

const yieldToPage = () => new Promise<void>((r) => setTimeout(r, 0));

function hann(): Float64Array {
  const w = new Float64Array(FRAME);
  for (let i = 0; i < FRAME; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME);
  return w;
}
const WINDOW = hann();

/** The whole programme: noise gate on every channel, then brightness and loudness. */
export async function enhance(input: Channels, settings: EnhanceSettings, onProgress: (p: Progress) => void, signal?: { cancelled: boolean }): Promise<Channels> {
  const { channels, sampleRate } = input;
  const cleaned: Float32Array[] = [];
  for (let c = 0; c < channels.length; c++) {
    cleaned.push(await denoise(channels[c], settings.noiseReduction, sampleRate, (f) => onProgress({ stage: "noise", fraction: (c + f) / channels.length }), signal));
    if (signal?.cancelled) return input;
  }
  onProgress({ stage: "brightness", fraction: 0 });
  const lift = settings.brightness / 10;
  for (const ch of cleaned) {
    const a = Math.exp((-2 * Math.PI * 3200) / sampleRate);
    let lp = 0;
    for (let i = 0; i < ch.length; i++) {
      lp = a * lp + (1 - a) * ch[i];
      ch[i] += lift * 0.9 * (ch[i] - lp);
    }
    // A high-pass under the voice band takes out desk rumble and wind that the gate leaves behind.
    const hp = Math.exp((-2 * Math.PI * 75) / sampleRate);
    let x = 0, y = 0;
    for (let i = 0; i < ch.length; i++) {
      const xi = ch[i];
      y = hp * y + (1 - hp) * (xi - x);
      x = xi;
      ch[i] = y;
    }
    await yieldToPage();
  }
  onProgress({ stage: "measure", fraction: 0 });
  const before = levelDb(channels);
  const after = levelDb(cleaned);
  const target = -20;
  let gain = Math.pow(10, (target - after) / 20);
  let peak = 0;
  for (const ch of cleaned) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  gain = Math.min(gain, 0.891 / (peak + 1e-9));
  for (const ch of cleaned) for (let i = 0; i < ch.length; i++) ch[i] *= gain;
  await yieldToPage();
  return { sampleRate, channels: cleaned, levelBefore: before, levelAfter: levelDb(cleaned), gainDb: 20 * Math.log10(gain + 1e-12) } as Channels & { levelBefore: number; levelAfter: number; gainDb: number };
}

async function denoise(x: Float32Array, reduction: number, sampleRate: number, onProgress: (f: number) => void, signal?: { cancelled?: boolean }): Promise<Float32Array> {
  const length = x.length;
  const out = new Float32Array(length + FRAME);
  if (length === 0) return out.subarray(0, length);
  const frames = frameCount(length);
  const re = new Float64Array(FRAME);
  const im = new Float64Array(FRAME);
  const noise = new Float64Array(BINS);
  const power = new Float64Array(BINS);
  const gain = new Float64Array(BINS);
  const prevGain = new Float64Array(BINS).fill(1);
  const smoothed = new Float64Array(BINS);
  // The noise profile used for a frame comes from a little earlier in the recording, so speech that just
  // started is not mistaken for noise before the tracker has seen the room alone.
  const DELAY = Math.round(sampleRate * 0.9 / HOP);
  // A ring of noise profiles, allocated once: keeping a new array per frame made a long recording
  // allocate millions of them and stall the page's garbage collector.
  const ring: Float64Array[] = [];
  for (let i = 0; i <= DELAY; i++) ring.push(new Float64Array(BINS));
  let ringPos = 0, ringFill = 0;
  const beta = 1 + reduction * 0.35;
  const floor = Math.max(0.012, 0.07 - reduction * 0.006);
  const rise = 1 + 0.02 * HOP / sampleRate * 6;
  const padded = new Float32Array(FRAME + Math.ceil(length / HOP) * HOP + HOP);
  padded.set(x);
  let have = false;
  for (let f = 0; f < frames; f++) {
    const start = f * HOP;
    for (let i = 0; i < FRAME; i++) { re[i] = padded[start + i] * WINDOW[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k < BINS; k++) power[k] = re[k] * re[k] + im[k] * im[k];
    if (!have) { noise.set(power); have = true; }
    else for (let k = 0; k < BINS; k++) {
      const n = noise[k] * rise + 1e-12;
      noise[k] = power[k] < n ? power[k] : n;
    }
    let profile: Float64Array<ArrayBufferLike> | null = noise;
    if (DELAY > 0) {
      const snap = ring[ringPos];
      snap.set(noise);
      ringPos = (ringPos + 1) % ring.length;
      if (ringFill < ring.length) ringFill++;
      if (ringFill === ring.length) profile = ring[ringPos];
    }
    for (let k = 0; k < BINS; k++) {
      const p = power[k] + 1e-12;
      const g = Math.sqrt(Math.max(0, 1 - (beta * profile[k]) / p));
      smoothed[k] = g < floor ? floor : g > 1 ? 1 : g;
    }
    for (let k = 0; k < BINS; k++) {
      const a = smoothed[Math.max(0, k - 1)], b = smoothed[k], c = smoothed[Math.min(BINS - 1, k + 1)];
      const g = 0.25 * a + 0.5 * b + 0.25 * c;
      // Release slowly, attack fast: a consonant keeps its edge, the tail of a word fades without a click.
      gain[k] = g < prevGain[k] ? 0.7 * g + 0.3 * prevGain[k] : g;
      prevGain[k] = gain[k];
    }
    for (let k = 0; k < BINS; k++) { re[k] *= gain[k]; im[k] *= gain[k]; }
    // Mirror the negative frequencies so the inverse transform is real.
    for (let k = 1; k < FRAME / 2; k++) {
      re[FRAME - k] = re[k]; im[FRAME - k] = -im[k];
    }
    im[0] = 0; im[FRAME / 2] = 0;
    fft(re, im, true);
    for (let i = 0; i < FRAME; i++) out[start + i] += (re[i] * WINDOW[i]) / 1.5;
    if ((f & 31) === 31) {
      onProgress((f + 1) / frames);
      await yieldToPage();
      if (signal?.cancelled) return out.subarray(0, length);
    }
  }
  onProgress(1);
  return out.subarray(0, length);
}
