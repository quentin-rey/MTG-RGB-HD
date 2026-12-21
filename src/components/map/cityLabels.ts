import L from 'leaflet';

import {
  estimateCityLabelBox,
  labelBoxesOverlap,
  type LabelBox,
  type City,
} from '../dualMapViewerShared';

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

/** The cities to label in `bounds` at `zoom`, for the map and the export alike (rule 1). */
export const selectVisibleCities = (
  allCities: City[] | null,
  densitySetting: number | undefined,
  bounds: L.LatLngBounds,
  zoom: number,
): City[] => {
  if (!allCities || zoom < 4) return [];

  const paddedBounds = bounds.pad(0.2);
  // cityDensity (user-adjustable slider, default 1) scales both knobs in the same direction:
  // above 1, the population floor drops (more, smaller cities qualify) and the on-screen cap
  // rises (room to actually show them); below 1, only the biggest cities pass and fewer slots
  // are available. Dividing/multiplying by the same factor keeps the two effects proportional
  // instead of one dominating the other.
  const cityDensity = Math.max(0.25, Math.min(3, densitySetting ?? 1));
  const baseMinPopulation = zoom >= 8 ? 25000 : zoom >= 7 ? 60000 : zoom >= 6 ? 120000 : zoom >= 5 ? 300000 : 700000;
  const baseHardLimit = zoom >= 8 ? 250 : zoom >= 6 ? 180 : 120;
  const minPopulation = baseMinPopulation / cityDensity;
  const hardLimit = Math.max(1, Math.round(baseHardLimit * cityDensity));
  // Cities near each other in real distance (e.g. the Rhine-Ruhr conurbation, or Lille/Antwerp/
  // Lyon/Turin at a wide zoom) project to only a few screen pixels apart at low/mid zoom, so
  // their dot+label pairs visually cram into each other with no cue that they're actually
  // distinct, correctly-placed cities — this reads as "the layer doesn't track zoom right" even
  // though every dot is exactly on its true coordinate. Greedily keep the highest-population
  // candidate first and drop any lower-population one that lands within this pixel radius of an
  // already-kept city, so nearby small towns don't visually collide with a nearby major city.
  const minSpacingPx = 40;

  // Already sorted by descending population (scripts/build-cities.ts).
  const candidates = allCities.filter((city) => (
    city.population >= minPopulation && paddedBounds.contains(L.latLng(city.lat, city.lng))
  ));

  const kept: City[] = [];
  const keptPoints: L.Point[] = [];
  const keptBoxes: LabelBox[] = [];
  for (const city of candidates) {
    if (kept.length >= hardLimit) break;
    const point = L.CRS.EPSG3857.latLngToPoint(L.latLng(city.lat, city.lng), zoom);
    if (keptPoints.some((keptPoint) => point.distanceTo(keptPoint) < minSpacingPx)) continue;
    // Dots far enough apart can still have their names run into each other (Clermont-Ferrand
    // into Lyon): the smaller city gives way, as above.
    const box = estimateCityLabelBox(point.x, point.y, city.name, zoom);
    if (keptBoxes.some((keptBox) => labelBoxesOverlap(box, keptBox))) continue;
    kept.push(city);
    keptPoints.push(point);
    keptBoxes.push(box);
  }
  return kept;
};

const buildCityLabelIcon = (zoom: number, text: string): L.DivIcon => {
  const sizeClass = zoom >= 8 ? 'city-label-lg' : zoom >= 6 ? 'city-label-md' : 'city-label-sm';
  return L.divIcon({
    className: `city-label ${sizeClass}`,
    // The name is escaped because Leaflet assigns `html` through innerHTML, and the names come
    // from a third-party dataset fetched at runtime: one `<img onerror=...>` in it would run in
    // this page. A place name has no business containing markup.
    html: `<span class="city-dot"></span><span class="city-label-text">${escapeHtml(text)}</span>`,
    iconSize: undefined,
    iconAnchor: [0, 0],
  });
};

export const renderCityLabelsOnMap = (map: L.Map, layer: L.LayerGroup, visibleCities: City[]) => {
  const zoom = map.getZoom();

  layer.clearLayers();
  visibleCities.forEach((city) => {
    layer.addLayer(
      L.marker([city.lat, city.lng], {
        icon: buildCityLabelIcon(zoom, city.name),
        interactive: false,
        keyboard: false,
        zIndexOffset: 1000,
      }),
    );
  });
};
