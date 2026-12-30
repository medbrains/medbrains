/**
 * Browser audio capture helper for DocTalk telehealth consultations.
 * Supports recording BOTH sides of a Google Meet call (tab audio + doctor mic mixed via
 * Web Audio API) as well as 1-click microphone-only capture, with zero external dependencies.
 */

export interface CapturedAudioSession {
  stream: MediaStream;
  source: "meet_and_mic" | "mic_only";
  cleanup: () => void;
}

/** Captures doctor mic + Google Meet tab audio mixed into one clean WebM audio track. */
export async function startBothSidesAudioCapture(): Promise<CapturedAudioSession> {
  const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  let tabStream: MediaStream | null = null;
  try {
    tabStream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: true,
    });
  } catch {
    return {
      stream: micStream,
      source: "mic_only",
      cleanup: () => {
        for (const t of micStream.getTracks()) t.stop();
      },
    };
  }

  const tabAudioTracks = tabStream.getAudioTracks();
  if (tabAudioTracks.length === 0) {
    for (const t of tabStream.getTracks()) t.stop();
    return {
      stream: micStream,
      source: "mic_only",
      cleanup: () => {
        for (const t of micStream.getTracks()) t.stop();
      },
    };
  }

  const ctx = new AudioContext();
  const dest = ctx.createMediaStreamDestination();
  const micSrc = ctx.createMediaStreamSource(micStream);
  const tabSrc = ctx.createMediaStreamSource(new MediaStream(tabAudioTracks));
  micSrc.connect(dest);
  tabSrc.connect(dest);

  return {
    stream: dest.stream,
    source: "meet_and_mic",
    cleanup: () => {
      for (const t of micStream.getTracks()) t.stop();
      for (const t of tabStream?.getTracks() ?? []) t.stop();
      void ctx.close().catch(() => undefined);
    },
  };
}

/** Captures microphone-only audio for instant AWS Transcribe + local playback. */
export async function startMicOnlyCapture(): Promise<CapturedAudioSession> {
  const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  return {
    stream: micStream,
    source: "mic_only",
    cleanup: () => {
      for (const t of micStream.getTracks()) t.stop();
    },
  };
}

/** Converts a recorded Blob into a playable URL (data URL if <= 2.5 MB, else blob URL). */
export async function blobToPlayableUrl(blob: Blob): Promise<string> {
  if (blob.size > 2_500_000) {
    return URL.createObjectURL(blob);
  }
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      resolve(typeof reader.result === "string" ? reader.result : URL.createObjectURL(blob));
    };
    reader.onerror = () => resolve(URL.createObjectURL(blob));
    reader.readAsDataURL(blob);
  });
}
