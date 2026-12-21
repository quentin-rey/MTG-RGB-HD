/**
 * The export's public API: still images, previews, GIF and WebM. The code lives in `export/`:
 * - `renderFrames.ts`: one frame per kind on a canvas, the stills and the animation frames;
 * - `wmsImage.ts`: image loading with retries, failure diagnosis (URLs: `wmsUrl.ts`);
 * - `exportOverlay.ts`: badges and watermark;
 * - `hdEnhancement.ts`: the HD filter;
 * - `encodeGif.ts`, `encodeWebm.ts`: the two animation encoders.
 */
export { exportAnimationGif, type GifDitherLevel, type GifFinalPauseMs, type GifPaletteMode } from './export/encodeGif';
export { exportAnimationWebm } from './export/encodeWebm';
export {
  downloadSatellitePack,
  generateExportPreviews,
  RENDER_CANCELLED,
  renderAnimationFrameBlobs,
  type StillImageFormat,
} from './export/renderFrames';
export { WMS_CORS_BLOCKED, WMS_TIME_UNAVAILABLE } from './export/wmsImage';
