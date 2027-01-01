import { useEffect, useRef, useState } from 'react';
import { useEasedNumber } from '../hooks/useEasedNumber';
import type { PlannedFeaturePreview } from '../types/signal';

interface BreathingCardProps {
  planned: PlannedFeaturePreview;
  active: boolean;
  emptyText?: string;
}

/**
 * Full Breathing preview card tagged "Preview, simulated".
 * Shows a 12-18 breaths/min resting value ± range after 15 s of face time
 * (demo shortcut; real method needs 30-60 s), and NO READING while talking or moving.
 */
export function BreathingCard({ planned, active, emptyText }: BreathingCardProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 420, height: 92 });

  const easedBpm = useEasedNumber(active ? planned.breathingBpm : null, 250);
  const hasReading = active && planned.breathingBpm !== null;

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

    const midY = height / 2;
    ctx.strokeStyle = '#E2E6F0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(width, midY);
    ctx.stroke();

    const wave = active ? planned.breathingWave : [];
    if (wave.length < 4) {
      ctx.fillStyle = '#56627A';
      ctx.font = '500 12px "IBM Plex Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(emptyText ?? 'Waiting for face signal…', width / 2, midY + 4);
      return;
    }

    ctx.strokeStyle = hasReading ? '#0B7F62' : '#9A5300';
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < wave.length; i++) {
      const x = (i / Math.max(1, wave.length - 1)) * width;
      const y = midY - Math.max(-1.2, Math.min(1.2, wave[i])) * (height * 0.34);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }, [active, planned.breathingWave, hasReading, size, emptyText]);

  return (
    <section className="flex flex-col rounded-xl border border-[#E2E6F0] bg-[#FFFFFF] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-[#14203A]">Breathing</h2>
        <span className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 text-xs font-semibold text-[#3B3FD8]">
          Preview, simulated
        </span>
      </div>

      <div className="mt-3 min-h-[54px]">
        {!active ? (
          <div className="text-lg font-medium text-[#56627A]">{emptyText ?? '—'}</div>
        ) : hasReading && easedBpm !== null && planned.breathingUncertaintyBpm !== null ? (
          <div className="flex flex-wrap items-baseline gap-2 tabular-nums">
            <span className="text-4xl font-semibold tracking-tight text-[#14203A]">
              {Math.round(easedBpm)}
            </span>
            <span className="text-lg font-medium text-[#56627A]">
              ± {planned.breathingUncertaintyBpm} breaths/min
            </span>
          </div>
        ) : (
          <div>
            <div className="text-2xl font-semibold text-[#9A5300]">NO READING</div>
            <p className="mt-0.5 text-xs text-[#56627A]">{planned.breathingStatus}</p>
          </div>
        )}
      </div>

      <div ref={containerRef} className="mt-3 h-[84px] w-full rounded-lg bg-[#F7F8FC] px-2">
        <canvas
          ref={canvasRef}
          className="h-full w-full"
          aria-label="Slow simulated breathing wave"
        />
      </div>

      <p className="mt-2.5 text-xs leading-relaxed text-[#56627A]">
        Resting adult range: 12–18 breaths/min. Shown after 15 s of face time (demo shortcut; the real method needs 30–60 s). Shows NO READING while talking or moving.
      </p>
    </section>
  );
}
