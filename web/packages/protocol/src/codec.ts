// The bytes exchanged between processes: browser and gateway, gateway and CUDA. Values are
// JSON, except typed arrays, which follow it unchanged so that nobody has to parse them.
//
//   uint32  size of the JSON, in bytes
//   uint32  size of everything after these two numbers, in bytes
//   JSON    where an array appears as { "$array": [type, offset, length] }
//           and a number that JSON lacks as { "$number": "NaN" }
//   zeros   up to a multiple of 16 bytes from the start of the message
//   arrays  each at its offset from here, a multiple of 16. Little-endian.

const TYPES = { f32: Float32Array, u32: Uint32Array } as const;
type TypedArray = Float32Array | Uint32Array;
const HEADER = 8;
const align = (n: number) => (n + 15) & ~15;

export function encode(value: unknown): Uint8Array<ArrayBuffer> {
  const arrays: [number, TypedArray][] = [];
  let size = 0;
  const json = new TextEncoder().encode(JSON.stringify(value, (_key, v) => {
    const type = v instanceof Float32Array ? "f32" : v instanceof Uint32Array ? "u32" : null;
    // JSON would turn them into null, which then passes for 0.
    if (typeof v === "number" && !Number.isFinite(v)) return { $number: String(v) };
    if (!type) return v;
    const offset = size;
    arrays.push([offset, v]);
    size = align(size + v.byteLength);
    return { $array: [type, offset, v.length] };
  }));
  const start = align(HEADER + json.length);
  const message = new Uint8Array(start + size);
  const view = new DataView(message.buffer);
  view.setUint32(0, json.length, true);
  view.setUint32(4, message.length - HEADER, true);
  message.set(json, HEADER);
  for (const [offset, a] of arrays) {
    message.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), start + offset);
  }
  return message;
}

/** `message` is one whole message. The arrays of the result are copies. */
export function decode(message: Uint8Array): unknown {
  const view = new DataView(message.buffer, message.byteOffset, message.byteLength);
  const jsonSize = view.getUint32(0, true), start = align(HEADER + jsonSize);
  if (view.getUint32(4, true) + HEADER !== message.length || start > message.length) {
    throw new TypeError("Invalid message: wrong size");
  }
  const json = new TextDecoder().decode(message.subarray(HEADER, HEADER + jsonSize));
  return JSON.parse(json, (_key, v) => {
    if (typeof v?.$number === "string") return Number(v.$number);
    if (!Array.isArray(v?.$array)) return v;
    const [type, offset, length] = v.$array as [keyof typeof TYPES, number, number];
    const Type = Object.hasOwn(TYPES, type) ? TYPES[type] : undefined, from = start + offset;
    if (!Type || !(offset >= 0) || !(length >= 0) || from + length * 4 > message.length) {
      throw new TypeError("Invalid message: bad array");
    }
    // Not message.slice(): on Node.js's Buffer it doesn't copy.
    return new Type(new Uint8Array(message.subarray(from, from + length * 4)).buffer);
  });
}

/** Splits a stream of bytes, received in pieces of any size, into messages. */
export async function* decodeStream(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<unknown> {
  let pieces: Uint8Array[] = [], have = 0, need = HEADER;
  for await (const chunk of chunks) {
    pieces.push(chunk);
    have += chunk.length;
    while (have >= need) {
      const all = pieces.length === 1 ? pieces[0]! : concat(pieces, have);
      pieces = [all];
      const total = HEADER + new DataView(all.buffer, all.byteOffset).getUint32(4, true);
      if (have < total) {
        need = total;
        break;
      }
      yield decode(all.subarray(0, total));
      pieces = [all.subarray(total)];
      have -= total;
      need = HEADER;
    }
  }
  if (have > 0) throw new Error("The connection was cut in the middle of a message");
}

function concat(pieces: Uint8Array[], size: number): Uint8Array {
  const all = new Uint8Array(size);
  let offset = 0;
  for (const piece of pieces) {
    all.set(piece, offset);
    offset += piece.length;
  }
  return all;
}
