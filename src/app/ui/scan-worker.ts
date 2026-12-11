// Reads camera frames in the background so the camera picture and the on-screen animation stay smooth.
// Frames arrive from the camera screen of this same page, are read here and never leave the browser.
import { readFrameRequest } from "../../lib/pixelqr/frame-message.ts";

const scope = self as unknown as {
  onmessage: ((e: MessageEvent) => void) | null;
  postMessage: (message: unknown) => void;
};

scope.onmessage = (e: MessageEvent) => {
  scope.postMessage(readFrameRequest(e.data));
};
