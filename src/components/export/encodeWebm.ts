import type { ExportKind } from '../dualMapViewerShared';

import { type DownloadSatellitePackOptions, renderAnimationFrameBlobs } from './renderFrames';
import { muxWebm, type WebmFrame } from './webmMuxer';

type ExportAnimationWebmOptions = Omit<DownloadSatellitePackOptions, 'requestedKinds' | 'currentTime' | 'imageFormat'> & {
  /** Pre-rendered frames, one per `frameTimes` entry. Skips the render pass entirely. */
  frameBlobs?: Blob[];
  frameTimes: string[];
  fps: number;
  kind: ExportKind;
  quality?: number;
  maxDimension?: number;
  onProgress?: (progress: number) => void;
};

const WEBM_MIME_CANDIDATES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

function pickSupportedWebmMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return WEBM_MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type));
}

type EncodeInput = {
  frameBlobs: Blob[];
  fps: number;
  bitrate: number;
  onProgress?: (progress: number) => void;
};

/** VP9 first, better at the same size. Level 5.1 covers the largest size offered. */
const ENCODER_CANDIDATES = [
  { codec: 'vp09.00.51.08', codecId: 'V_VP9' },
  { codec: 'vp8', codecId: 'V_VP8' },
] as const;

const KEY_FRAME_INTERVAL_MS = 2_000;

/**
 * Encodes with WebCodecs. Each frame carries its own time, so the video keeps its speed whatever
 * the page is doing, and the encode takes the time it takes rather than the length of the video.
 * Returns null when the browser has no encoder for these frames.
 */
async function encodeWithWebCodecs({ frameBlobs, fps, bitrate, onProgress }: EncodeInput): Promise<Blob | null> {
  if (typeof VideoEncoder === 'undefined') return null;

  const firstBitmap = await createImageBitmap(frameBlobs[0]);
  // Encoders store colour at half size and some refuse an odd side: at most one pixel is cropped.
  const width = firstBitmap.width - (firstBitmap.width % 2);
  const height = firstBitmap.height - (firstBitmap.height % 2);
  firstBitmap.close();

  const base = { width, height, bitrate, framerate: fps };
  let chosen: (typeof ENCODER_CANDIDATES)[number] | null = null;
  for (const candidate of ENCODER_CANDIDATES) {
    const support = await VideoEncoder.isConfigSupported({ ...base, codec: candidate.codec }).catch(() => null);
    if (support?.supported) {
      chosen = candidate;
      break;
    }
  }
  if (!chosen) return null;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Cannot create WebM rendering context');

  const frames: WebmFrame[] = [];
  let failure: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      frames.push({ data, timeMs: chunk.timestamp / 1000, isKey: chunk.type === 'key' });
    },
    error: (error) => { failure = error; },
  });

  try {
    encoder.configure({ ...base, codec: chosen.codec });
    const frameMs = 1000 / fps;
    let lastKeyMs = -Infinity;
    for (let index = 0; index < frameBlobs.length; index += 1) {
      const bitmap = await createImageBitmap(frameBlobs[index]);
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const timeMs = index * frameMs;
      const keyFrame = timeMs - lastKeyMs >= KEY_FRAME_INTERVAL_MS;
      if (keyFrame) lastKeyMs = timeMs;
      const frame = new VideoFrame(canvas, { timestamp: Math.round(timeMs * 1000), duration: Math.round(frameMs * 1000) });
      encoder.encode(frame, { keyFrame });
      frame.close();
      // A few frames in the queue at most: a 4K frame weighs tens of megabytes. The timer is for
      // browsers without the `dequeue` event.
      while (encoder.encodeQueueSize > 2 && !failure) {
        await new Promise((resolve) => {
          encoder.addEventListener('dequeue', resolve, { once: true });
          setTimeout(resolve, 50);
        });
      }
      if (failure) throw failure;
      onProgress?.(45 + Math.round(((index + 1) / frameBlobs.length) * 50));
    }
    await encoder.flush();
    if (failure) throw failure;
    const file = muxWebm({ codecId: chosen.codecId, width, height, durationMs: frameBlobs.length * frameMs, frames });
    onProgress?.(100);
    return new Blob([file as Uint8Array<ArrayBuffer>], { type: 'video/webm' });
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
}

/**
 * Replays the frames into a canvas in real time and records it. For browsers without WebCodecs:
 * the page must stay in front, since a hidden tab's timers slow down and the video with them.
 */
async function recordInRealTime({ frameBlobs, fps, bitrate, onProgress }: EncodeInput, mimeType: string): Promise<Blob> {
  const firstBitmap = await createImageBitmap(frameBlobs[0]);
  const targetWidth = firstBitmap.width;
  const targetHeight = firstBitmap.height;

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    firstBitmap.close();
    throw new Error('Cannot create WebM rendering context');
  }
  ctx.drawImage(firstBitmap, 0, 0);
  firstBitmap.close();

  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: bitrate });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  recorder.start();

  const frameDelayMs = Math.max(1, Math.round(1000 / Math.max(1, fps)));
  for (let index = 0; index < frameBlobs.length; index += 1) {
    const frameBitmap = await createImageBitmap(frameBlobs[index]);
    ctx.clearRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(frameBitmap, 0, 0, targetWidth, targetHeight);
    frameBitmap.close();

    if (onProgress) {
      onProgress(45 + Math.round(((index + 1) / frameBlobs.length) * 50));
    }

    await new Promise((resolve) => setTimeout(resolve, frameDelayMs));
  }

  recorder.stop();
  await stopped;
  // The canvas capture track keeps running until stopped, holding the canvas it draws from.
  stream.getTracks().forEach((track) => track.stop());
  onProgress?.(100);
  return new Blob(chunks, { type: 'video/webm' });
}

/**
 * Turns the same frame sequence used by `exportAnimationGif` into a WebM video. Frames are
 * rendered up front (0-45% progress, same WMS pipeline as the GIF export) then encoded (45-100%).
 * Throws `webm-unsupported` if the browser can neither encode nor record WebM.
 *
 * Frames are rendered as opaque JPEG (`imageFormat: 'jpeg'`), not PNG like the GIF export: PNG
 * frames keep an alpha channel wherever the map is panned past WMS coverage, and VP8/VP9 has no
 * alpha channel — compositing a transparent frame onto the canvas without first clearing to an
 * opaque color would let stale pixels from the previous frame show through at those edges.
 */
export async function exportAnimationWebm(options: ExportAnimationWebmOptions): Promise<Blob> {
  const {
    frameBlobs: providedFrameBlobs,
    frameTimes,
    fps,
    kind,
    onProgress,
    quality = 0.8,
    maxDimension = 1280,
    ...shared
  } = options;

  if (frameTimes.length === 0) {
    throw new Error('No frame times provided for WebM export');
  }

  // Before any frame is rendered: an unsupported browser must not wait for them.
  const mimeType = pickSupportedWebmMimeType();
  if (typeof VideoEncoder === 'undefined' && !mimeType) {
    throw new Error('webm-unsupported');
  }

  // Frames the caller already holds — same contract as the GIF export, so downloading the
  // animation on screen costs an encode rather than a second pass over the WMS endpoint.
  const frameBlobs = providedFrameBlobs ?? await renderAnimationFrameBlobs({
    ...shared,
    frameTimes,
    kind,
    maxDimension,
    imageFormat: 'jpeg',
    onFrameProgress: (fraction) => onProgress?.(Math.round(fraction * 45)),
  });

  const input: EncodeInput = {
    frameBlobs,
    fps: Math.max(1, fps),
    bitrate: Math.round(1_000_000 + Math.max(0, Math.min(1, quality)) * 7_000_000),
    onProgress,
  };
  const encoded = await encodeWithWebCodecs(input);
  if (encoded) return encoded;
  if (!mimeType) throw new Error('webm-unsupported');
  return recordInRealTime(input, mimeType);
}
