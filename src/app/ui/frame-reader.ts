import { readFrameRequest, type FrameResult } from "../../lib/pixelqr/frame-message.ts";

// Hands camera frames to a background worker. If a worker cannot be started (an old browser, a blocked script) the same
// reading is done on the page itself: slower, and the picture may stutter, but scanning still works.

export type FrameReader = {
  read(frame: ImageData): Promise<FrameResult>;
  close(): void;
};

export function createFrameReader(): FrameReader {
  let worker: Worker | null = null;
  let counter = 0;
  const waiting = new Map<number, (r: FrameResult) => void>();

  function fallBack() {
    worker?.terminate();
    worker = null;
    for (const [id, resolve] of waiting) resolve({ id, found: false });
    waiting.clear();
  }

  try {
    worker = new Worker(new URL("./scan-worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<FrameResult>) => {
      const resolve = waiting.get(e.data.id);
      if (resolve) {
        waiting.delete(e.data.id);
        resolve(e.data);
      }
    };
    worker.onerror = fallBack;
    worker.onmessageerror = fallBack;
  } catch {
    worker = null;
  }

  return {
    read(frame) {
      const id = ++counter;
      const buffer = frame.data.buffer as ArrayBuffer;
      if (worker) {
        return new Promise<FrameResult>((resolve) => {
          waiting.set(id, resolve);
          worker?.postMessage({ id, width: frame.width, height: frame.height, buffer }, [buffer]);
        });
      }
      return Promise.resolve(readFrameRequest({ id, width: frame.width, height: frame.height, buffer }));
    },
    close() {
      worker?.terminate();
      worker = null;
      for (const [id, resolve] of waiting) resolve({ id, found: false });
      waiting.clear();
    },
  };
}
