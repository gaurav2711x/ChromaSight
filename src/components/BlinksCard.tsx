import { useEffect, useRef, useState } from 'react';
import { useEasedNumber } from '../hooks/useEasedNumber';
import type { PlannedFeaturePreview } from '../types/signal';

interface BlinksCardProps {
  planned: PlannedFeaturePreview;
  active: boolean;
  emptyText?: string;
}

/**
 * Full Blinks preview card tagged "Preview, simulated".
 * Shows blinks/min (~17 typical at rest), a running blink count, and an eye-openness
 * (EAR) trace where a dip below 0.2 counts as one blink. Reported only as a fact about screen use.
 */
export function BlinksCard({ planned, active, emptyText }: BlinksCardProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 420, height: 92 });

  const easedBpm = useEasedNumber(active ? planned.blinksPerMin : null, 250);
  const hasReading = active && planned.blinksPerMin !== null;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 10) setSize({ width: Math.round(r.width), height: Math.max(76, Math.round(r.height)) });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const { width, height } = size;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const minEar = 0.05;
    const maxEar = 0.48;
    const toY = (v: number) => height - 10 - ((v - minEar) / (maxEar - minEar)) * (height - 20);

    // 0.2 blink threshold line
    const thY = toY(0.2);
    ctx.strokeStyle = '#E5486A';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, thY);
    ctx.lineTo(width, thY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#E5486A';
    ctx.font = '600 10px "IBM Plex Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('0.2 blink line', 6, thY - 4);

    const trace = active ? planned.earTrace : [];
    if (trace.length < 4) {
      ctx.fillStyle = '#56627A';
      ctx.font = '500 12px "IBM Plex Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(emptyText ?? 'Waiting for face signal…', width / 2, height / 2 - 4);
      return;
    }

    ctx.strokeStyle = '#3B3FD8';
    ctx.lineWidth = 2.0;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < trace.length; i++) {
      const x = (i / Math.max(1, trace.length - 1)) * width;
      const y = toY(Math.max(minEar, Math.min(maxEar, trace[i])));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }, [active, planned.earTrace, size, emptyText]);

  return (
    <section className="flex flex-col rounded-xl border border-[#E2E6F0] bg-[#FFFFFF] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-[#14203A]">Blinks</h2>
        <span className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 text-xs font-semibold text-[#3B3FD8]">
          Preview, simulated
        </span>
      </div>

      <div className="mt-3 flex min-h-[54px] flex-wrap items-end justify-between gap-3">
        {!active ? (
          <div className="text-lg font-medium text-[#56627A]">{emptyText ?? '—'}</div>
        ) : hasReading && easedBpm !== null ? (
          <>
            <div className="flex items-baseline gap-2 tabular-nums">
              <span className="text-4xl font-semibold tracking-tight text-[#14203A]">
                {Math.round(easedBpm)}
              </span>
              <span className="text-lg font-medium text-[#56627A]">blinks/min</span>
            </div>
            <div className="rounded-lg bg-[#F7F8FC] px-3 py-1.5 text-xs font-semibold text-[#14203A] tabular-nums">
              Count: {planned.totalBlinks}
            </div>
          </>
        ) : (
          <div>
            <div className="text-2xl font-semibold text-[#9A5300]">NO READING</div>
            <p className="mt-0.5 text-xs text-[#56627A]">{planned.blinksStatus}</p>
          </div>
        )}
      </div>

      <div ref={containerRef} className="mt-3 h-[84px] w-full rounded-lg bg-[#F7F8FC] px-2">
        <canvas
          ref={canvasRef}
          className="h-full w-full"
          aria-label="Simulated eye-openness trace with 0.2 blink threshold line"
        />
      </div>

      <p className="mt-2.5 text-xs leading-relaxed text-[#56627A]">
        About 17 blinks per minute is typical at rest. Each dip below 0.2 in eye openness counts as one blink (reported only as a fact about screen use).
      </p>
    </section>
  );
}
