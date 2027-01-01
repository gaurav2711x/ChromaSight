import { useEffect, useRef, useState } from 'react';
import type { ReadingSnapshot } from '../types/signal';

interface WaveformCanvasProps {
  snapshot: ReadingSnapshot;
  emptyMessage?: string;
}

/**
 * Live scrolling 10-second POS pulse waveform rendered crisply on <canvas>.
 */
export function WaveformCanvas({ snapshot, emptyMessage }: WaveformCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 640, height: 220 });
  const { diagnostics, hasReading } = snapshot;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        setSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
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

    const padLeft = 48;
    const padRight = 16;
    const padTop = 16;
    const padBottom = 28;
    const plotW = Math.max(20, width - padLeft - padRight);
    const plotH = Math.max(40, height - padTop - padBottom);
    const midY = padTop + plotH / 2;

    // Subtle time grid
    ctx.font = '500 11px "IBM Plex Sans", sans-serif';
    ctx.textAlign = 'center';
    for (let s = 0; s <= 10; s += 2) {
      const x = padLeft + (s / 10) * plotW;
      ctx.strokeStyle = '#EBEEF5';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + plotH);
      ctx.stroke();

      ctx.fillStyle = '#56627A';
      ctx.fillText(s === 10 ? 'Now' : `-${10 - s}s`, x, height - 8);
    }

    // Center zero line
    ctx.strokeStyle = '#D5DBE8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padLeft, midY);
    ctx.lineTo(padLeft + plotW, midY);
    ctx.stroke();

    // Left axis label
    ctx.fillStyle = '#56627A';
    ctx.textAlign = 'right';
    ctx.fillText('POS', padLeft - 8, midY + 4);

    const wave = diagnostics.posWave;
    if (!diagnostics.hasFace || wave.length < 4) {
      ctx.fillStyle = '#56627A';
      ctx.font = '500 13px "IBM Plex Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        emptyMessage ?? 'Waiting for face signal to draw pulse waveform…',
        padLeft + plotW / 2,
        midY - 8
      );
      return;
    }

    let maxAbs = 0;
    for (let i = 0; i < wave.length; i++) {
      const v = Math.abs(wave[i]);
      if (v > maxAbs) maxAbs = v;
    }
    const scale = Math.max(maxAbs * 1.18, 0.008);

    const totalSamples = 300;
    const startOffset = Math.max(0, totalSamples - wave.length);

    const traceColor = hasReading ? '#E5486A' : '#9A5300';
    ctx.strokeStyle = traceColor;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();

    let lastX = padLeft;
    let lastY = midY;
    for (let i = 0; i < wave.length; i++) {
      const x = padLeft + ((startOffset + i) / Math.max(1, totalSamples - 1)) * plotW;
      const y = midY - (wave[i] / scale) * (plotH * 0.42);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      lastX = x;
      lastY = y;
    }
    ctx.stroke();

    // Live head marker dot
    ctx.fillStyle = traceColor;
    ctx.beginPath();
    ctx.arc(lastX, lastY, 4, 0, Math.PI * 2);
    ctx.fill();
  }, [diagnostics, hasReading, size, emptyMessage]);

  return (
    <section className="flex flex-col rounded-xl border border-[#E2E6F0] bg-[#FFFFFF] p-4 sm:p-5">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-[#14203A]">
            Pulse waveform, last 10 s
          </h2>
          <p className="text-xs text-[#56627A]">
            Cleaned POS signal (simulated input, real POS calculation)
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
            hasReading
              ? 'bg-[#E6F5F0] text-[#0B7F62]'
              : 'bg-[#FEF3E6] text-[#9A5300]'
          }`}
        >
          <span aria-hidden="true">{hasReading ? '●' : '▲'}</span>
          {hasReading ? 'Live trace' : `Collecting (${diagnostics.usableSeconds.toFixed(1)}/9 s)`}
        </span>
      </div>

      <div ref={containerRef} className="h-[250px] w-full sm:h-[275px]">
        <canvas
          ref={canvasRef}
          className="h-full w-full"
          aria-label="Scrolling POS pulse waveform over the last 10 seconds"
        />
      </div>
    </section>
  );
}
