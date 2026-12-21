import { describe, expect, it } from 'vitest';

import { muxWebm } from './webmMuxer';

/** Reads the elements at one level: enough of a parser to check what the muxer wrote. */
function read(bytes: Uint8Array): Array<{ id: number; offset: number; body: Uint8Array }> {
  const elements: Array<{ id: number; offset: number; body: Uint8Array }> = [];
  let at = 0;
  while (at < bytes.length) {
    const offset = at;
    const idLength = Math.clz32(bytes[at]) - 23;
    let id = 0;
    for (let index = 0; index < idLength; index += 1) id = id * 256 + bytes[at + index];
    at += idLength;
    const sizeLength = Math.clz32(bytes[at]) - 23;
    let size = bytes[at] & (0xff >> sizeLength);
    for (let index = 1; index < sizeLength; index += 1) size = size * 256 + bytes[at + index];
    at += sizeLength;
    elements.push({ id, offset, body: bytes.subarray(at, at + size) });
    at += size;
  }
  expect(at).toBe(bytes.length);
  return elements;
}
const uint = (bytes: Uint8Array) => bytes.reduce((total, byte) => total * 256 + byte, 0);

describe('muxWebm', () => {
  // 20 000 bytes a frame, so that sizes of one, two and three bytes are all written.
  const frames = Array.from({ length: 6 }, (_, index) => ({
    data: new Uint8Array(20_000).fill(index), timeMs: index * 1000, isKey: index % 3 === 0,
  }));
  const file = muxWebm({ codecId: 'V_VP9', width: 960, height: 540, durationMs: 6000, frames });
  const [header, segment] = read(file);
  const parts = read(segment.body);
  const clusters = parts.filter(({ id }) => id === 0x1f43b675);

  it('names its type early enough for browsers to recognise the file', () => {
    expect(header.id).toBe(0x1a45dfa3);
    const start = Buffer.from(file.subarray(0, 38)).indexOf(Buffer.from([0x42, 0x82]));
    expect(start).toBeGreaterThan(0);
  });

  it('starts a cluster at each key frame and keeps every frame at its time', () => {
    expect(clusters).toHaveLength(2);
    const seen = clusters.flatMap(({ body }) => {
      const [time, ...blocks] = read(body);
      return blocks.map((block) => ({
        time: uint(time.body) + uint(block.body.subarray(1, 3)), key: block.body[3] === 0x80, fill: block.body[4],
      }));
    });
    expect(seen).toEqual(frames.map(({ timeMs, isKey }, index) => ({ time: timeMs, key: isKey, fill: index })));
  });

  it('indexes the clusters where they are', () => {
    const cues = parts.find(({ id }) => id === 0x1c53bb6b)!;
    const positions = read(cues.body).map(({ body }) => uint(read(read(body)[1].body)[1].body));
    expect(positions).toEqual(clusters.map(({ offset }) => offset));
  });
});
