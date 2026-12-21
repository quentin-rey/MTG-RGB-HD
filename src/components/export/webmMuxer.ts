/**
 * Writes encoded video frames into a WebM file. Only what an animation needs: one video track, no
 * sound, everything in memory. WebM is a tree of elements, each an id, a size and its content
 * (https://www.webmproject.org/docs/container/).
 */

export type WebmFrame = { data: Uint8Array; timeMs: number; isKey: boolean };

type Content = Uint8Array | number | string | Uint8Array[];

/** Big-endian, in as few bytes as the value needs. */
function uintBytes(value: number): Uint8Array {
  const bytes: number[] = [];
  let rest = value;
  do {
    bytes.unshift(rest % 256);
    rest = Math.floor(rest / 256);
  } while (rest > 0);
  return Uint8Array.from(bytes);
}

/**
 * A size in as few bytes as it needs: the position of the first 1 bit says how many. Not only to
 * save space: browsers recognise WebM by finding `DocType` in the first 38 bytes, and Safari
 * refuses a file from memory where longer sizes push it further.
 */
function sizeBytes(size: number): Uint8Array {
  let length = 1;
  // All ones means "unknown size", hence the -1.
  while (size >= 2 ** (7 * length) - 1) length += 1;
  const bytes = new Uint8Array(length);
  let rest = size;
  for (let index = length - 1; index >= 0; index -= 1) {
    bytes[index] = rest % 256;
    rest = Math.floor(rest / 256);
  }
  bytes[0] |= 0x80 >> (length - 1);
  return bytes;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function element(id: number, content: Content): Uint8Array {
  const body = typeof content === 'number' ? uintBytes(content)
    : typeof content === 'string' ? new TextEncoder().encode(content)
      : Array.isArray(content) ? concat(content) : content;
  return concat([uintBytes(id), sizeBytes(body.length), body]);
}

function float64(value: number): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, value);
  return bytes;
}

/**
 * `frames` in time order, the first one a key frame. A cluster starts at each key frame and
 * places its frames on 16 signed bits of milliseconds: key frames must be under 32 s apart.
 */
export function muxWebm(options: {
  codecId: 'V_VP8' | 'V_VP9';
  width: number;
  height: number;
  durationMs: number;
  frames: WebmFrame[];
}): Uint8Array {
  const { codecId, width, height, durationMs, frames } = options;

  const header = element(0x1a45dfa3, [
    element(0x4286, 1), // EBMLVersion
    element(0x42f7, 1), // EBMLReadVersion
    element(0x42f2, 4), // EBMLMaxIDLength
    element(0x42f3, 8), // EBMLMaxSizeLength
    element(0x4282, 'webm'), // DocType
    element(0x4287, 2), // DocTypeVersion
    element(0x4285, 2), // DocTypeReadVersion
  ]);
  const info = element(0x1549a966, [
    element(0x2ad7b1, 1_000_000), // TimestampScale: one unit is 1 ms
    element(0x4489, float64(durationMs)), // Duration
    element(0x4d80, 'MTG-RGB-HD'), // MuxingApp
    element(0x5741, 'MTG-RGB-HD'), // WritingApp
  ]);
  const tracks = element(0x1654ae6b, [
    element(0xae, [ // TrackEntry
      element(0xd7, 1), // TrackNumber
      element(0x73c5, 1), // TrackUID
      element(0x9c, 0), // FlagLacing
      element(0x83, 1), // TrackType: video
      element(0x86, codecId), // CodecID
      element(0xe0, [element(0xb0, width), element(0xba, height)]), // Video: PixelWidth, PixelHeight
    ]),
  ]);

  const groups: WebmFrame[][] = [];
  for (const frame of frames) {
    if (frame.isKey || groups.length === 0) groups.push([]);
    groups[groups.length - 1].push(frame);
  }
  const clusters = groups.map((group) => {
    const start = Math.round(group[0].timeMs);
    return element(0x1f43b675, [
      element(0xe7, start), // Timestamp
      ...group.map(({ data, timeMs, isKey }) => {
        const relative = Math.round(timeMs) - start;
        // SimpleBlock: track 1, time in the cluster, then the key frame flag.
        const head = Uint8Array.from([0x81, (relative >> 8) & 0xff, relative & 0xff, isKey ? 0x80 : 0]);
        return element(0xa3, [head, data]);
      }),
    ]);
  });

  // The index that lets a player jump: where each cluster starts in the segment. The positions
  // depend on the size of the index itself, so it goes last.
  let position = info.length + tracks.length;
  const cues = element(0x1c53bb6b, groups.map((group, index) => {
    const point = element(0xbb, [ // CuePoint
      element(0xb3, Math.round(group[0].timeMs)), // CueTime
      element(0xb7, [element(0xf7, 1), element(0xf1, position)]), // CueTrack, CueClusterPosition
    ]);
    position += clusters[index].length;
    return point;
  }));

  return concat([header, element(0x18538067, [info, tracks, ...clusters, cues])]);
}
