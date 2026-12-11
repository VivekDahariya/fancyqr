import { partsFromFrame } from "./codec.ts";

// The message format between the camera screen and the background worker that reads frames, kept apart from the
// worker itself so it can be tested. Everything arriving here is checked: the worker never trusts a size it is told.

export const MAX_FRAME_SIDE = 4096;

export type FrameRequest = { id: number; width: number; height: number; buffer: ArrayBuffer };

export type FrameResult =
  | { id: number; found: false }
  | { id: number; found: true; token: string; drawing: string; corners: { x: number; y: number }[] };

export function readFrameRequest(msg: unknown): FrameResult {
  const m = msg as Partial<FrameRequest> | null;
  const id = m && typeof m.id === "number" ? m.id : -1;
  if (
    !m ||
    !Number.isInteger(m.width) ||
    !Number.isInteger(m.height) ||
    (m.width as number) < 1 ||
    (m.height as number) < 1 ||
    (m.width as number) > MAX_FRAME_SIDE ||
    (m.height as number) > MAX_FRAME_SIDE ||
    !(m.buffer instanceof ArrayBuffer) ||
    m.buffer.byteLength !== (m.width as number) * (m.height as number) * 4
  ) {
    return { id, found: false };
  }
  const parts = partsFromFrame({ width: m.width as number, height: m.height as number, data: new Uint8ClampedArray(m.buffer) });
  if (!parts.ok) return { id, found: false };
  return { id, found: true, token: parts.value.token, drawing: parts.value.drawing, corners: parts.value.corners };
}
