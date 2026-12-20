import { describe, expect, it } from 'vitest';

import { decodeShareSnapshot, encodeShareSnapshot, type ShareSnapshot } from './shareSnapshot';

describe('share links', () => {
  it('decodes what it encodes, accents included', () => {
    const snapshot = {
      activeLayers: { rgb: false, vis: true, ir: true },
      currentTime: '2026-12-19T20:00',
      rgbSaturation: 1.35,
      language: 'fr',
      mapView: { lat: 45.76, lng: 4.83, zoom: 7 },
      irStyle: 'Température',
    } as unknown as ShareSnapshot;

    const encoded = encodeShareSnapshot(snapshot);

    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeShareSnapshot(encoded)).toEqual(snapshot);
  });

  // Written by the encoder of December 2026 and frozen here on purpose: links already shared must
  // keep opening the same view after the format changes. Do not regenerate it.
  it('still reads a link made in December 2026', () => {
    const link = 'eyJhY3RpdmVMYXllcnMiOnsicmdiIjp0cnVlLCJ2aXMiOmZhbHNlLCJpciI6dHJ1ZX0sImN1cnJlbnRUaW1lIjoiMjAyNi0xMi0xOVQxMjowMCIsInJnYlNhdHVyYXRpb24iOjEuNCwidmlzQnJpZ2h0bmVzcyI6MS4yLCJsYW5ndWFnZSI6ImVuIiwibWFwVmlldyI6eyJsYXQiOjQ4Ljg1LCJsbmciOjIuMzUsInpvb20iOjZ9LCJwbGF5YmFja1ByZXNldCI6IjZoIiwibWFwT3B0aW9ucyI6eyJzaG93Qm9yZGVycyI6dHJ1ZSwiYm9yZGVyc09wYWNpdHkiOjAuNX19';

    expect(decodeShareSnapshot(link)).toEqual({
      activeLayers: { rgb: true, vis: false, ir: true },
      currentTime: '2026-12-19T12:00',
      rgbSaturation: 1.4,
      visBrightness: 1.2,
      language: 'en',
      mapView: { lat: 48.85, lng: 2.35, zoom: 6 },
      playbackPreset: '6h',
      mapOptions: { showBorders: true, bordersOpacity: 0.5 },
    });
  });

  it('returns null for a damaged link instead of throwing', () => {
    expect(decodeShareSnapshot('%%%not-base64')).toBeNull();
    expect(decodeShareSnapshot('eyJhY3Rp')).toBeNull();
  });
});
