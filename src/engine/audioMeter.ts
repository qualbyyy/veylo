import { computeEnvelopeAlpha } from '../core/effects';
import type { MediaAsset, TimlineDocument } from '../core/types';
import { getActiveAudioClips } from './timelineMath';

export type WaveformPeaksLookup = (asset: MediaAsset) => readonly number[] | null | undefined;

export interface PlaybackAudioLevel {
  /** Расчётный линейный пик с учётом громкости клипа/дорожки и фейдов. */
  peak: number;
  /** Нормализованный уровень 0..1 для индикатора. */
  level: number;
  /** Перегрузка: расчётный пик выше 0.99. */
  clipping: boolean;
  /** Есть активный слышимый клип с декодированными пиками. */
  hasSignal: boolean;
}

export function lookupWaveformPeakAt(
  peaks: readonly number[] | null | undefined,
  localTimeSec: number,
  durationSec: number
): number {
  if (!peaks || peaks.length === 0) return 0;
  const dur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  const ratio =
    dur > 0 && Number.isFinite(localTimeSec)
      ? Math.max(0, Math.min(1, localTimeSec / dur))
      : 0;
  const index = Math.min(peaks.length - 1, Math.floor(ratio * peaks.length));
  const value = peaks[index];
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

export function estimatePlaybackAudioLevel(
  doc: TimlineDocument,
  timeSec: number,
  lookupPeaks: WaveformPeaksLookup
): PlaybackAudioLevel {
  if (!Number.isFinite(timeSec)) {
    return { peak: 0, level: 0, clipping: false, hasSignal: false };
  }
  const layers = getActiveAudioClips(doc, timeSec);
  let peak = 0;
  let hasSignal = false;
  for (const layer of layers) {
    if (!layer.isAudible || !layer.asset) continue;
    const peaks = lookupPeaks(layer.asset);
    if (!peaks || peaks.length === 0) continue;
    hasSignal = true;
    const localOnTimeline = Math.max(0, timeSec - layer.clip.startSec);
    const envelope = computeEnvelopeAlpha(
      localOnTimeline,
      layer.clip.durationSec,
      layer.clip.fade,
      layer.clip.transitionIn
    );
    const gain = layer.effectiveVolume * envelope;
    if (gain <= 0) continue;
    const samplePeak = lookupWaveformPeakAt(
      peaks,
      layer.localTimeSec,
      layer.asset.durationSec
    );
    const value = samplePeak * gain;
    if (value > peak) peak = value;
  }
  const level = Math.max(0, Math.min(1, peak));
  return { peak, level, clipping: peak > 0.99, hasSignal };
}
