import type { ExportKind } from '../dualMapViewerShared';

import { type DownloadSatellitePackOptions, renderAnimationFrameBlobs } from './renderFrames';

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

/**
 * Records the same frame sequence used by `exportAnimationGif` as a WebM video via
 * `MediaRecorder` + `canvas.captureStream()`, instead of GIF-encoding it. Frames are rendered
 * up front (0-45% progress, same WMS pipeline as the GIF export) then replayed into a canvas at
 * `fps`, one `MediaRecorder` chunk per browser-driven capture interval (45-100%). Throws if the
 * browser has no WebM `MediaRecorder` support at all (notably some Safari versions).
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

  const mimeType = pickSupportedWebmMimeType();
  if (!mimeType) {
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

  const safeQuality = Math.max(0, Math.min(1, quality));
  const videoBitsPerSecond = Math.round(1_000_000 + safeQuality * 7_000_000);
  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond });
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
