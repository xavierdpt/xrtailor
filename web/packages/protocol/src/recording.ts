// Several states together: { version, fps, frameCount, meshes }. In each mesh, `frames` holds
// the positions, one frame after another, or only one if the mesh never moves.
import { decode, encode } from "./codec.ts";

export interface RecordedMesh { name: string; vertexCount: number; triangles: Uint32Array; frames: Float32Array }
export interface Recording { version: 1; fps: number; frameCount: number; meshes: RecordedMesh[] }

/** A recording as the contents of a file. */
export const encodeRecording = (recording: Recording) => encode(recording);

export function decodeRecording(bytes: Uint8Array): Recording {
  const recording = decode(bytes) as Recording;
  if (recording.version !== 1) throw new TypeError(`Invalid recording: version ${recording.version} isn't supported`);
  for (const { name, vertexCount, frames } of recording.meshes) {
    const count = frames.length / 3 / vertexCount;
    if (count !== 1 && count !== recording.frameCount) {
      throw new TypeError(`Invalid recording: "${name}" has ${count} frames`);
    }
  }
  return recording;
}
