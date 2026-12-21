/**
 * Regenerates `public/data/borders.json` and `public/data/departments.json`, the two line layers.
 *
 * Both used to be fetched from GitHub on first use: 14.6 MB of country polygons (4.6 MB
 * compressed) and 3.4 MB of departments (1.1 MB compressed) from a repository without a licence
 * (OPT-03 and LAY-02 in the audit). They now ship with the app, trimmed to what the map draws:
 *
 * - Borders: Natural Earth 1:10m land boundaries and coastline (public domain), kept within the
 *   disk MTG sees (80° of arc around 0°N 0°E), simplified to 0.002° (about 200 m, under a pixel
 *   up to zoom 9) and stored to 0.0001°. Lines rather than country polygons: each border is drawn
 *   once, instead of twice with two slightly different simplifications.
 * - Departments: IGN ADMIN EXPRESS COG CARTO PE, 2026 edition (Licence Ouverte 2.0), the
 *   small-scale generalisation IGN publishes, stored to 0.0001°. Every ring is kept as published,
 *   so two departments still share exactly the same edge.
 *
 * Each line is `[x0, y0, dx1, dy1, ...]`: integers in units of 1 / `scale` degree, the first point
 * absolute and the next ones as differences, which keeps the files small without a geometry
 * library. `decodeLineDataset` in `dualMapViewerShared.ts` turns them back into GeoJSON.
 *
 * Sources are pinned (a Natural Earth commit, an IGN edition) so a regeneration is reproducible.
 *
 * Usage: npm run data:geo
 */

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const NATURAL_EARTH_COMMIT = 'ca96624a56bd078437bca8184e78163e5039ad19';
const naturalEarth = (name: string) => `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${NATURAL_EARTH_COMMIT}/geojson/${name}.geojson`;
const IGN_LAYER = 'ADMINEXPRESS-COG-CARTO-PE.2026:departement';
const IGN_URL = `https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=${IGN_LAYER}&OUTPUTFORMAT=application/json&SRSNAME=EPSG:4326&COUNT=500`;

const SCALE = 10_000;
const BORDER_TOLERANCE_DEG = 0.002;
/** MTG's full disk: beyond 80° of arc from the sub-satellite point there is no imagery. */
const DISK_RADIUS_DEG = 80;

type Position = [number, number];
type Geometry = { type: string; coordinates: unknown };

async function fetchJson(url: string): Promise<{ features?: Array<{ geometry?: Geometry | null }> }> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json() as Promise<{ features?: Array<{ geometry?: Geometry | null }> }>;
}

/** Every line of a LineString or MultiLineString, every ring of a Polygon or MultiPolygon. */
function linesOf(geometry: Geometry | null | undefined): Position[][] {
  if (!geometry) return [];
  const coordinates = geometry.coordinates as never;
  switch (geometry.type) {
    case 'LineString': return [coordinates];
    case 'MultiLineString':
    case 'Polygon': return coordinates;
    case 'MultiPolygon': return (coordinates as Position[][][]).flat();
    default: return [];
  }
}

const cosDiskRadius = Math.cos((DISK_RADIUS_DEG * Math.PI) / 180);
const isOnDisk = ([lng, lat]: Position) => Math.cos((lat * Math.PI) / 180) * Math.cos((lng * Math.PI) / 180) > cosDiskRadius;

/** The parts of a line on the disk, split where it leaves it. */
function clipToDisk(line: Position[]): Position[][] {
  const parts: Position[][] = [];
  let current: Position[] = [];
  for (const point of line) {
    if (isOnDisk(point)) {
      current.push(point);
    } else {
      if (current.length > 1) parts.push(current);
      current = [];
    }
  }
  if (current.length > 1) parts.push(current);
  return parts;
}

/** Douglas-Peucker, iterative: coastlines have lines of tens of thousands of points. */
function simplify(line: Position[], tolerance: number): Position[] {
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = 1;
  keep[line.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, line.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    const [ax, ay] = line[start];
    const [bx, by] = line[end];
    const dx = bx - ax;
    const dy = by - ay;
    const length = Math.hypot(dx, dy);
    let farthest = -1;
    let farthestDistance = 0;
    for (let index = start + 1; index < end; index += 1) {
      const [px, py] = line[index];
      const distance = length > 0 ? Math.abs(dy * px - dx * py + bx * ay - by * ax) / length : Math.hypot(px - ax, py - ay);
      if (distance > farthestDistance) {
        farthestDistance = distance;
        farthest = index;
      }
    }
    if (farthestDistance > tolerance) {
      keep[farthest] = 1;
      stack.push([start, farthest], [farthest, end]);
    }
  }
  return line.filter((_point, index) => keep[index] === 1);
}

/** `[x0, y0, dx1, dy1, ...]` in 1 / SCALE degree; repeated points after rounding are dropped. */
function encode(line: Position[]): number[] | null {
  const encoded: number[] = [];
  let previousX = 0;
  let previousY = 0;
  for (const [lng, lat] of line) {
    const x = Math.round(lng * SCALE);
    const y = Math.round(lat * SCALE);
    if (encoded.length > 0 && x === previousX && y === previousY) continue;
    encoded.push(x - previousX, y - previousY);
    previousX = x;
    previousY = y;
  }
  return encoded.length >= 4 ? encoded : null;
}

async function write(file: string, dataset: { source: string; license: string; lines: number[][] }) {
  const output = path.resolve('public/data', file);
  await mkdir(path.dirname(output), { recursive: true });
  const text = `${JSON.stringify({ ...dataset, scale: SCALE })}\n`;
  await writeFile(output, text);
  const points = dataset.lines.reduce((sum, line) => sum + line.length / 2, 0);
  console.log(`${file}: ${dataset.lines.length} lines, ${points} points, ${(text.length / 1e6).toFixed(2)} MB`);
}

const borderLines: number[][] = [];
for (const name of ['ne_10m_admin_0_boundary_lines_land', 'ne_10m_coastline']) {
  const source = await fetchJson(naturalEarth(name));
  for (const feature of source.features ?? []) {
    for (const line of linesOf(feature.geometry)) {
      for (const part of clipToDisk(line)) {
        const encoded = encode(simplify(part, BORDER_TOLERANCE_DEG));
        if (encoded) borderLines.push(encoded);
      }
    }
  }
}
await write('borders.json', {
  source: `Natural Earth 1:10m land boundaries and coastline, ${NATURAL_EARTH_COMMIT}`,
  license: 'Public domain (naturalearthdata.com)',
  lines: borderLines,
});

const departments = await fetchJson(IGN_URL);
if ((departments.features ?? []).length < 96) throw new Error(`IGN returned ${departments.features?.length ?? 0} departments`);
const departmentLines: number[][] = [];
for (const feature of departments.features ?? []) {
  for (const ring of linesOf(feature.geometry)) {
    const encoded = encode(ring);
    if (encoded) departmentLines.push(encoded);
  }
}
await write('departments.json', {
  source: `IGN, ADMIN EXPRESS COG CARTO PE, édition 2026 (${IGN_LAYER})`,
  license: 'Licence Ouverte 2.0 (Etalab)',
  lines: departmentLines,
});
