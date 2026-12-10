import { useRef, useState } from "react";
import { useUnmount } from "react-use";

/** The server's limit: a consultation, not a ward round. */
export const MAX_DICTATION_MS = 10 * 60 * 1000;
const TICK_MS = 1000;
const SILENCE_POLL_MS = 250;
const SILENCE_STOP_MS = 4500;
const SPEECH_RMS_THRESHOLD = 0.02;
const QUIET_RMS_THRESHOLD = 0.014;

export type RecorderState =
  | { kind: "idle" }
  | { kind: "recording"; elapsedMs: number }
  | { kind: "unavailable"; reason: string };

export interface Recording {
  audio: Blob;
  durationMs: number;
}

export interface RecorderOptions {
  /** When enabled, automatically stops after sustained silence once speech has occurred. */
  handsFree?: boolean;
}

/**
 * Monitors microphone RMS amplitude for hands-free auto-stop: waits until speech
 * occurs, then invokes `onDone` after `SILENCE_STOP_MS` of quiet. Returns cleanup.
 */
function startSilenceMonitor(stream: MediaStream, onDone: () => void): () => void {
  if (typeof AudioContext === "undefined") return () => {};
  let ctx: AudioContext;
  try {
    ctx = new AudioContext();
  } catch {
    return () => {};
  }
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  let heardSpeech = false;
  let quietSince = 0;

  const poll = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (let i = 0; i < samples.length; i += 1) sum += (samples[i] ?? 0) ** 2;
    const rms = Math.sqrt(sum / samples.length);
    if (rms >= SPEECH_RMS_THRESHOLD) {
      heardSpeech = true;
      quietSince = 0;
    } else if (heardSpeech && rms < QUIET_RMS_THRESHOLD) {
      if (quietSince === 0) quietSince = Date.now();
      else if (Date.now() - quietSince >= SILENCE_STOP_MS) onDone();
    }
  }, SILENCE_POLL_MS);

  return () => {
    clearInterval(poll);
    source.disconnect();
    void ctx.close();
  };
}

/**
 * The browser's microphone through MediaRecorder: start, a ticking clock,
 * optional hands-free silence auto-stop, and stop (or the ten-minute limit)
 * hands back 16 kHz mono WAV audio. Releases the mic on stop and unmount.
 */
export function useRecorder(onRecorded: (recording: Recording) => void, options?: RecorderOptions) {
  const [state, setState] = useState<RecorderState>({ kind: "idle" });
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopMonitor = useRef<(() => void) | null>(null);
  const startedAt = useRef(0);

  /** Stop the clock, hands-free monitor, and microphone, and forget the recorder. */
  function release() {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    stopMonitor.current?.();
    stopMonitor.current = null;
    for (const track of recorder.current?.stream.getTracks() ?? []) track.stop();
    recorder.current = null;
  }

  /** End the recording; its `onstop` hands the audio over. */
  function stop() {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }

  /** Ask for the microphone and start recording, saying why when it cannot. */
  async function start() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setState({ kind: "unavailable", reason: "This browser cannot record. Upload a recording." });
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setState({
        kind: "unavailable",
        reason: "The microphone is blocked. Allow it for this site, or upload a recording.",
      });
      return;
    }
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream);
    rec.ondataavailable = (event) => chunks.push(event.data);
    rec.onstop = () => {
      const durationMs = Math.min(Date.now() - startedAt.current, MAX_DICTATION_MS);
      release();
      setState({ kind: "idle" });
      const raw = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
      void toMonoWav16k(raw).then((audio) => onRecorded({ audio, durationMs }));
    };
    recorder.current = rec;
    startedAt.current = Date.now();
    rec.start();
    if (options?.handsFree) {
      stopMonitor.current = startSilenceMonitor(stream, stop);
    }
    setState({ kind: "recording", elapsedMs: 0 });
    timer.current = setInterval(() => {
      const elapsedMs = Date.now() - startedAt.current;
      if (elapsedMs >= MAX_DICTATION_MS) stop();
      else setState({ kind: "recording", elapsedMs });
    }, TICK_MS);
  }

  useUnmount(() => {
    if (recorder.current) recorder.current.onstop = null;
    stop();
    release();
  });

  return { state, start, stop };
}

/** Converts a recorded browser audio blob to 16 kHz mono 16-bit PCM WAV for Whisper, Bedrock & AWS Transcribe. */
async function toMonoWav16k(blob: Blob): Promise<Blob> {
  if (typeof AudioContext === "undefined" || typeof OfflineAudioContext === "undefined") {
    return blob;
  }
  const ctx = new AudioContext();
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const targetRate = 16_000;
    const length = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, length, targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    return encodePcmWav(rendered.getChannelData(0), targetRate);
  } catch {
    return blob;
  } finally {
    void ctx.close();
  }
}

/** Encodes mono float32 samples into a standard 16-bit PCM WAV blob. */
function encodePcmWav(samples: Float32Array, sampleRate: number): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buf);
  /** Writes an ASCII RIFF/WAVE header tag into the PCM buffer. */
  const write = (off: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(off + i, s.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(44 + i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

/** `4:05` from milliseconds. */
export function formatClock(ms: number): string {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
