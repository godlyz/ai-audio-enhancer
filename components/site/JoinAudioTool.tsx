"use client";

// Browser-based MP3/WAV audio joiner and mixer.
// All decoding, resampling, joining, mixing, WAV encoding and 320 kbps MP3
// encoding run locally in the browser via Web Audio and @breezystack/lamejs;
// no audio file is ever uploaded to a server.

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { encodeMp3, resample } from "@/lib/mp3";
import type { Channels } from "@/lib/enhance";

export const MAX_FILE_BYTES = 200 * 1024 * 1024;
const MAX_TOTAL_SECONDS = 30 * 60;
const DEFAULT_MIX_RATE = 44100;
const MP3_RATES = new Set([32000, 44100, 48000]);
const AUDIO_EXTENSION = /\.(mp3|wav|wave|m4a|mp4|aac|ogg|oga|opus|flac|webm|aiff?|caf)$/i;
const GAP_OPTIONS = [
  { value: 0, label: "0 s (seamless)" },
  { value: 0.5, label: "0.5 s pause" },
  { value: 1, label: "1 s pause" },
  { value: 2, label: "2 s pause" },
] as const;

type Mode = "join" | "mix";
type Phase = "idle" | "loading" | "ready" | "working" | "success" | "error";
type ProgressStage = "decode" | "prepare" | "combine" | "encode";

type LoadedTrack = {
  id: string;
  name: string;
  size: number;
  sampleRate: number;
  duration: number;
  channels: Float32Array[];
  peaks: number[];
};

type RenderedOutput = {
  mode: Mode;
  channels: Channels;
  duration: number;
  trackCount: number;
  mp3Url: string;
  mp3Size: number;
  wavUrl: string;
  wavSize: number;
  mp3Filename: string;
  wavFilename: string;
  headroomDb: number | null;
  peaks: number[];
};

function isAudioFile(file: File): boolean {
  return file.type.startsWith("audio/") || AUDIO_EXTENSION.test(file.name);
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${rest < 10 ? "0" : ""}${rest}`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatGain(gain: number): string {
  if (gain <= 0.001) return "Muted";
  const pct = Math.round(gain * 100);
  const db = 20 * Math.log10(gain);
  const sign = db > 0.05 ? "+" : "";
  return `${pct}% (${sign}${db.toFixed(1)} dB)`;
}

function safeStem(filename: string): string {
  const base = filename.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return base || "audio";
}

function sanitizeSamples(data: Float32Array): Float32Array {
  const copy = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) {
    const sample = data[i];
    copy[i] = Number.isFinite(sample) ? Math.max(-1, Math.min(1, sample)) : 0;
  }
  return copy;
}

function computePeaks(channels: Float32Array[], bars: number): number[] {
  const data = channels[0] ?? new Float32Array(0);
  if (!data.length) return new Array(bars).fill(0.08);
  const windowSize = Math.max(1, Math.floor(data.length / bars));
  const out: number[] = [];
  let loudest = 0;
  const stride = Math.max(1, Math.floor(windowSize / 128));
  for (let bar = 0; bar < bars; bar++) {
    const start = bar * windowSize;
    const end = Math.min(start + windowSize, data.length);
    let peak = 0;
    for (let i = start; i < end; i += stride) {
      const value = Math.abs(data[i] ?? 0);
      if (value > peak) peak = value;
    }
    if (peak > loudest) loudest = peak;
    out.push(peak);
  }
  return out.map((peak) => (loudest > 0 ? peak / loudest : 0));
}

function encodeWav(input: Channels): ArrayBuffer {
  const numChannels = Math.max(1, Math.min(2, input.channels.length));
  const sampleRate = input.sampleRate;
  const numFrames = input.channels[0]?.length ?? 0;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataBytes = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, input.channels[ch]?.[i] ?? 0));
      view.setInt16(offset, sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767), true);
      offset += 2;
    }
  }
  return buffer;
}

async function decodeAudioFile(file: File): Promise<{ sampleRate: number; duration: number; channels: Float32Array[] }> {
  if (typeof window === "undefined") {
    throw new Error("Audio decoding is only available in the browser.");
  }
  const AudioContextClass =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) {
    throw new Error("This browser does not support the Web Audio API needed to decode audio files.");
  }
  const bytes = await file.arrayBuffer();
  const context = new AudioContextClass();
  try {
    const audioBuffer = await context.decodeAudioData(bytes);
    if (!audioBuffer.length || audioBuffer.numberOfChannels < 1) {
      throw new Error(`"${file.name}" contains no playable audio samples.`);
    }
    const count = Math.min(2, audioBuffer.numberOfChannels);
    const channels = Array.from({ length: count }, (_, index) => sanitizeSamples(audioBuffer.getChannelData(index)));
    return {
      sampleRate: audioBuffer.sampleRate,
      duration: audioBuffer.duration,
      channels,
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes("no playable audio")) {
      throw error;
    }
    throw new Error(`Could not decode "${file.name}". Make sure it is a valid MP3 or WAV recording.`);
  } finally {
    void context.close();
  }
}

function chooseTargetRate(tracks: readonly LoadedTrack[]): number {
  if (!tracks.length) return DEFAULT_MIX_RATE;
  const firstRate = tracks[0].sampleRate;
  const allSame = tracks.every((track) => track.sampleRate === firstRate);
  if (allSame && MP3_RATES.has(firstRate)) return firstRate;
  return DEFAULT_MIX_RATE;
}

function prepareTrackChannels(track: LoadedTrack, targetRate: number, targetChannels: number): Float32Array[] {
  const resampled = track.channels.map((channel) => resample(channel, track.sampleRate, targetRate));
  if (targetChannels === 2) {
    if (resampled.length === 1) {
      return [resampled[0], new Float32Array(resampled[0])];
    }
    return [resampled[0], resampled[1]];
  }
  if (resampled.length > 1) {
    const left = resampled[0];
    const right = resampled[1];
    const mono = new Float32Array(left.length);
    for (let i = 0; i < left.length; i++) {
      mono[i] = (left[i] + right[i]) * 0.5;
    }
    return [mono];
  }
  return [resampled[0]];
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function renderJoin(
  tracks: readonly LoadedTrack[],
  gapSeconds: number,
  onProgress: (fraction: number) => void,
  control: { cancelled: boolean },
): Promise<Channels> {
  const targetRate = chooseTargetRate(tracks);
  const targetChannels = tracks.some((track) => track.channels.length > 1) ? 2 : 1;
  const gapSamples = Math.max(0, Math.round(gapSeconds * targetRate));
  const prepared: Float32Array[][] = [];
  let totalFrames = 0;

  for (let i = 0; i < tracks.length; i++) {
    if (control.cancelled) throw new DOMException("Cancelled", "AbortError");
    onProgress((i / tracks.length) * 0.45);
    await yieldFrame();
    const aligned = prepareTrackChannels(tracks[i], targetRate, targetChannels);
    prepared.push(aligned);
    totalFrames += aligned[0]?.length ?? 0;
    if (i < tracks.length - 1) totalFrames += gapSamples;
  }

  if (totalFrames <= 0) {
    throw new Error("The selected files contain no audio to join.");
  }
  if (totalFrames / targetRate > MAX_TOTAL_SECONDS) {
    throw new Error("Combined audio exceeds the 30-minute browser memory limit. Try fewer or shorter files at once.");
  }

  const outChannels = Array.from({ length: targetChannels }, () => new Float32Array(totalFrames));
  let offset = 0;
  for (let i = 0; i < prepared.length; i++) {
    if (control.cancelled) throw new DOMException("Cancelled", "AbortError");
    const trackChannels = prepared[i];
    const length = trackChannels[0]?.length ?? 0;
    for (let ch = 0; ch < targetChannels; ch++) {
      outChannels[ch].set(trackChannels[ch], offset);
    }
    offset += length + (i < prepared.length - 1 ? gapSamples : 0);
    onProgress(0.45 + ((i + 1) / prepared.length) * 0.55);
    await yieldFrame();
  }

  return { sampleRate: targetRate, channels: outChannels };
}

async function renderMix(
  tracks: readonly LoadedTrack[],
  gains: Readonly<Record<string, number>>,
  onProgress: (fraction: number) => void,
  control: { cancelled: boolean },
): Promise<{ channels: Channels; headroomDb: number | null }> {
  const targetRate = chooseTargetRate(tracks);
  const targetChannels = tracks.some((track) => track.channels.length > 1) ? 2 : 1;
  const prepared: { channels: Float32Array[]; gain: number }[] = [];
  let totalFrames = 0;

  for (let i = 0; i < tracks.length; i++) {
    if (control.cancelled) throw new DOMException("Cancelled", "AbortError");
    onProgress((i / tracks.length) * 0.35);
    await yieldFrame();
    const aligned = prepareTrackChannels(tracks[i], targetRate, targetChannels);
    const gain = Math.max(0, Math.min(1.5, gains[tracks[i].id] ?? 1));
    prepared.push({ channels: aligned, gain });
    const len = aligned[0]?.length ?? 0;
    if (len > totalFrames) totalFrames = len;
  }

  if (totalFrames <= 0) {
    throw new Error("The selected files contain no audio to mix.");
  }
  if (totalFrames / targetRate > MAX_TOTAL_SECONDS) {
    throw new Error("Mixed audio exceeds the 30-minute browser memory limit. Try shorter tracks or fewer files at once.");
  }

  const outChannels = Array.from({ length: targetChannels }, () => new Float32Array(totalFrames));
  const chunkSize = Math.max(targetRate * 6, 32768);
  for (let ch = 0; ch < targetChannels; ch++) {
    const dst = outChannels[ch];
    for (let start = 0; start < totalFrames; start += chunkSize) {
      if (control.cancelled) throw new DOMException("Cancelled", "AbortError");
      const end = Math.min(start + chunkSize, totalFrames);
      for (let i = start; i < end; i++) {
        let sum = 0;
        for (let t = 0; t < prepared.length; t++) {
          const gain = prepared[t].gain;
          if (gain <= 0) continue;
          const src = prepared[t].channels[ch];
          if (i < src.length) {
            sum += src[i] * gain;
          }
        }
        dst[i] = sum;
      }
      const doneFraction = (ch * totalFrames + end) / (targetChannels * totalFrames);
      onProgress(0.35 + doneFraction * 0.55);
      await yieldFrame();
    }
  }

  if (control.cancelled) throw new DOMException("Cancelled", "AbortError");
  onProgress(0.95);
  await yieldFrame();

  let maxPeak = 0;
  for (let ch = 0; ch < targetChannels; ch++) {
    const data = outChannels[ch];
    for (let i = 0; i < data.length; i++) {
      const abs = Math.abs(data[i]);
      if (abs > maxPeak) maxPeak = abs;
    }
  }

  let headroomDb: number | null = null;
  if (maxPeak > 0.99) {
    const scale = 0.98 / maxPeak;
    for (let ch = 0; ch < targetChannels; ch++) {
      const data = outChannels[ch];
      for (let i = 0; i < data.length; i++) {
        data[i] *= scale;
      }
    }
    headroomDb = Math.abs(20 * Math.log10(scale));
  }

  onProgress(1);
  return {
    channels: { sampleRate: targetRate, channels: outChannels },
    headroomDb,
  };
}

function Waveform({ values, className }: { values: number[]; className?: string }) {
  const bars = useMemo(() => {
    const width = 100 / Math.max(1, values.length);
    return values.map((value, index) => {
      const height = 0.1 + value * 0.9;
      return (
        <rect
          key={index}
          className="wave-bar"
          x={(index * width).toFixed(3)}
          y={((1 - height) * 50).toFixed(2)}
          width={(width * 0.64).toFixed(3)}
          height={(height * 50).toFixed(2)}
          rx="0.8"
        />
      );
    });
  }, [values]);

  return (
    <svg className={className ? `wave ${className}` : "wave"} viewBox="0 0 100 50" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {bars}
    </svg>
  );
}

export function JoinAudioTool() {
  const [mode, setMode] = useState<Mode>("join");
  const [phase, setPhase] = useState<Phase>("idle");
  const [tracks, setTracks] = useState<LoadedTrack[]>([]);
  const [gains, setGains] = useState<Record<string, number>>({});
  const [gapSeconds, setGapSeconds] = useState<number>(0);
  const [over, setOver] = useState(false);
  const [progress, setProgress] = useState<{ stage: ProgressStage; fraction: number; detail?: string }>({
    stage: "prepare",
    fraction: 0,
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [result, setResult] = useState<RenderedOutput | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const resultBoxRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const jobRef = useRef<{ cancelled: boolean } | null>(null);
  const nextIdRef = useRef(1);
  const resultRef = useRef<RenderedOutput | null>(null);

  const releaseResult = useCallback(() => {
    const previous = resultRef.current;
    resultRef.current = null;
    if (previous) {
      URL.revokeObjectURL(previous.mp3Url);
      URL.revokeObjectURL(previous.wavUrl);
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setResult(null);
    setPlaying(false);
    setCurrentTime(0);
    setAudioDuration(0);
  }, []);

  useEffect(() => {
    return () => {
      if (jobRef.current) jobRef.current.cancelled = true;
      const previous = resultRef.current;
      resultRef.current = null;
      if (previous) {
        URL.revokeObjectURL(previous.mp3Url);
        URL.revokeObjectURL(previous.wavUrl);
      }
    };
  }, []);

  const invalidateOutput = useCallback(() => {
    if (resultRef.current) {
      releaseResult();
      setStatusNotice("Track order or settings changed — render again to update the preview and downloads.");
    }
  }, [releaseResult]);

  const addFiles = useCallback(
    async (incoming: FileList | File[]) => {
      if (phase === "working") return;
      const files = Array.from(incoming);
      if (!files.length) return;

      releaseResult();
      setErrorMessage(null);
      setStatusNotice(null);
      setPhase("loading");
      setProgress({ stage: "decode", fraction: 0, detail: `Decoding 0 of ${files.length} files...` });

      const decoded: LoadedTrack[] = [];
      const errors: string[] = [];

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setProgress({
          stage: "decode",
          fraction: i / files.length,
          detail: `Decoding ${i + 1} of ${files.length}: ${file.name}`,
        });

        if (!isAudioFile(file)) {
          errors.push(`"${file.name}" is not a supported audio file. Add MP3 or WAV files.`);
          continue;
        }
        if (file.size === 0) {
          errors.push(`"${file.name}" is empty.`);
          continue;
        }
        if (file.size > MAX_FILE_BYTES) {
          errors.push(`"${file.name}" exceeds the 200 MB per-file browser limit.`);
          continue;
        }
        try {
          const audio = await decodeAudioFile(file);
          const id = `track-${nextIdRef.current++}`;
          decoded.push({
            id,
            name: file.name,
            size: file.size,
            sampleRate: audio.sampleRate,
            duration: audio.duration,
            channels: audio.channels,
            peaks: computePeaks(audio.channels, 56),
          });
        } catch (error) {
          errors.push(error instanceof Error ? error.message : `Could not decode "${file.name}".`);
        }
      }

      if (decoded.length > 0) {
        setTracks((prev) => [...prev, ...decoded]);
        setGains((prev) => {
          const next = { ...prev };
          for (const track of decoded) {
            next[track.id] = 1;
          }
          return next;
        });
      }

      if (errors.length > 0) {
        setErrorMessage(errors.join(" "));
      }

      setPhase((prev) => (prev === "loading" ? (decoded.length > 0 || tracks.length > 0 ? "ready" : "idle") : prev));
    },
    [phase, releaseResult, tracks.length],
  );

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files;
    event.target.value = "";
    if (picked && picked.length > 0) {
      void addFiles(picked);
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setOver(false);
    if (phase === "working") return;
    const dropped = event.dataTransfer.files;
    if (dropped && dropped.length > 0) {
      void addFiles(dropped);
    }
  };

  const moveTrack = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= tracks.length) return;
    invalidateOutput();
    setTracks((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const removeTrack = (id: string) => {
    invalidateOutput();
    setErrorMessage(null);
    setTracks((prev) => {
      const next = prev.filter((track) => track.id !== id);
      if (next.length === 0) {
        setPhase("idle");
        setStatusNotice(null);
      }
      return next;
    });
    setGains((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const updateGain = (id: string, value: number) => {
    invalidateOutput();
    setGains((prev) => ({ ...prev, [id]: value }));
  };

  const resetAllGains = () => {
    invalidateOutput();
    setGains((prev) => {
      const next: Record<string, number> = {};
      for (const track of tracks) {
        next[track.id] = 1;
      }
      return next;
    });
  };

  const switchMode = (nextMode: Mode) => {
    if (nextMode === mode || phase === "working") return;
    setMode(nextMode);
    setErrorMessage(null);
    if (resultRef.current) {
      releaseResult();
      setStatusNotice(`Switched to ${nextMode === "join" ? "Join" : "Mix"} mode — render again to build the ${nextMode === "join" ? "joined" : "mixed"} file.`);
    }
  };

  const clearAll = () => {
    if (jobRef.current) jobRef.current.cancelled = true;
    releaseResult();
    setTracks([]);
    setGains({});
    setErrorMessage(null);
    setStatusNotice(null);
    setPhase("idle");
  };

  const cancelRender = () => {
    if (jobRef.current) {
      jobRef.current.cancelled = true;
      jobRef.current = null;
    }
    setPhase(tracks.length > 0 ? "ready" : "idle");
    setStatusNotice("Render cancelled.");
  };

  const runCombine = useCallback(async () => {
    if (tracks.length < 2 || phase === "working" || phase === "loading") return;

    releaseResult();
    setErrorMessage(null);
    setStatusNotice(null);

    const control = { cancelled: false };
    jobRef.current = control;
    setPhase("working");
    setProgress({
      stage: "prepare",
      fraction: 0,
      detail: mode === "join" ? "Aligning tracks for sequential join..." : "Aligning tracks for multi-track mix...",
    });

    try {
      let outputChannels: Channels;
      let headroomDb: number | null = null;

      if (mode === "join") {
        outputChannels = await renderJoin(
          tracks,
          gapSeconds,
          (fraction) => setProgress({ stage: "combine", fraction: fraction * 0.7 }),
          control,
        );
      } else {
        const mixed = await renderMix(
          tracks,
          gains,
          (fraction) => setProgress({ stage: "combine", fraction: fraction * 0.7 }),
          control,
        );
        outputChannels = mixed.channels;
        headroomDb = mixed.headroomDb;
      }

      if (control.cancelled) return;

      setProgress({ stage: "encode", fraction: 0.7 });
      const mp3Buffer = await encodeMp3(
        outputChannels,
        (fraction) => setProgress({ stage: "encode", fraction: 0.7 + fraction * 0.3 }),
        control,
      );
      if (control.cancelled) return;

      const wavBuffer = encodeWav(outputChannels);
      const mp3Blob = new Blob([mp3Buffer], { type: "audio/mpeg" });
      const wavBlob = new Blob([wavBuffer], { type: "audio/wav" });
      const mp3Url = URL.createObjectURL(mp3Blob);
      const wavUrl = URL.createObjectURL(wavBlob);

      const stem = safeStem(tracks[0]?.name ?? "audio");
      const suffix = mode === "join" ? "joined" : "mixed";
      const duration = (outputChannels.channels[0]?.length ?? 0) / Math.max(1, outputChannels.sampleRate);
      const nextResult: RenderedOutput = {
        mode,
        channels: outputChannels,
        duration,
        trackCount: tracks.length,
        mp3Url,
        mp3Size: mp3Buffer.byteLength,
        wavUrl,
        wavSize: wavBuffer.byteLength,
        mp3Filename: `${stem}-${suffix}.mp3`,
        wavFilename: `${stem}-${suffix}.wav`,
        headroomDb,
        peaks: computePeaks(outputChannels.channels, 96),
      };

      resultRef.current = nextResult;
      setResult(nextResult);
      setAudioDuration(duration);
      setCurrentTime(0);
      setPlaying(false);
      setPhase("success");
      window.requestAnimationFrame(() => {
        resultBoxRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
    } catch (error) {
      if (control.cancelled || (error instanceof DOMException && error.name === "AbortError")) {
        setPhase(tracks.length > 0 ? "ready" : "idle");
        return;
      }
      setErrorMessage(error instanceof Error ? error.message : "Could not render the combined audio file in this browser.");
      setPhase("error");
    } finally {
      if (jobRef.current === control) jobRef.current = null;
    }
  }, [gapSeconds, gains, mode, phase, releaseResult, tracks]);

  const togglePlayback = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => setPlaying(false));
    } else {
      el.pause();
    }
  };

  const handleSeek = (event: ChangeEvent<HTMLInputElement>) => {
    const value = Number(event.target.value);
    setCurrentTime(value);
    if (audioRef.current) {
      audioRef.current.currentTime = value;
    }
  };

  const estimatedSeconds = useMemo(() => {
    if (!tracks.length) return 0;
    if (mode === "join") {
      const sum = tracks.reduce((acc, track) => acc + track.duration, 0);
      return sum + gapSeconds * Math.max(0, tracks.length - 1);
    }
    return tracks.reduce((max, track) => Math.max(max, track.duration), 0);
  }, [gapSeconds, mode, tracks]);

  const canCombine = tracks.length >= 2 && phase !== "working" && phase !== "loading";
  const hasCustomGain = tracks.some((track) => Math.abs((gains[track.id] ?? 1) - 1) > 0.005);
  const effectiveDuration = result ? (audioDuration > 0 ? audioDuration : result.duration) : 0;
  const progressPercent = Math.max(4, Math.min(100, Math.round(progress.fraction * 100)));

  const stageHeading = {
    decode: "Decoding audio files locally",
    prepare: mode === "join" ? "Preparing tracks for sequential join" : "Preparing tracks for multi-track mix",
    combine: mode === "join" ? "Joining tracks in sequence" : "Mixing tracks and checking headroom",
    encode: "Encoding 320 kbps MP3 locally",
  }[progress.stage];

  const outputState =
    phase === "success"
      ? "success"
      : phase === "working"
        ? "working"
        : phase === "loading"
          ? "working"
          : phase === "error"
            ? "error"
            : tracks.length > 0
              ? "ready"
              : "empty";

  return (
    <section
      aria-label="Join or mix MP3 audio online"
      className="ae-tool ss-tool"
      data-capability="join-mix-audio"
      data-operation="tool-spec"
      data-state={phase}
    >
      <div className="ss-tool-body ae-body grid grid-cols-1 lg:grid-cols-2 gap-6 p-4 sm:p-6">
        <div
          className="ss-tool-part ae-input flex flex-col gap-4 min-w-0"
          onDragOver={(event) => {
            event.preventDefault();
            if (phase !== "working") setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          <div role="group" aria-label="Choose join or mix mode" className="flex flex-wrap gap-2">
            <button
              type="button"
              className="ss-secondary flex-1 min-w-[140px] px-3 py-2 text-left cursor-pointer"
              aria-pressed={mode === "join"}
              disabled={phase === "working"}
              onClick={() => switchMode("join")}
            >
              <span className="block font-semibold text-sm">Join (end-to-end)</span>
              <span className="block text-xs opacity-85">Append clips in order</span>
            </button>
            <button
              type="button"
              className="ss-secondary flex-1 min-w-[140px] px-3 py-2 text-left cursor-pointer"
              aria-pressed={mode === "mix"}
              disabled={phase === "working"}
              onClick={() => switchMode("mix")}
            >
              <span className="block font-semibold text-sm">Mix (layer tracks)</span>
              <span className="block text-xs opacity-85">Play together with volume control</span>
            </button>
          </div>

          <div className={`ss-drop ae-drop p-5 text-center ${over ? "is-over" : ""}`}>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="audio/*,.mp3,.wav,.wave,.m4a,.aac,.ogg,.flac"
              data-tool-input="files"
              aria-label="Choose two or more MP3 or WAV audio files"
              className="sr-only"
              disabled={phase === "working"}
              onChange={onFileChange}
            />
            <div className="flex flex-col items-center gap-2">
              <svg
                width="28"
                height="28"
                viewBox="0 0 28 28"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M14 18V5m0 0-5 5m5-5 5 5" />
                <path d="M5 17v3.5A2.5 2.5 0 0 0 7.5 23h13a2.5 2.5 0 0 0 2.5-2.5V17" />
              </svg>
              <strong className="text-base">
                {tracks.length > 0 ? "Drop more MP3 or WAV files to add" : "Drop 2 or more MP3 or WAV files here"}
              </strong>
              <span className="text-sm opacity-85">
                Select multiple clips at once or add them one by one. MP3 and WAV files can be combined even with different sample rates.
              </span>
              <button
                type="button"
                className="ss-choose mt-2 px-5 font-medium cursor-pointer"
                disabled={phase === "working"}
                onClick={() => fileInputRef.current?.click()}
              >
                {tracks.length > 0 ? "Add more audio files" : "Choose MP3 / WAV files"}
              </button>
            </div>
          </div>

          {tracks.length > 0 ? (
            <div className="flex flex-col gap-3" data-tool-track-list="">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <strong>
                  {tracks.length} {tracks.length === 1 ? "file" : "files"} loaded ·{" "}
                  {mode === "join" ? `Combined length ${formatClock(estimatedSeconds)}` : `Mix length ${formatClock(estimatedSeconds)}`}
                </strong>
                <button
                  type="button"
                  className="ae-link"
                  disabled={phase === "working"}
                  onClick={clearAll}
                >
                  Clear all
                </button>
              </div>

              <ol className="list-none m-0 p-0 flex flex-col gap-3">
                {tracks.map((track, index) => {
                  const trackGain = gains[track.id] ?? 1;
                  const channelLabel = track.channels.length > 1 ? "Stereo" : "Mono";
                  return (
                    <li
                      key={track.id}
                      className="card p-3 flex flex-col gap-2"
                      style={{ border: "1px solid var(--line)" }}
                      data-track-item={index + 1}
                    >
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="inline-flex items-center justify-center shrink-0 w-6 h-6 rounded-full text-xs font-semibold"
                            style={{ background: "var(--surface-alt)", color: "var(--ink)" }}
                            aria-hidden="true"
                          >
                            {index + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="ae-file-name font-medium text-sm truncate" title={track.name}>
                              {track.name}
                            </div>
                            <div className="ae-file-meta text-xs">
                              {formatClock(track.duration)} · {(track.sampleRate / 1000).toFixed(1)} kHz · {channelLabel} · {formatBytes(track.size)}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="ae-link shrink-0 text-xs"
                          aria-label={`Remove ${track.name}`}
                          disabled={phase === "working"}
                          onClick={() => removeTrack(track.id)}
                        >
                          Remove
                        </button>
                      </div>

                      <Waveform values={track.peaks} className="wave-original" />

                      {mode === "join" ? (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            className="ss-secondary px-3 text-xs cursor-pointer"
                            style={{ minHeight: "36px" }}
                            disabled={index === 0 || phase === "working"}
                            aria-label={`Move ${track.name} up to position ${index}`}
                            onClick={() => moveTrack(index, -1)}
                          >
                            Move up
                          </button>
                          <button
                            type="button"
                            className="ss-secondary px-3 text-xs cursor-pointer"
                            style={{ minHeight: "36px" }}
                            disabled={index === tracks.length - 1 || phase === "working"}
                            aria-label={`Move ${track.name} down to position ${index + 2}`}
                            onClick={() => moveTrack(index, 1)}
                          >
                            Move down
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-1 pt-1">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <label htmlFor={`track-gain-${track.id}`} className="font-medium">
                              Track volume: {formatGain(trackGain)}
                            </label>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                className="ae-link text-xs"
                                disabled={phase === "working"}
                                onClick={() => updateGain(track.id, 1)}
                              >
                                Voice (100%)
                              </button>
                              <button
                                type="button"
                                className="ae-link text-xs"
                                disabled={phase === "working"}
                                onClick={() => updateGain(track.id, 0.25)}
                              >
                                Music bed (25%)
                              </button>
                            </div>
                          </div>
                          <input
                            id={`track-gain-${track.id}`}
                            type="range"
                            min="0"
                            max="1.5"
                            step="0.01"
                            value={trackGain}
                            disabled={phase === "working"}
                            aria-label={`Volume for ${track.name}`}
                            onChange={(event) => updateGain(track.id, Number(event.target.value))}
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>

              {mode === "join" ? (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label htmlFor="join-gap" className="text-sm font-medium">
                    Silence gap between joined tracks
                  </label>
                  <select
                    id="join-gap"
                    className="px-3 text-sm"
                    value={gapSeconds}
                    disabled={phase === "working"}
                    onChange={(event) => {
                      invalidateOutput();
                      setGapSeconds(Number(event.target.value));
                    }}
                  >
                    {GAP_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
                  <span>Tip: pull background music down to 20–35% so voice stays clear and upfront.</span>
                  {hasCustomGain ? (
                    <button
                      type="button"
                      className="ae-link text-xs"
                      disabled={phase === "working"}
                      onClick={resetAllGains}
                    >
                      Reset volumes
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}

          <div className="flex flex-col gap-2 pt-1">
            {phase === "working" ? (
              <button
                type="button"
                className="ss-secondary w-full px-4 font-medium cursor-pointer"
                onClick={cancelRender}
              >
                Cancel
              </button>
            ) : (
              <button
                type="button"
                className="ss-primary w-full px-4 font-semibold cursor-pointer"
                data-jtbd-action=""
                data-tool-primary=""
                data-tool-action="primary"
                aria-disabled={!canCombine}
                onClick={() => {
                  if (canCombine) {
                    void runCombine();
                  } else {
                    fileInputRef.current?.click();
                  }
                }}
              >
                {tracks.length < 2
                  ? mode === "join"
                    ? "Join MP3 files"
                    : "Mix MP3 tracks"
                  : mode === "join"
                    ? `Join ${tracks.length} files into MP3`
                    : `Mix ${tracks.length} tracks into MP3`}
              </button>
            )}
            {tracks.length === 1 && phase !== "working" ? (
              <p className="ae-note text-xs m-0 text-center">
                Add at least one more MP3 or WAV file to {mode === "join" ? "join" : "mix"}.
              </p>
            ) : null}
          </div>

          <p className="ae-privacy text-xs m-0">
            Processed locally in your browser — your audio files are never uploaded and no sign-up is required.
          </p>
        </div>

        <div
          ref={resultBoxRef}
          className="ss-tool-part ae-output flex flex-col justify-between gap-4 min-w-0"
          data-tool-output=""
          data-state={outputState}
          aria-live="polite"
        >
          {errorMessage ? (
            <div className="ae-message ae-message-error" role="alert">
              <p className="m-0">{errorMessage}</p>
            </div>
          ) : null}

          {statusNotice ? (
            <p className="ae-note text-sm m-0" role="status">
              {statusNotice}
            </p>
          ) : null}

          {phase === "loading" || phase === "working" ? (
            <div className="ae-working card p-5 flex flex-col gap-3">
              <p className="ae-working-title font-medium m-0">{stageHeading}</p>
              <div
                className="progress w-full overflow-hidden"
                role="progressbar"
                aria-label={stageHeading}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPercent}
                aria-valuetext={progress.detail || stageHeading}
              >
                <span style={{ width: `${progressPercent}%` }} />
              </div>
              <p className="ae-stage flex items-center justify-between text-xs m-0">
                <span>{progress.detail || stageHeading}</span>
                <span>{progressPercent}%</span>
              </p>
            </div>
          ) : null}

          {phase === "success" && result ? (
            <div className="ae-result card p-5 flex flex-col gap-4" data-tool-output-ready="">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="ae-result-title font-semibold text-lg m-0">
                  {result.mode === "join" ? "Joined MP3 ready" : "Mixed MP3 ready"}
                </p>
                <span className="text-xs opacity-80">
                  {result.trackCount} {result.trackCount === 1 ? "track" : "tracks"} · {formatClock(result.duration)} · {(result.channels.sampleRate / 1000).toFixed(1)} kHz ·{" "}
                  {result.channels.channels.length > 1 ? "Stereo" : "Mono"}
                </span>
              </div>

              <div className="ae-wave-wrap">
                <Waveform values={result.peaks} />
              </div>

              <div className="ae-player flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className="ss-secondary px-4 inline-flex items-center gap-2 font-medium cursor-pointer"
                  onClick={togglePlayback}
                  aria-label={playing ? "Pause preview" : "Play preview"}
                  data-playing={playing ? "" : undefined}
                >
                  {playing ? (
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                      <rect x="3" y="2.5" width="3.6" height="11" rx="1" />
                      <rect x="9.4" y="2.5" width="3.6" height="11" rx="1" />
                    </svg>
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                      <path d="M4 2.8v10.4a.8.8 0 0 0 1.2.7l8.4-5.2a.8.8 0 0 0 0-1.4L5.2 2.1A.8.8 0 0 0 4 2.8Z" />
                    </svg>
                  )}
                  <span>{playing ? "Pause" : "Preview"}</span>
                </button>
                <label htmlFor="join-preview-seek" className="sr-only">
                  Seek combined audio preview
                </label>
                <input
                  id="join-preview-seek"
                  className="ae-seek flex-1 min-w-[140px]"
                  type="range"
                  min="0"
                  max={Math.max(0.1, effectiveDuration)}
                  step="0.01"
                  value={Math.min(currentTime, Math.max(0.1, effectiveDuration))}
                  onChange={handleSeek}
                />
                <output className="ae-time text-xs font-medium" htmlFor="join-preview-seek">
                  {formatClock(currentTime)} / {formatClock(effectiveDuration)}
                </output>
              </div>

              {result.headroomDb !== null ? (
                <p className="ae-note text-xs m-0">
                  Combined peaks were lowered by {result.headroomDb.toFixed(1)} dB automatically to prevent clipping.
                </p>
              ) : null}

              <div className="ae-download-row flex flex-wrap items-center gap-3 pt-1">
                <a
                  className="ae-download ss-primary inline-flex items-center justify-center px-4 font-semibold no-underline"
                  style={{ minHeight: "48px", borderRadius: "10px" }}
                  href={result.mp3Url}
                  download={result.mp3Filename}
                  data-export="mp3"
                >
                  Download MP3 ({formatBytes(result.mp3Size)})
                </a>
                <a
                  className="ss-secondary inline-flex items-center justify-center px-4 text-sm font-medium no-underline"
                  href={result.wavUrl}
                  download={result.wavFilename}
                  data-export="wav"
                >
                  Download WAV ({formatBytes(result.wavSize)})
                </a>
              </div>
              <p className="ae-format text-xs m-0">
                MP3 exported at 320 kbps · WAV exported as 16-bit PCM · Original source files stay untouched on your device.
              </p>
            </div>
          ) : null}

          {phase !== "success" && phase !== "working" && phase !== "loading" ? (
            <div className="card p-5 flex flex-col gap-3 text-sm">
              <p className="font-semibold text-base m-0">
                {mode === "join" ? "How Join mode works" : "How Mix mode works"}
              </p>
              {mode === "join" ? (
                <ol className="m-0 pl-5 flex flex-col gap-2">
                  <li>Add two or more MP3 or WAV files from your device.</li>
                  <li>Move tracks up or down until the playback sequence is right, and pick an optional silence gap.</li>
                  <li>Click <strong>Join files into MP3</strong> to render locally, preview the splice points, and download MP3 or WAV.</li>
                </ol>
              ) : (
                <ol className="m-0 pl-5 flex flex-col gap-2">
                  <li>Add two or more MP3 or WAV tracks — for example, voice narration and a background music bed.</li>
                  <li>Adjust each track’s volume slider (try 25% for background music under speech).</li>
                  <li>Click <strong>Mix tracks into MP3</strong> to balance peaks cleanly, preview the overlay, and download MP3 or WAV.</li>
                </ol>
              )}
              <p className="ae-note text-xs m-0 pt-1">
                Need to remove fan hum or room echo from a voice track before mixing music underneath? Clean the voice first on{" "}
                <a className="quiet" href="/">
                  AI Audio Enhancer
                </a>
                ,{" "}
                <a className="quiet" href="/remove-background-noise-from-audio/">
                  background noise removal
                </a>{" "}
                or{" "}
                <a className="quiet" href="/remove-echo-from-audio/">
                  echo removal
                </a>
                .
              </p>
            </div>
          ) : null}

          {result ? (
            <audio
              ref={audioRef}
              src={result.mp3Url}
              preload="metadata"
              onLoadedMetadata={(event) => {
                const duration = event.currentTarget.duration;
                if (Number.isFinite(duration) && duration > 0) setAudioDuration(duration);
              }}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => setPlaying(false)}
              onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
            />
          ) : null}
        </div>
      </div>
    </section>
  );
}
