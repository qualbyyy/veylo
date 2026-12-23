import { useDocumentStore } from '../core/store';
import { getProjectDurationSec } from './timelineMath';

export interface TransportSnapshot {
  playing: boolean;
  playbackRate: number;
  loop: boolean;
  durationSec: number;
  fps: number;
}

type TimeListener = (timeSec: number) => void;
type TransportListener = (snapshot: TransportSnapshot) => void;

const MIN_RATE = -4;
const MAX_RATE = 4;
const MAX_FRAME_DELTA_SEC = 0.25;

function nowSec(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now() / 1000;
  }
  return Date.now() / 1000;
}

function hasRaf(): boolean {
  return typeof requestAnimationFrame === 'function';
}

export class PlaybackEngine {
  timeSec = 0;
  playing = false;
  playbackRate = 1;
  loop = false;
  durationSec = 5;
  fps = 30;
  rafId: number | null = null;
  lastFrameTs = 0;
  private buffering = false;

  private timeListeners = new Set<TimeListener>();
  private transportListeners = new Set<TransportListener>();
  private tickHandle: number | null = null;
  private usingRaf = false;

  getTimeSec(): number {
    return this.timeSec;
  }

  getTransport(): TransportSnapshot {
    return {
      playing: this.playing,
      playbackRate: this.playbackRate,
      loop: this.loop,
      durationSec: this.durationSec,
      fps: this.fps,
    };
  }

  syncDocumentMetrics(durationSec: number, fps: number): void {
    if (Number.isFinite(durationSec) && durationSec >= 0) {
      this.durationSec = durationSec;
    }
    if (Number.isFinite(fps) && fps > 0) {
      this.fps = fps;
    }
    const maxTime = Math.max(this.durationSec, 0);
    if (this.timeSec > maxTime) {
      this.timeSec = maxTime;
    }
    if (this.timeSec < 0) {
      this.timeSec = 0;
    }
    this.notifyTransport();
  }

  play(): void {
    if (this.playing) return;
    if (this.playbackRate === 0) {
      this.playbackRate = 1;
    }
    if (this.playbackRate > 0 && this.timeSec >= this.durationSec) {
      this.timeSec = 0;
    } else if (this.playbackRate < 0 && this.timeSec <= 0) {
      this.timeSec = Math.max(this.durationSec, 0);
    }
    this.playing = true;
    this.lastFrameTs = nowSec();
    this.startLoop();
    this.notifyTime();
    this.notifyTransport();
  }

  pause(): void {
    const wasPlaying = this.playing;
    this.playing = false;
    this.buffering = false;
    this.stopLoop();
    if (wasPlaying) {
      this.notifyTransport();
    }
  }

  setBuffering(buffering: boolean): void {
    if (this.buffering === buffering) return;
    this.buffering = buffering;
    this.lastFrameTs = nowSec();
  }

  togglePlay(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  seek(sec: number): void {
    if (!Number.isFinite(sec)) return;
    const maxTime = Math.max(this.durationSec, 0);
    this.timeSec = Math.max(0, Math.min(maxTime, sec));
    this.lastFrameTs = nowSec();
    this.notifyTime();
  }

  stepFrames(deltaFrames: number): void {
    if (!Number.isFinite(deltaFrames)) return;
    this.pause();
    const safeFps = this.fps > 0 ? this.fps : 30;
    this.seek(this.timeSec + deltaFrames / safeFps);
  }

  jumpToStart(): void {
    this.seek(0);
  }

  jumpToEnd(): void {
    this.seek(this.durationSec);
  }

  setLoop(loop: boolean): void {
    const next = Boolean(loop);
    if (this.loop === next) return;
    this.loop = next;
    this.notifyTransport();
  }

  setPlaybackRate(rate: number): void {
    if (!Number.isFinite(rate)) return;
    const clamped = Math.max(MIN_RATE, Math.min(MAX_RATE, rate));
    this.playbackRate = clamped;
    if (clamped === 0) {
      this.pause();
    }
    this.notifyTransport();
  }

  shuttleReverse(): void {
    if (this.playing && this.playbackRate < 0) {
      this.playbackRate = this.playbackRate === -1 ? -2 : -4;
      this.notifyTransport();
      return;
    }
    this.playbackRate = -1;
    if (this.playing) {
      this.notifyTransport();
    } else {
      this.play();
    }
  }

  shuttlePause(): void {
    this.playbackRate = 1;
    this.pause();
    this.notifyTransport();
  }

  shuttleForward(): void {
    if (this.playing && this.playbackRate > 0) {
      this.playbackRate = this.playbackRate === 1 ? 2 : 4;
      this.notifyTransport();
      return;
    }
    this.playbackRate = 1;
    if (this.playing) {
      this.notifyTransport();
    } else {
      this.play();
    }
  }

  subscribeTime(listener: TimeListener, emitCurrent = false): () => void {
    this.timeListeners.add(listener);
    if (emitCurrent) listener(this.timeSec);
    return () => {
      this.timeListeners.delete(listener);
    };
  }

  subscribeTransport(listener: TransportListener): () => void {
    this.transportListeners.add(listener);
    return () => {
      this.transportListeners.delete(listener);
    };
  }

  destroy(): void {
    this.playing = false;
    this.stopLoop();
    this.timeListeners.clear();
    this.transportListeners.clear();
  }

  private startLoop(): void {
    if (this.tickHandle !== null) return;
    this.scheduleFrame();
  }

  private scheduleFrame(): void {
    if (!this.playing || this.tickHandle !== null) return;
    const onFrame = () => {
      this.tickHandle = null;
      this.rafId = null;
      if (!this.playing) return;
      this.tick();
      if (this.playing) this.scheduleFrame();
    };
    if (hasRaf()) {
      this.usingRaf = true;
      const id = requestAnimationFrame(onFrame);
      this.rafId = id;
      this.tickHandle = id;
    } else {
      this.usingRaf = false;
      const id = globalThis.setTimeout(onFrame, 16) as unknown as number;
      this.rafId = id;
      this.tickHandle = id;
    }
  }

  private stopLoop(): void {
    if (this.tickHandle !== null) {
      if (this.usingRaf) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.tickHandle);
      } else {
        globalThis.clearTimeout(this.tickHandle as unknown as ReturnType<typeof setTimeout>);
      }
      this.tickHandle = null;
    }
    this.rafId = null;
  }

  private tick(): void {
    const now = nowSec();
    let delta = now - this.lastFrameTs;
    if (!Number.isFinite(delta) || delta < 0) delta = 0;
    if (delta > MAX_FRAME_DELTA_SEC) delta = MAX_FRAME_DELTA_SEC;
    this.lastFrameTs = now;

    if (this.buffering) {
      this.notifyTime();
      return;
    }

    const rate = this.playbackRate;
    if (rate === 0) {
      this.notifyTime();
      return;
    }

    let next = this.timeSec + delta * rate;
    if (rate > 0 && next >= this.durationSec) {
      if (this.loop && this.durationSec > 0) {
        next = next % this.durationSec;
      } else {
        this.timeSec = Math.max(this.durationSec, 0);
        this.playing = false;
        this.stopLoop();
        this.notifyTime();
        this.notifyTransport();
        return;
      }
    } else if (rate < 0 && next <= 0) {
      if (this.loop && this.durationSec > 0) {
        next = ((next % this.durationSec) + this.durationSec) % this.durationSec;
      } else {
        this.timeSec = 0;
        this.playing = false;
        this.stopLoop();
        this.notifyTime();
        this.notifyTransport();
        return;
      }
    }

    this.timeSec = Math.max(0, Math.min(Math.max(this.durationSec, 0), next));
    this.notifyTime();
  }

  private notifyTime(): void {
    const time = this.timeSec;
    for (const listener of Array.from(this.timeListeners)) {
      listener(time);
    }
  }

  private notifyTransport(): void {
    const snapshot = this.getTransport();
    for (const listener of Array.from(this.transportListeners)) {
      listener(snapshot);
    }
  }
}

export const playbackEngine = new PlaybackEngine();

let lastDoc = useDocumentStore.getState().doc;
let lastSessionId = useDocumentStore.getState().documentSessionId;

playbackEngine.syncDocumentMetrics(getProjectDurationSec(lastDoc), lastDoc.sequence.fps);

useDocumentStore.subscribe((state) => {
  if (state.documentSessionId !== lastSessionId) {
    lastSessionId = state.documentSessionId;
    playbackEngine.pause();
    playbackEngine.seek(0);
  }
  if (state.doc !== lastDoc) {
    lastDoc = state.doc;
    playbackEngine.syncDocumentMetrics(getProjectDurationSec(state.doc), state.doc.sequence.fps);
  }
});
