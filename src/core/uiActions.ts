type Listener = (clipId: string | null) => void;

let activePipetteClipId: string | null = null;
const pipetteListeners = new Set<Listener>();

export function getActivePipetteClipId(): string | null {
  return activePipetteClipId;
}

export function setActivePipetteClipId(clipId: string | null): void {
  if (activePipetteClipId === clipId) return;
  activePipetteClipId = clipId;
  for (const listener of pipetteListeners) {
    listener(clipId);
  }
}

export function subscribePipetteMode(listener: Listener): () => void {
  pipetteListeners.add(listener);
  return () => {
    pipetteListeners.delete(listener);
  };
}

let frameCaptureFn: (() => string | null) | null = null;

export function registerFrameCapture(fn: (() => string | null) | null): void {
  frameCaptureFn = fn;
}

export function captureViewportFrameDataUrl(): string | null {
  return frameCaptureFn ? frameCaptureFn() : null;
}
