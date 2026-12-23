import { beforeEach, describe, expect, it } from 'vitest';
import {
  addAsset,
  addClip,
  addMarker,
  addTrack,
  duplicateClips,
  redoCommand,
  removeAssets,
  removeClips,
  removeTrack,
  renameDocument,
  replaceClipSnapshots,
  resetDocument,
  runCommandBatch,
  splitClipAtTime,
  splitClipsAtPlayhead,
  trimClip,
  undoCommand,
  updateClip,
  updateSequenceSettings,
} from '../src/core/commands';
import { parseDocumentBytes, serializeDocument } from '../src/core/documentFile';
import { pauseHistory, resumeHistory, useDocumentStore } from '../src/core/store';

describe('TimlineDocument CRUD, Undo/Redo & .timline IO', () => {
  beforeEach(() => {
    resetDocument({ name: 'Test Edit', empty: true });
  });

  it('retimes the trimmed source range and preserves its position', () => {
    const asset = addAsset({ name: 'clip.mp4', kind: 'video', sourcePath: '/clip.mp4', durationSec: 3 });
    const clip = addClip({ assetId: asset.id, kind: 'video', startSec: 1, sourceInSec: 0.5, durationSec: 2 });

    expect(updateClip(clip.id, { speed: 2 })).toMatchObject({ startSec: 1, sourceInSec: 0.5, durationSec: 1 });
    expect(updateClip(clip.id, { speed: 0.5 })?.durationSec).toBe(4);
    undoCommand();
    expect(useDocumentStore.getState().doc.clips[0]).toMatchObject({ durationSec: 1, speed: 2 });
  });

  it('supports tracks, assets, clips, split, trim, duplicate, markers and Undo/Redo', () => {
    const asset = addAsset({
      name: 'intro.mp4',
      kind: 'video',
      sourcePath: '/media/intro.mp4',
      durationSec: 12,
      width: 1920,
      height: 1080,
      fps: 30,
    });
    expect(useDocumentStore.getState().doc.assets).toHaveLength(1);

    const clip = addClip({
      assetId: asset.id,
      kind: 'video',
      name: 'Intro Shot',
      startSec: 1,
      durationSec: 6,
    });
    expect(useDocumentStore.getState().doc.clips).toHaveLength(1);
    expect(useDocumentStore.getState().isDirty).toBe(true);

    updateClip(clip.id, { name: 'Intro Shot A', transform: { opacity: 0.8, scale: 1.1 } });
    expect(useDocumentStore.getState().doc.clips[0].name).toBe('Intro Shot A');
    expect(useDocumentStore.getState().doc.clips[0].transform.opacity).toBe(0.8);

    // Trim left edge from 1s -> 2s advances sourceInSec by 1s and reduces duration by 1s
    const trimmed = trimClip(clip.id, 'left', 2);
    expect(trimmed?.startSec).toBe(2);
    expect(trimmed?.durationSec).toBe(5);
    expect(trimmed?.sourceInSec).toBe(1);

    // Split clip at 4.5s into 2.5s + 2.5s
    const split = splitClipAtTime(clip.id, 4.5);
    expect(split).not.toBeNull();
    expect(split?.left.durationSec).toBe(2.5);
    expect(split?.right.startSec).toBe(4.5);
    expect(split?.right.durationSec).toBe(2.5);
    expect(split?.right.sourceInSec).toBe(3.5);
    expect(useDocumentStore.getState().doc.clips).toHaveLength(2);

    const dup = duplicateClips([split!.right.id]);
    expect(dup).toHaveLength(1);
    expect(dup[0].startSec).toBe(7);

    const marker = addMarker({ timeSec: 4.5, label: 'Cut' });
    expect(useDocumentStore.getState().doc.markers).toHaveLength(1);
    expect(marker.label).toBe('Cut');

    renameDocument('Final Cut');
    expect(useDocumentStore.getState().doc.name).toBe('Final Cut');
    expect(undoCommand(1)).toBe(1);
    expect(useDocumentStore.getState().doc.name).toBe('Test Edit');
    expect(redoCommand(1)).toBe(1);
    expect(useDocumentStore.getState().doc.name).toBe('Final Cut');

    const extraTrack = addTrack({ name: 'A2 · SFX', kind: 'audio' });
    expect(removeTrack(extraTrack.id)).toBe(true);

    expect(removeClips([dup[0].id])).toBe(1);
    expect(removeAssets([asset.id])).toBe(1);
    expect(useDocumentStore.getState().doc.clips).toHaveLength(0);
  });

  it('addClip applies normalized titleStyle and transform presets', () => {
    const clip = addClip({
      kind: 'title',
      name: 'Нижняя плашка',
      text: 'Имя · Должность',
      durationSec: 4,
      titleStyle: {
        fontFamily: 'Lytkin',
        fontSizePct: 4.0,
        fontWeight: 600,
        align: 'left',
        backgroundColor: '#111114',
        backgroundOpacity: 0.86,
        outlineWidth: 0,
        shadow: true,
        accentBar: true,
      },
      transform: { x: -461, y: 302 },
    });
    expect(clip.titleStyle?.fontFamily).toBe('Lytkin');
    expect(clip.titleStyle?.fontSizePct).toBe(4);
    expect(clip.titleStyle?.align).toBe('left');
    expect(clip.titleStyle?.accentBar).toBe(true);
    expect(clip.titleStyle?.outlineWidth).toBe(0);
    expect(clip.transform.x).toBe(-461);
    expect(clip.transform.y).toBe(302);
    expect(clip.transform.scale).toBe(1);
    expect(useDocumentStore.getState().doc.clips[0].titleStyle?.fontFamily).toBe('Lytkin');
  });

  it('runCommandBatch creates exactly 1 Undo step and rolls back on error', () => {
    runCommandBatch(() => {
      addClip({ name: 'One', kind: 'color', startSec: 0, durationSec: 2 });
      addClip({ name: 'Two', kind: 'title', startSec: 2, durationSec: 3, text: 'Hello' });
      addClip({ name: 'Three', kind: 'color', startSec: 5, durationSec: 2 });
    });

    expect(useDocumentStore.getState().doc.clips).toHaveLength(3);
    expect(useDocumentStore.temporal.getState().pastStates).toHaveLength(1);

    expect(() => {
      runCommandBatch(() => {
        addClip({ name: 'Should rollback', kind: 'color' });
        throw new Error('Batch failure');
      });
    }).toThrow('Batch failure');

    expect(useDocumentStore.getState().doc.clips).toHaveLength(3);
    expect(undoCommand(1)).toBe(1);
    expect(useDocumentStore.getState().doc.clips).toHaveLength(0);
  });

  it('pauseHistory / resumeHistory suppresses intermediate snapshots', () => {
    pauseHistory();
    addClip({ name: 'Step 1', kind: 'color' });
    addClip({ name: 'Step 2', kind: 'color' });
    resumeHistory();

    expect(useDocumentStore.getState().doc.clips).toHaveLength(2);
    expect(useDocumentStore.temporal.getState().pastStates).toHaveLength(0);
  });

  it('ripple trim shifts following clips on the same track for both edges', () => {
    const clipA = addClip({ name: 'A', kind: 'color', startSec: 0, durationSec: 4 });
    const clipB = addClip({ name: 'B', kind: 'color', startSec: 4, durationSec: 3 });
    const clipC = addClip({ name: 'C', kind: 'color', startSec: 9, durationSec: 2 });
    const snapshots = useDocumentStore.getState().doc.clips.map((c) => ({
      id: c.id,
      startSec: c.startSec,
      durationSec: c.durationSec,
      sourceInSec: c.sourceInSec,
      trackId: c.trackId,
    }));

    const trimmedRight = trimClip(clipA.id, 'right', 3, { ripple: true });
    expect(trimmedRight?.durationSec).toBe(3);
    let clips = useDocumentStore.getState().doc.clips;
    expect(clips.find((c) => c.id === clipB.id)?.startSec).toBe(3);
    expect(clips.find((c) => c.id === clipC.id)?.startSec).toBe(8);

    replaceClipSnapshots(snapshots);
    clips = useDocumentStore.getState().doc.clips;
    expect(clips.find((c) => c.id === clipA.id)?.durationSec).toBe(4);
    expect(clips.find((c) => c.id === clipB.id)?.startSec).toBe(4);
    expect(clips.find((c) => c.id === clipC.id)?.startSec).toBe(9);

    resetDocument({ name: 'Ripple Left', empty: true });
    const leftA = addClip({ name: 'A', kind: 'color', startSec: 2, durationSec: 4, sourceInSec: 2 });
    const leftB = addClip({ name: 'B', kind: 'color', startSec: 6, durationSec: 3 });

    const trimmedLeft = trimClip(leftA.id, 'left', 3, { ripple: true });
    expect(trimmedLeft?.startSec).toBe(2);
    expect(trimmedLeft?.durationSec).toBe(3);
    expect(trimmedLeft?.sourceInSec).toBe(3);
    clips = useDocumentStore.getState().doc.clips;
    expect(clips.find((c) => c.id === leftB.id)?.startSec).toBe(5);

    replaceClipSnapshots([
      { id: leftA.id, startSec: 2, durationSec: 4, sourceInSec: 2, trackId: leftA.trackId },
      { id: leftB.id, startSec: 6, durationSec: 3, sourceInSec: 0, trackId: leftB.trackId },
    ]);
    const extendedLeft = trimClip(leftA.id, 'left', 1, { ripple: true });
    expect(extendedLeft?.startSec).toBe(2);
    expect(extendedLeft?.durationSec).toBe(5);
    expect(extendedLeft?.sourceInSec).toBe(1);
    clips = useDocumentStore.getState().doc.clips;
    expect(clips.find((c) => c.id === leftB.id)?.startSec).toBe(7);
  });

  it('splitClipsAtPlayhead splits selected spanning clips and falls back to topmost unlocked', () => {
    const video = addClip({ name: 'V', kind: 'color', startSec: 0, durationSec: 8 });
    const title = addClip({ name: 'T', kind: 'title', startSec: 1, durationSec: 5, text: 'Hi' });
    useDocumentStore.getState().setSelectedClipIds([video.id, title.id]);

    const splitSelected = splitClipsAtPlayhead(3);
    expect(splitSelected).toHaveLength(2);
    expect(useDocumentStore.getState().doc.clips).toHaveLength(4);
    expect(undoCommand(1)).toBe(1);
    expect(useDocumentStore.getState().doc.clips).toHaveLength(2);

    useDocumentStore.getState().setSelectedClipIds([]);
    const splitTopmost = splitClipsAtPlayhead(5);
    expect(splitTopmost).toHaveLength(1);
    const clips = useDocumentStore.getState().doc.clips;
    expect(clips.filter((c) => c.trackId === title.trackId)).toHaveLength(2);
    expect(clips.filter((c) => c.trackId === video.trackId)).toHaveLength(1);
  });

  it('round-trips serializeDocument <-> parseDocumentBytes and rejects invalid data', () => {
    updateSequenceSettings({ width: 1280, height: 720, fps: 60 });
    addClip({
      name: 'Hero Title',
      kind: 'title',
      color: '#10b981',
      text: 'Timline 60fps',
      notes: 'intro',
    });
    const bytes = serializeDocument(useDocumentStore.getState().doc);
    const parsed = parseDocumentBytes(bytes);

    expect(parsed.version).toBe(1);
    expect(parsed.name).toBe('Test Edit');
    expect(parsed.sequence.width).toBe(1280);
    expect(parsed.sequence.fps).toBe(60);
    expect(parsed.clips).toHaveLength(1);
    expect(parsed.clips[0].text).toBe('Timline 60fps');

    expect(() => parseDocumentBytes(new TextEncoder().encode('{broken'))).toThrow();
    expect(() =>
      parseDocumentBytes(
        new TextEncoder().encode(JSON.stringify({ version: 2, name: 'X', tracks: [], clips: [] }))
      )
    ).toThrow(/версия/i);
  });
});
