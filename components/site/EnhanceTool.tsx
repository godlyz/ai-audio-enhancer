"use client";

// The enhancer itself: one frame, one path. A visitor drops a recording, sets
// two settings that change the result, presses the one primary button, and
// hears the original against the cleaned file where the input already was.
// Everything runs in this page: the engine (lib/enhance.ts) and the MP3
// encoder (lib/mp3.ts) are plain code, so no model or audio is downloaded or
// uploaded after a file is picked.

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { SiteEvents } from "@/components/SiteEvents";
import { Dropzone, Fields, Field, PrimaryAction } from "@/components/Layout";
import { enhance, readWav, wavBlob, durationSeconds, levelDb, type Channels, type Progress } from "@/lib/enhance";
import { encodeMp3 } from "@/lib/mp3";
import { formatMessage, type UiStrings } from "@/lib/ui-strings";

export const MAX_BYTES = 200 * 1024 * 1024;
const AUDIO_EXTENSION = /\.(wav|wave|mp3|m4a|mp4|aac|ogg|oga|opus|flac|webm|aiff?|caf)$/i;

type Phase = "idle" | "ready" | "working" | "success" | "error";
type ErrorCode = "unsupported_format" | "unreadable" | "too_large" | "cancelled" | "encoding" | "unknown";

function isAudioFile(file: File): boolean {
  return file.type.startsWith("audio/") || AUDIO_EXTENSION.test(file.name);
}

async function decodeInBrowser(bytes: ArrayBuffer): Promise<Channels | null> {
  const AudioContextClass = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) return null;
  const context = new AudioContextClass();
  try {
    const buffer = await context.decodeAudioData(bytes);
    const count = Math.min(2, buffer.numberOfChannels);
    return { sampleRate: buffer.sampleRate, channels: Array.from({ length: count }, (_, index) => buffer.getChannelData(index)) };
  } catch {
    return null;
  } finally {
    void context.close();
  }
}

function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${rest < 10 ? "0" : ""}${rest}`;
}

/** The loudest 1/140th of every window, as a share of the loudest window: the bars of the waveform. */
function peaks(channels: Float32Array[], bars: number): number[] {
  const data = channels[0] ?? new Float32Array(0);
  if (!data.length) return [];
  const window = Math.max(1, Math.floor(data.length / bars));
  const out: number[] = [];
  let loudest = 0;
  for (let bar = 0; bar < bars; bar++) {
    const start = bar * window;
    let peak = 0;
    for (let i = start; i < Math.min(start + window, data.length); i += 4) {
      const value = Math.abs(data[i] ?? 0);
      if (value > peak) peak = value;
    }
    if (peak > loudest) loudest = peak;
    out.push(peak);
  }
  return out.map((peak) => (loudest ? peak / loudest : 0));
}

function Waveform({ values, className }: { values: number[]; className?: string }) {
  const bars = useMemo(() => {
    const width = 100 / Math.max(1, values.length);
    return values.map((value, index) => {
      const height = 0.12 + value * 0.88;
      return <rect key={index} x={(index * width).toFixed(3)} y={((1 - height) * 50).toFixed(2)} width={(width * 0.62).toFixed(3)} height={(height * 50).toFixed(2)} rx="0.9" />;
    });
  }, [values]);
  return (
    <svg className={className} viewBox="0 0 100 50" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {bars}
    </svg>
  );
}

export function EnhanceTool({ t }: { t: UiStrings }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [errorCode, setErrorCode] = useState<ErrorCode | undefined>();
  const [over, setOver] = useState(false);
  const [file, setFile] = useState<{ name: string; channels: Channels } | null>(null);
  const [noise, setNoise] = useState(6);
  const [brightness, setBrightness] = useState(6);
  const [progress, setProgress] = useState<Progress>({ stage: "noise", fraction: 0 });
  const [result, setResult] = useState<{ channels: Channels; before: number; after: number; short: boolean; trimmed: boolean } | null>(null);
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [cleanedUrl, setCleanedUrl] = useState<string | null>(null);
  const [active, setActive] = useState<"original" | "enhanced">("enhanced");
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const resultBox = useRef<HTMLDivElement>(null);
  const FREE_SECONDS = 20 * 60;
  const job = useRef<{ cancelled: boolean } | null>(null);
  const originalAudio = useRef<HTMLAudioElement>(null);
  const enhancedAudio = useRef<HTMLAudioElement>(null);
  const limitLabel = "200 MB";

  const stageLabel = {
    noise: t.stageNoise,
    brightness: t.stageBrightness,
    encode: t.stageEncode,
    measure: t.stageMeasure,
  }[progress.stage];

  const releaseResult = useCallback(() => {
    setResult(null);
    setCleanedUrl((url) => {
      if (url) URL.revokeObjectURL(url);
      return null;
    });
    setPlaying(false);
    setTime(0);
  }, []);

  const releaseFile = useCallback(() => {
    setOriginalUrl((url) => {
      if (url) URL.revokeObjectURL(url);
      return null;
    });
    setFile(null);
  }, []);

  useEffect(() => () => {
    job.current && (job.current.cancelled = true);
  }, []);

  const fail = useCallback((code: ErrorCode) => {
    setPhase("error");
    setErrorCode(code);
    setPlaying(false);
  }, []);

  const accept = useCallback(async (picked: File) => {
    job.current && (job.current.cancelled = true);
    releaseResult();
    setErrorCode(undefined);
    if (!isAudioFile(picked)) {
      fail("unsupported_format");
      return;
    }
    if (picked.size > MAX_BYTES) {
      fail("too_large");
      return;
    }
    setPhase("working");
    setProgress({ stage: "noise", fraction: 0.05 });
    try {
      const bytes = await picked.arrayBuffer();
      const isWav = /\.wav|wave$/i.test(picked.name) || picked.type === "audio/wav" || picked.type === "audio/x-wav";
      let channels = isWav ? readWav(bytes) : null;
      if (!channels) channels = await decodeInBrowser(bytes);
      if (!channels) {
        fail("unreadable");
        return;
      }
      releaseFile();
      setFile({ name: picked.name, channels });
      setOriginalUrl(URL.createObjectURL(new Blob([wavBlob(channels)], { type: "audio/wav" })));
      setActive("enhanced");
      setPhase("ready");
    } catch {
      fail("unknown");
    }
  }, [fail, releaseFile, releaseResult]);

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0];
    event.target.value = "";
    if (picked) void accept(picked);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setOver(false);
    const picked = event.dataTransfer.files?.[0];
    if (picked) void accept(picked);
  };

  const run = useCallback(async () => {
    if (!file || phase === "working") return;
    releaseResult();
    const control = { cancelled: false };
    job.current = control;
    setPhase("working");
    setErrorCode(undefined);
    setProgress({ stage: "noise", fraction: 0 });
    try {
      const limit = file.channels.sampleRate * FREE_SECONDS;
      const trimmed = file.channels.channels.some((c) => c.length > limit);
      const source: Channels = trimmed
        ? { sampleRate: file.channels.sampleRate, channels: file.channels.channels.map((c) => c.subarray(0, limit)) }
        : file.channels;
      const before = levelDb(source.channels);
      const cleaned = await enhance(source, { noiseReduction: noise, brightness }, setProgress, control);
      if (control.cancelled) return;
      const mp3 = await encodeMp3(cleaned, (fraction) => setProgress({ stage: "encode", fraction }), control);
      if (control.cancelled) return;
      const after = levelDb(cleaned.channels);
      const short = durationSeconds(file.channels) < 1;
      setResult({ channels: cleaned, before, after, short, trimmed });
      setCleanedUrl(URL.createObjectURL(new Blob([mp3], { type: "audio/mpeg" })));
      setPhase("success");
      window.requestAnimationFrame(() => resultBox.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    } catch (error) {
      if (control.cancelled || (error instanceof DOMException && error.name === "AbortError")) {
        setPhase(file ? "ready" : "idle");
        setErrorCode("cancelled");
        return;
      }
      console.error("enhance failed", error);
      fail("encoding");
    } finally {
      if (job.current === control) job.current = null;
    }
  }, [file, noise, brightness, phase, releaseResult, fail]);

  const cancel = () => {
    if (job.current) job.current.cancelled = true;
    setPhase(file ? "ready" : "idle");
    setErrorCode("cancelled");
  };

  const clear = () => {
    job.current && (job.current.cancelled = true);
    releaseResult();
    releaseFile();
    setErrorCode(undefined);
    setPhase("idle");
  };

  const playClip = (clip: "original" | "enhanced") => {
    const element = clip === "original" ? originalAudio.current : enhancedAudio.current;
    const other = clip === "original" ? enhancedAudio.current : originalAudio.current;
    if (!element) return;
    setActive(clip);
    if (other && !other.paused) other.pause();
    const position = time;
    if (Math.abs(element.currentTime - position) > 0.05 && position < element.duration) element.currentTime = position;
    void element.play().catch(() => setPlaying(false));
  };

  const toggle = () => {
    const element = active === "original" ? originalAudio.current : enhancedAudio.current;
    if (!element) return;
    if (element.paused) playClip(active);
    else element.pause();
  };

  const seek = (event: ChangeEvent<HTMLInputElement>) => {
    const element = active === "original" ? originalAudio.current : enhancedAudio.current;
    const value = Number(event.target.value);
    setTime(value);
    if (element) element.currentTime = value;
  };

  const errorText = errorCode
    ? {
        unsupported_format: t.errorNotAudio,
        unreadable: t.errorDecode,
        too_large: formatMessage(t.errorTooLarge, { limit: limitLabel }),
        cancelled: t.errorCancelled,
        encoding: t.errorEncoding,
        unknown: t.errorUnknown,
      }[errorCode]
    : "";

  const seconds = file ? durationSeconds(file.channels) : 0;
  const name = file?.name ?? "";
  const stem = name.replace(/\.[^.]+$/, "") || "recording";
  const ready = Boolean(file) && phase !== "working";
  const shown = active === "original" ? file?.channels : result?.channels;
  const wave = useMemo(() => peaks(shown?.channels ?? [], 96), [shown]);
  const canCompare = Boolean(result && originalUrl && cleanedUrl);
  const activeDuration = active === "original" ? seconds : result ? durationSeconds(result.channels) : 0;

  return (
    <section
      id="tool"
      aria-label={t.toolLabel}
      className="ae-tool ss-tool"
      data-capability="enhance-speech"
      data-operation="tool-spec"
      data-state={phase}
      data-error={phase === "error" ? errorCode : undefined}
    >
      <SiteEvents />
      <div className="ss-tool-body ae-body" data-split="">
        <div className="ss-tool-part ae-input" onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
          <Dropzone
            className="ae-drop"
            over={over}
            file={
              <input ref={fileInput} type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac" data-tool-input="file" aria-label={t.chooseFile} onChange={onPick} />
            }
            choose={file ? t.replaceFile : t.chooseFile}
          >
            <button
              type="button"
              className="ae-drop-open"
              onClick={() => fileInput.current?.click()}
            >
              <svg className="ae-drop-icon" width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M14 18V5m0 0-5 5m5-5 5 5" /><path d="M5 17v3.5A2.5 2.5 0 0 0 7.5 23h13a2.5 2.5 0 0 0 2.5-2.5V17" />
              </svg>
              <strong>{t.dropTitle}</strong>
              <span>{t.dropBody} {t.dropHint}</span>
            </button>
          </Dropzone>
          {file ? (
            <div className="ae-file" data-tool-output-file>
              <span className="ae-file-name" title={name}>{name}</span>
              <span className="ae-file-meta">{clock(seconds)} · {file.channels.sampleRate / 1000} kHz</span>
              <button type="button" className="ae-link" onClick={clear}>{t.removeFile}</button>
            </div>
          ) : null}
          <details className="ae-more ae-settings" data-tool-options="">
            <summary>{t.moreOptions}</summary>
          <Fields columns={2} className="ae-settings-fields">
            <Field label={t.noiseReduction} htmlFor="ae-noise" value={`${noise} dB`}>
              <input id="ae-noise" type="range" min="0" max="20" step="1" value={noise} data-tool-input="noise-reduction" aria-describedby="ae-noise-help" onChange={(event) => setNoise(Number(event.target.value))} />
            </Field>
            <Field label={t.voiceBrightness} htmlFor="ae-bright" value={`${brightness} dB`}>
              <input id="ae-bright" type="range" min="0" max="12" step="1" value={brightness} data-tool-input="voice-brightness" aria-describedby="ae-bright-help" onChange={(event) => setBrightness(Number(event.target.value))} />
            </Field>
          </Fields>
          <div className="ae-help" id="ae-noise-help">{t.noiseHelp}</div>
          <div className="ae-help" id="ae-bright-help">{t.brightnessHelp}</div>
          </details>
          {phase === "working" ? (
            <PrimaryAction className="ae-secondary" onClick={cancel}>{t.cancel}</PrimaryAction>
          ) : phase === "error" ? (
            <PrimaryAction data-jtbd-action="" data-tool-primary="" data-tool-action="primary" onClick={() => (file ? void run() : fileInput.current?.click())}>{file ? t.retry : t.chooseFile}</PrimaryAction>
          ) : (
            <PrimaryAction data-jtbd-action="" data-tool-primary="" data-tool-action="primary" aria-disabled={!ready} onClick={() => { if (ready) void run(); else fileInput.current?.click(); }} hint={ready ? undefined : t.addFileFirst}>
              {t.enhance}
            </PrimaryAction>
          )}
          <p className="ae-privacy">{t.privacyNote}</p>
        </div>

        <div className="ss-tool-part ae-output" ref={resultBox} data-tool-output="" data-state={phase === "success" ? "success" : phase === "working" ? "working" : phase === "error" ? "error" : file ? "ready" : "empty"} aria-live="polite">
          {phase === "error" ? (
            <div className="ae-message ae-message-error" role="alert">
              <p>{errorText}</p>
            </div>
          ) : null}
          {errorCode === "cancelled" && phase !== "error" ? <p className="ae-note" role="status">{errorText}</p> : null}
          {phase === "working" ? (
            <div className="ae-working">
              <p className="ae-working-title">{t.outputWorking}</p>
              <div className="ae-progress" role="progressbar" aria-label={t.outputWorking} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.fraction * 100)} aria-valuetext={stageLabel}>
                <span className="ae-progress-fill" style={{ width: `${Math.max(3, Math.round(progress.fraction * 100))}%` }} />
              </div>
              <p className="ae-stage"><span>{stageLabel}</span><span>{Math.round(progress.fraction * 100)}%</span></p>
            </div>
          ) : null}
          {phase === "ready" && file ? (
            <div className="ae-ready">
              <p className="ae-ready-title">{t.original}</p>
              <Waveform values={wave} className="ae-wave" />
              <p className="ae-note">{t.outputReady}</p>
            </div>
          ) : null}
          {phase === "success" && result ? (
            <div className="ae-result">
              <p className="ae-result-title">{t.resultTitle}</p>
              <div className="ae-compare" data-compare="active">
                <div className="ae-clips" role="group" aria-label={t.resultTitle}>
                  <button type="button" className="ae-clip" data-clip="original" aria-pressed={playing && active === "original"} onClick={() => playClip("original")}>{t.original}</button>
                  <button type="button" className="ae-clip" data-clip="enhanced" aria-pressed={playing && active === "enhanced"} onClick={() => playClip("enhanced")}>{t.resultTitle}</button>
                </div>
                <div className="ae-wave-wrap" data-clip-active={active}>
                  <Waveform values={wave} className="ae-wave" />
                </div>
                <div className="ae-player">
                  <button type="button" className="ae-play" onClick={toggle} aria-label={playing ? t.pause : t.play} data-playing={playing ? "" : undefined}>
                    {playing ? (
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="3" y="2.5" width="3.6" height="11" rx="1" /><rect x="9.4" y="2.5" width="3.6" height="11" rx="1" /></svg>
                    ) : (
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.8v10.4a.8.8 0 0 0 1.2.7l8.4-5.2a.8.8 0 0 0 0-1.4L5.2 2.1A.8.8 0 0 0 4 2.8Z" /></svg>
                    )}
                    <span>{playing ? t.pause : t.play}</span>
                  </button>
                  <input className="ae-seek" type="range" min="0" max={Math.max(0.1, activeDuration)} step="0.01" value={Math.min(time, activeDuration)} aria-label={t.seek} onChange={seek} />
                  <output className="ae-time" htmlFor="ae-seek">{clock(time)} / {clock(activeDuration)}</output>
                </div>
                {result.short ? <p className="ae-note">{t.emptyFile}</p> : null}
                {result.trimmed ? <p className="ae-note">{t.freeTrimNote}</p> : null}
              </div>
              <div className="ae-download-row">
                {cleanedUrl ? <a className="ae-download" href={cleanedUrl} download={`${stem}-enhanced.mp3`}>{t.download}</a> : null}
                <span className="ae-format">{t.fileFormat}</span>
                <button type="button" className="ae-link" onClick={clear}>{t.newFile}</button>
              </div>
            </div>
          ) : null}
          {originalUrl ? <audio ref={originalAudio} src={originalUrl} preload="auto" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onTimeUpdate={(event) => { if (active === "original") setTime(event.currentTarget.currentTime); }} /> : null}
          {cleanedUrl ? <audio ref={enhancedAudio} src={cleanedUrl} preload="auto" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onTimeUpdate={(event) => { if (active === "enhanced") setTime(event.currentTarget.currentTime); }} /> : null}
        </div>
      </div>
    </section>
  );
}

export type { UiStrings };
