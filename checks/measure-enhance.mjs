// Measures the speech enhancer on the owner's real fixture (or a stand-in when
// SHIPSITE_FIXTURES is absent): the engine runs in Node on the decoded input,
// and the output is checked for format, duration, level and noise reduction.
// Prints one MEASURE line per measurement; exits 1 when any is out of bounds.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
let ffmpegOk = true;
const fixtures = process.env.SHIPSITE_FIXTURES ? JSON.parse(process.env.SHIPSITE_FIXTURES) : null;
const file = fixtures
  ? join(process.cwd(), fixtures.dir, fixtures.assignments.find((a) => a.tool === "enhance-speech")?.fixture ?? fixtures.fixtures[Object.keys(fixtures.fixtures)[0]].file)
  : process.env.SAMPLE_FILE;
if (!file || !existsSync(file)) { console.log('MEASURE {"name":"fixture","ok":false,"value":0,"unit":"","detail":"no fixture: set SHIPSITE_FIXTURES or SAMPLE_FILE"}'); process.exit(1); }

const results = [];
const measure = (name, ok, value, unit, detail) => { results.push(ok); console.log(`MEASURE ${JSON.stringify({ name, ok, value, unit, detail })}`); };

// Decode the input to float samples with the browser's own decoder (Chromium via Playwright).
async function decode(path) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const samples = await page.evaluate(async (b64) => {
      const bin = atob(b64), u8 = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
      const buf = await new AudioContext({ sampleRate: 44100 }).decodeAudioData(u8.buffer);
      return { sampleRate: buf.sampleRate, data: Array.from(buf.getChannelData(0)) };
    }, readFileSync(path).toString("base64"));
    return { sampleRate: samples.sampleRate, channels: [new Float32Array(samples.data)] };
  } finally { await browser.close(); }
}

const input = await decode(file);
if (!input) { console.log('MEASURE {"name":"decode input","ok":false,"value":0,"unit":"","detail":"ffmpeg missing, cannot decode fixture in Node"}'); process.exit(1); }
const { enhance, durationSeconds, levelDb } = await import("../lib/enhance.ts");
const { encodeMp3 } = await import("../lib/mp3.ts");

const inDur = durationSeconds(input);
const t0 = Date.now();
const out = await enhance(input, { noiseReduction: 0.7, brightness: 0.4 }, () => {});
const secs = (Date.now() - t0) / 1000;
const outDur = durationSeconds(out);

const mp3 = new Uint8Array(await encodeMp3({ sampleRate: out.sampleRate, channels: out.channels }));
const head = Buffer.from(mp3.subarray(0, 4)).toString("latin1");
const isMp3 = head.startsWith("ÿû") || head.startsWith("ÿÿ") || head.startsWith("ID3") || head.startsWith("\xff\xfb") || head.startsWith("\xff\xf3") || mp3[0] === 0xff;
measure("output format", mp3[0] === 0xff && (mp3[1] & 0xe0) === 0xe0, mp3.length, "bytes", "MP3 sync word; first bytes " + [...mp3.subarray(0, 3)].map((b) => b.toString(16)).join(" "));

measure("output duration", Math.abs(outDur - inDur) < Math.max(0.25, inDur * 0.02), +outDur.toFixed(2), "s", `input ${inDur.toFixed(2)} s; bounds ±2%`);

const kbps = (mp3.length * 8) / outDur / 1000;
measure("output bitrate", kbps > 280 && kbps < 340, +kbps.toFixed(0), "kbps", "copy promises MP3 320 kbps; bounds 280..340");

// Noise reduction: the quietest 2% of 50 ms frames (pauses) must get quieter,
// while the loudest speech stays close to its level.
function frameDb(data, sr) {
  const n = Math.floor(sr * 0.05), dbs = [];
  for (let i = 0; i + n <= data.length; i += n) { let s = 0; for (let j = i; j < i + n; j++) s += data[j] * data[j]; dbs.push(10 * Math.log10(s / n + 1e-12)); }
  return dbs;
}
const di = frameDb(input.channels[0], input.sampleRate), dout = frameDb(out.channels[0], out.sampleRate);
const q = (arr, p) => arr[Math.floor(arr.length * p)];
const sortI = [...di].sort((a, b) => a - b), sortO = [...dout].sort((a, b) => a - b);
const n = Math.min(di.length, dout.length);
const quietCut = q(sortI, 0.25), loudCut = q(sortI, 0.9);
let qd = [], ld = [];
for (let i = 0; i < n; i++) { if (di[i] <= quietCut) qd.push(dout[i] - di[i]); if (di[i] >= loudCut) ld.push(dout[i] - di[i]); }
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const quietDrop = mean(qd), loudChange = mean(ld);
measure("pause noise drop", qd.length > 20 && quietDrop < -3, +quietDrop.toFixed(1), "dB", `${qd.length} quietest-quarter frames, mean change, input floor ${q(sortI, 0.5).toFixed(1)} dBFS; bounds < -3`);
measure("speech level kept", Math.abs(loudChange) <= 6, +loudChange.toFixed(1), "dB", `${ld.length} loudest-tenth frames, mean change; bounds ±6`);
let opk = 0; for (const x of out.channels[0]) opk = Math.max(opk, Math.abs(x));
measure("no clipping", opk < 0.98, +(20 * Math.log10(opk)).toFixed(2), "dBFS", "true peak; bounds < -0.2");
measure("output loudness", levelDb(out.channels) > -30 && levelDb(out.channels) < -12, +levelDb(out.channels).toFixed(1), "dBFS RMS", "whole-file RMS; bounds -30..-12");
measure("engine time", secs < inDur * 2, +secs.toFixed(1), "s", `for ${inDur.toFixed(0)} s of audio in Node; bounds < 2× realtime`);
process.exit(results.every(Boolean) ? 0 : 1);
