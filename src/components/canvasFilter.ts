/**
 * Draws an image through a CSS filter, on every browser.
 *
 * Safari does not apply `CanvasRenderingContext2D.filter`: assigning it is silently ignored, so every
 * export came out with the raw satellite pixels whatever the sliders said. Anything drawn with a
 * filter must therefore go through `drawFiltered` instead of setting `context.filter` directly.
 *
 * Where the browser supports the property it is used as is. Elsewhere the same filter string is
 * computed on the pixels, so both paths read the exact same values.
 */

type Region = { left: number; top: number; width: number; height: number };

type FilterStep =
  | { kind: 'blur'; sigma: number }
  /** The output byte for each input byte, the same for the three channels. */
  | { kind: 'table'; table: Uint8ClampedArray }
  /** A 3x3 colour matrix, row by row. */
  | { kind: 'matrix'; matrix: number[] };

let nativeFilterSupport: boolean | null = null;

/**
 * Checks an actual pixel. `'filter' in context` cannot be trusted: assigning the property on a
 * browser that lacks it creates it, and the assignment never throws.
 */
function supportsNativeFilter(): boolean {
  if (nativeFilterSupport === null) {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return false;
    context.filter = 'brightness(0.5)';
    context.fillStyle = '#fff';
    context.fillRect(0, 0, 1, 1);
    nativeFilterSupport = context.getImageData(0, 0, 1, 1).data[0] < 200;
  }
  return nativeFilterSupport;
}

/** The matrix of the Filter Effects specification for `saturate()`. */
function saturationMatrix(s: number): number[] {
  return [
    0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
  ];
}

/** The matrix of the Filter Effects specification for `grayscale()`. */
function grayscaleMatrix(amount: number): number[] {
  const k = 1 - Math.min(1, amount);
  return [
    0.2126 + 0.7874 * k, 0.7152 - 0.7152 * k, 0.0722 - 0.0722 * k,
    0.2126 - 0.2126 * k, 0.7152 + 0.2848 * k, 0.0722 - 0.0722 * k,
    0.2126 - 0.2126 * k, 0.7152 - 0.7152 * k, 0.0722 + 0.9278 * k,
  ];
}

/** Truncated rather than rounded: that is what Chrome does, and it makes the two paths identical. */
function linearTable(slope: number, intercept: number): Uint8ClampedArray {
  return Uint8ClampedArray.from({ length: 256 }, (_, value) => Math.floor(value * slope + intercept));
}

/**
 * One entry per function. Each is applied to bytes already clamped by the previous one, which is how
 * Chrome chains them: a highlight clipped by `brightness()` stays clipped after `contrast()`.
 *
 * Throws on a function it does not know: a filter that works in one browser only must not pass.
 */
function parseFilter(filter: string): FilterStep[] {
  return filter.trim().split(/\s+/).map((part): FilterStep => {
    const match = /^([a-z]+)\(([\d.]+)(px|%)?\)$/.exec(part);
    if (!match) throw new Error(`Unsupported canvas filter: ${part}`);
    const value = Number(match[2]) / (match[3] === '%' ? 100 : 1);
    switch (match[1]) {
      case 'blur':
        return { kind: 'blur', sigma: value };
      case 'brightness':
        return { kind: 'table', table: linearTable(value, 0) };
      case 'contrast':
        return { kind: 'table', table: linearTable(value, 127.5 * (1 - value)) };
      case 'saturate':
        return { kind: 'matrix', matrix: saturationMatrix(value) };
      case 'grayscale':
        return { kind: 'matrix', matrix: grayscaleMatrix(value) };
      default:
        throw new Error(`Unsupported canvas filter: ${part}`);
    }
  });
}

function applyTable(data: Uint8ClampedArray, table: Uint8ClampedArray): void {
  for (let i = 0; i < data.length; i += 4) {
    data[i] = table[data[i]];
    data[i + 1] = table[data[i + 1]];
    data[i + 2] = table[data[i + 2]];
  }
}

function applyColorMatrix(data: Uint8ClampedArray, matrix: number[]): void {
  const [rr, rg, rb, gr, gg, gb, br, bg, bb] = matrix;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    data[i] = rr * r + rg * g + rb * b;
    data[i + 1] = gr * r + gg * g + gb * b;
    data[i + 2] = br * r + bg * g + bb * b;
  }
}

/**
 * Gaussian blur, in place. As in CSS, the value is the standard deviation and whatever lies outside
 * the image counts as transparent, which is why the colours are weighted by their alpha.
 *
 * Only the rows the vertical pass needs are kept, in a ring of `2 * radius + 1` rows: a full float
 * copy of a 4096 px image would take 155 MB, which a phone may refuse.
 */
function applyBlur(data: Uint8ClampedArray, width: number, height: number, sigma: number): void {
  const radius = Math.ceil(sigma * 3);
  if (radius < 1) return;

  const kernel = new Float32Array(radius + 1);
  let total = 0;
  for (let k = 0; k <= radius; k += 1) {
    kernel[k] = Math.exp(-(k * k) / (2 * sigma * sigma));
    total += k === 0 ? kernel[k] : 2 * kernel[k];
  }
  for (let k = 0; k <= radius; k += 1) kernel[k] /= total;

  const rowLength = width * 4;
  const ringSize = 2 * radius + 1;
  const ring = Array.from({ length: ringSize }, () => new Float32Array(rowLength));
  const emptyRow = new Float32Array(rowLength);
  const sums = new Float32Array(rowLength);
  // The row being blurred, with a transparent margin on both sides so the loop has no edge case.
  const margin = radius * 4;
  const padded = new Float32Array(rowLength + margin * 2);

  const blurRowInto = (y: number, target: Float32Array) => {
    const start = y * rowLength;
    for (let x = 0; x < rowLength; x += 4) {
      const alpha = data[start + x + 3];
      const weight = alpha / 255;
      padded[margin + x] = data[start + x] * weight;
      padded[margin + x + 1] = data[start + x + 1] * weight;
      padded[margin + x + 2] = data[start + x + 2] * weight;
      padded[margin + x + 3] = alpha;
    }
    for (let x = 0; x < rowLength; x += 1) {
      const center = margin + x;
      let sum = padded[center] * kernel[0];
      for (let k = 1; k <= radius; k += 1) {
        sum += (padded[center - k * 4] + padded[center + k * 4]) * kernel[k];
      }
      target[x] = sum;
    }
  };
  const rowAt = (y: number) => (y < 0 || y >= height ? emptyRow : ring[y % ringSize]);

  for (let y = 0; y < Math.min(radius, height); y += 1) blurRowInto(y, ring[y % ringSize]);
  for (let y = 0; y < height; y += 1) {
    if (y + radius < height) blurRowInto(y + radius, ring[(y + radius) % ringSize]);

    const middle = rowAt(y);
    for (let x = 0; x < rowLength; x += 1) sums[x] = middle[x] * kernel[0];
    for (let k = 1; k <= radius; k += 1) {
      const above = rowAt(y - k);
      const below = rowAt(y + k);
      const weight = kernel[k];
      for (let x = 0; x < rowLength; x += 1) sums[x] += (above[x] + below[x]) * weight;
    }

    const start = y * rowLength;
    for (let x = 0; x < rowLength; x += 4) {
      const alpha = sums[x + 3];
      const unweight = alpha > 0 ? 255 / alpha : 0;
      data[start + x] = sums[x] * unweight;
      data[start + x + 1] = sums[x + 1] * unweight;
      data[start + x + 2] = sums[x + 2] * unweight;
      data[start + x + 3] = alpha;
    }
  }
}

/**
 * `context.drawImage(source, …)` with a CSS filter applied. The context's own state (alpha, blend
 * mode, clip) acts on the filtered result, as it does with `context.filter`.
 *
 * Without a region the source is drawn at the origin at its own size. With one, that rectangle of the
 * source is drawn at the same place; the source may be the context's own canvas.
 */
export function drawFiltered(
  context: CanvasRenderingContext2D,
  source: HTMLCanvasElement | HTMLImageElement,
  filter: string,
  region?: Region,
): void {
  if (supportsNativeFilter()) {
    context.filter = filter;
    if (region) {
      const { left, top, width, height } = region;
      context.drawImage(source, left, top, width, height, left, top, width, height);
    } else {
      context.drawImage(source, 0, 0);
    }
    context.filter = 'none';
    return;
  }

  const left = region?.left ?? 0;
  const top = region?.top ?? 0;
  const width = region?.width ?? context.canvas.width;
  const height = region?.height ?? context.canvas.height;

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width);
  canvas.height = Math.ceil(height);
  const scratch = canvas.getContext('2d', { willReadFrequently: true });
  if (!scratch) throw new Error('Could not create a canvas to filter the image');
  scratch.drawImage(source, -left, -top);

  const image = scratch.getImageData(0, 0, canvas.width, canvas.height);
  for (const step of parseFilter(filter)) {
    if (step.kind === 'blur') applyBlur(image.data, canvas.width, canvas.height, step.sigma);
    else if (step.kind === 'table') applyTable(image.data, step.table);
    else applyColorMatrix(image.data, step.matrix);
  }
  scratch.putImageData(image, 0, 0);

  context.drawImage(canvas, left, top);
  // Safari caps the total canvas memory of a page; give this one back without waiting for the GC.
  canvas.width = 0;
  canvas.height = 0;
}
