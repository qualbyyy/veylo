import { beforeEach, describe, expect, it } from 'vitest';
import {
  addClip, copyClips, copyClipStyle, duplicateClips, pasteClipsAtTime, pasteClipStyle,
  redoCommand, resetDocument, splitClipAtTime, undoCommand, updateClip,
} from '../src/core/commands';
import { parseDocumentBytes, serializeDocument } from '../src/core/documentFile';
import { DEFAULT_CLIP_MASK, normalizeClipMask } from '../src/core/effects';
import { useDocumentStore } from '../src/core/store';

describe('clip mask settings', () => {
  beforeEach(() => resetDocument({ empty: true }));

  it('fills defaults, clamps all numeric ranges and handles invalid values', () => {
    expect(normalizeClipMask()).toEqual(DEFAULT_CLIP_MASK);
    expect(normalizeClipMask({ shape: 'triangle' as never, width: NaN, height: Infinity })).toEqual(DEFAULT_CLIP_MASK);
    expect(normalizeClipMask({
      enabled: true, shape: 'linear', invert: true,
      centerX: -1, centerY: 1, width: 0, height: 3, feather: -0.1, angleDeg: 200,
    })).toEqual({
      enabled: true, shape: 'linear', invert: true,
      centerX: -0.5, centerY: 0.5, width: 0.05, height: 1.5, feather: 0, angleDeg: 180,
    });
  });

  it('merges partial updates, preserves Undo/Redo and round trips through a project file', () => {
    const original = addClip({ mask: { enabled: true, shape: 'rect', width: 2 } });
    expect(original.mask).toEqual({ ...DEFAULT_CLIP_MASK, enabled: true, shape: 'rect', width: 1.5 });
    const updated = updateClip(original.id, { mask: { invert: true, feather: 0.25 } })!;
    expect(updated.mask).toEqual({ ...original.mask, invert: true, feather: 0.25 });
    expect(undoCommand()).toBe(1);
    expect(useDocumentStore.getState().doc.clips[0].mask).toEqual(original.mask);
    expect(redoCommand()).toBe(1);
    const legacy = addClip();
    const saved = parseDocumentBytes(serializeDocument(useDocumentStore.getState().doc));
    expect(saved.clips.find((clip) => clip.id === updated.id)?.mask).toEqual(updated.mask);
    expect(saved.clips.find((clip) => clip.id === legacy.id)?.mask).toBeUndefined();
  });

  it('copies the mask with split, duplicate, clipboard and style commands', () => {
    const source = addClip({ durationSec: 4, mask: { enabled: true, shape: 'linear', angleDeg: -35 } });
    const target = addClip({ startSec: 10, mask: { width: 1.1, shape: 'rect' } });
    expect(copyClipStyle(source.id)).toBe(true);
    updateClip(source.id, { mask: { enabled: false } });
    expect(pasteClipStyle([target.id])).toBe(1);
    const styled = useDocumentStore.getState().doc.clips.find((clip) => clip.id === target.id)!;
    expect(styled.mask).toEqual(source.mask);
    expect(styled.mask).not.toBe(source.mask);
    const { left, right } = splitClipAtTime(target.id, 12)!;
    expect(copyClips([right.id])).toBe(1);
    for (const clip of [left, right, ...duplicateClips([left.id]), ...pasteClipsAtTime(20)]) {
      expect(clip.mask).toEqual(source.mask);
      expect(clip.mask).not.toBe(styled.mask);
    }
  });
});
