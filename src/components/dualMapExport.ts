/**
 * The export's public API: still images, previews, GIF and WebM. The code lives in `export/`:
 * - `renderFrames.ts`: one frame per kind on a canvas, the stills and the animation frames;
 * - `wmsImage.ts`: image loading with retries, failure diagnosis (URLs: `wmsUrl.ts`);
 * - `exportOverlay.ts`: badges and watermark;
 * - `hdEnhancement.ts`: the HD filter;
 * - `encodeGif.ts`, `encodeWebm.ts`: the two animation encoders.
 *
 * Loaded on demand (OPT-04 in the audit): import only types from here, and errors from
 * `exportErrors.ts`, or the whole export goes back into the main bundle.
 */
export { exportAnimationGif, type GifDitherLevel, type GifFinalPauseMs, type GifPaletteMode } from './export/encodeGif';
export { exportAnimationWebm } from './export/encodeWebm';
export {
  downloadSatellitePack,
  generateExportPreviews,
  renderAnimationFrameBlobs,
  type ExportSource,
  type RenderSettings,
  type StillImageFormat,
} from './export/renderFrames';
