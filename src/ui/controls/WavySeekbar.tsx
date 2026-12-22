import { useEffect, useRef, useState } from 'react';
import { playbackEngine } from '../../engine/playbackEngine';

function buildWavePath(width: number, height: number, phase: number, amp: number): string {
  if (width <= 0) return '';
  const mid = height / 2;
  if (amp < 0.25) {
    return `M 0 ${mid.toFixed(1)} L ${width.toFixed(1)} ${mid.toFixed(1)}`;
  }
  const freq = (Math.PI * 2) / 34;
  const step = 4;
  let d = `M 0 ${(mid + Math.sin(phase) * amp).toFixed(2)}`;
  for (let x = step; x <= width; x += step) {
    const edgeFade = Math.min(1, x / 10, (width - x) / 10);
    const y = mid + Math.sin(x * freq + phase) * amp * Math.max(0, edgeFade);
    d += ` L ${x.toFixed(1)} ${y.toFixed(2)}`;
  }
  return d;
}

export function WavySeekbar({
  durationSec,
  playing,
  className = '',
}: {
  durationSec: number;
  playing: boolean;
  className?: string;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const pathRef = useRef<SVGPathElement | null>(null);
  const restLineRef = useRef<SVGLineElement | null>(null);
  const handleRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const ratioRef = useRef(0);
  const phaseRef = useRef(0);
  const ampRef = useRef(playing ? 4.2 : 0);
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const durationRef = useRef(durationSec);
  durationRef.current = durationSec;

  useEffect(() => {
    const paint = () => {
      const box = trackRef.current;
      const w = box ? Math.max(80, box.clientWidth) : 240;
      const h = 20;
      const svg = svgRef.current;
      if (svg) {
        svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      }
      const ratio = Math.max(0, Math.min(1, ratioRef.current));
      const handleX = Math.max(2, Math.min(w - 2, ratio * w));
      const activeEnd = Math.max(0, handleX - 6);
      const restStart = Math.min(w - 3, handleX + 6);

      if (pathRef.current) {
        pathRef.current.setAttribute('d', buildWavePath(activeEnd, h, phaseRef.current, ampRef.current));
      }
      if (restLineRef.current) {
        restLineRef.current.setAttribute('x1', String(restStart));
        restLineRef.current.setAttribute('x2', String(Math.max(restStart, w - 3)));
      }
      if (handleRef.current) {
        handleRef.current.style.left = `${handleX}px`;
      }
    };

    const syncFromTime = (t: number) => {
      const dur = durationRef.current;
      ratioRef.current = dur > 0.01 ? Math.max(0, Math.min(1, t / dur)) : 0;
      paint();
    };

    const unsub = playbackEngine.subscribeTime(syncFromTime, true);

    let rafId = 0;
    let lastTs = 0;
    const tick = (ts: number) => {
      const dt = lastTs > 0 ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
      lastTs = ts;
      const targetAmp = playingRef.current ? 4.2 : 0;
      const nextAmp = ampRef.current + (targetAmp - ampRef.current) * Math.min(1, dt * 8);
      ampRef.current = nextAmp;
      if (playingRef.current) {
        phaseRef.current -= dt * 4.4;
      }
      paint();
      if (playingRef.current || Math.abs(targetAmp - nextAmp) > 0.08) {
        rafId = requestAnimationFrame(tick);
      } else {
        ampRef.current = targetAmp;
        paint();
      }
    };

    if (playing || Math.abs((playing ? 4.2 : 0) - ampRef.current) > 0.08) {
      rafId = requestAnimationFrame(tick);
    }

    const observer =
      typeof ResizeObserver !== 'undefined' && trackRef.current
        ? new ResizeObserver(() => paint())
        : null;
    if (observer && trackRef.current) {
      observer.observe(trackRef.current);
    }

    return () => {
      unsub();
      if (rafId) cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  }, [playing]);

  const seekAtClientX = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const dur = Math.max(0.1, durationRef.current);
    playbackEngine.seek(ratio * dur);
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label="Перемотка ролика"
      aria-valuemin={0}
      aria-valuemax={Math.max(0.1, Number(durationSec.toFixed(2)))}
      aria-valuenow={Number((ratioRef.current * durationSec).toFixed(2))}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          playbackEngine.stepFrames(-5);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          playbackEngine.stepFrames(5);
        } else if (e.key === 'Home') {
          e.preventDefault();
          playbackEngine.jumpToStart();
        } else if (e.key === 'End') {
          e.preventDefault();
          playbackEngine.jumpToEnd();
        }
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        setDragging(true);
        seekAtClientX(e.clientX);
        const onMove = (ev: PointerEvent) => seekAtClientX(ev.clientX);
        const onUp = () => {
          setDragging(false);
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      }}
      className={`group/wave relative flex h-6 min-w-[80px] flex-1 cursor-pointer select-none items-center outline-none focus-visible:ring-2 focus-visible:ring-[var(--m-primary)] rounded-full ${className}`}
    >
      <svg
        ref={svgRef}
        viewBox="0 0 240 20"
        preserveAspectRatio="none"
        className="block h-5 w-full overflow-visible"
      >
        <path
          ref={pathRef}
          d="M 0 10 L 0 10"
          fill="none"
          stroke="var(--m-primary)"
          strokeWidth={3.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <line
          ref={restLineRef}
          x1={8}
          y1={10}
          x2={237}
          y2={10}
          stroke="var(--bg-field)"
          strokeWidth={3.5}
          strokeLinecap="round"
        />
      </svg>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-[1px] top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[var(--m-primary)]/70"
      />
      <div
        ref={handleRef}
        aria-hidden="true"
        className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--m-primary)] transition-transform duration-100 ${
          dragging ? 'h-5 w-[4.5px] scale-y-110' : 'h-[18px] w-[3.5px] group-hover/wave:scale-y-105'
        }`}
        style={{ left: '2px' }}
      />
    </div>
  );
}
