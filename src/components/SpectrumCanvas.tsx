import { useEffect, useRef, useState } from 'react';
import { MAX_BAND_HZ, MIN_BAND_HZ } from '../dsp/fft';
import type { ReadingSnapshot } from '../types/signal';

interface SpectrumCanvasProps {
  snapshot: ReadingSnapshot;
  emptyMessage?: string;
}

/**
 * Frequency spectrum (Hann-windowed, zero-padded FFT) rendered sharply on <canvas>.
 * Fixes:
 * - Search band description moved into caption under chart title
 * - Only the peak value above the peak ("Peak 72 BPM"), ≥20% empty headroom, clamped inside edges
 * - Taller chart, x-axis in BPM (small Hz below), rotated y-axis "Signal strength"
 * - Labels small "2nd harmonic" peak when distinct inside the search band
 * - Redraws sharply on high-DPI displays and on container resize via ResizeObserver
 */
export function SpectrumCanvas({ snapshot, emptyMessage }: SpectrumCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 640, height: 270 });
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

    const isCompact = width < 440;
    const padLeft = isCompact ? 46 : 56;
    const padRight = 18;
    const padTop = 18;
    const padBottom = 42;
    const plotW = Math.max(20, width - padLeft - padRight);
    const plotH = Math.max(40, height - padTop - padBottom);

    // Reserve >22% empty headroom above peak line so labels never clip or crowd
    const peakMaxHeight = plotH * 0.74;

    const minBpm = 30;
    const maxBpm = 195;
    const toX = (bpm: number) => padLeft + ((bpm - minBpm) / (maxBpm - minBpm)) * plotW;
    const toY = (normPower: number) =>
      padTop + plotH - Math.max(0, Math.min(1, normPower)) * peakMaxHeight;

    // Shaded 42–180 BPM (0.7–3.0 Hz) search band
    const bandX1 = toX(MIN_BAND_HZ * 60);
    const bandX2 = toX(MAX_BAND_HZ * 60);
    ctx.fillStyle = 'rgba(59, 63, 216, 0.06)';
    ctx.fillRect(bandX1, padTop, bandX2 - bandX1, plotH);

    // Horizontal reference gridlines
    ctx.strokeStyle = '#E6E9F2';
    ctx.lineWidth = 1;
    for (const frac of [0.25, 0.5, 0.75, 1.0]) {
      const y = toY(frac);
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
    }

    // Search band edges
    ctx.strokeStyle = 'rgba(59, 63, 216, 0.35)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bandX1, padTop);
    ctx.lineTo(bandX1, padTop + plotH);
    ctx.moveTo(bandX2, padTop);
    ctx.lineTo(bandX2, padTop + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    // Axes
    ctx.strokeStyle = '#CBD3E3';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(padLeft, padTop);
    ctx.lineTo(padLeft, padTop + plotH);
    ctx.lineTo(padLeft + plotW, padTop + plotH);
    ctx.stroke();

    // Y-axis title ("Signal strength")
    ctx.save();
    ctx.translate(16, padTop + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#56627A';
    ctx.font = '600 12px "IBM Plex Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Signal strength', 0, 0);
    ctx.restore();

    // X-axis ticks: BPM primary, Hz small secondary
    const bpmTicks = isCompact ? [45, 90, 135, 180] : [45, 60, 90, 120, 150, 180];
    ctx.textAlign = 'center';
    for (const bpm of bpmTicks) {
      const x = toX(bpm);
      ctx.strokeStyle = '#CBD3E3';
      ctx.beginPath();
      ctx.moveTo(x, padTop + plotH);
      ctx.lineTo(x, padTop + plotH + 5);
      ctx.stroke();

      ctx.fillStyle = '#14203A';
      ctx.font = '600 12px "IBM Plex Sans", sans-serif';
      ctx.fillText(`${bpm}`, x, padTop + plotH + 19);

      ctx.fillStyle = '#56627A';
      ctx.font = '400 10px "IBM Plex Sans", sans-serif';
      ctx.fillText(`${(bpm / 60).toFixed(1)} Hz`, x, padTop + plotH + 33);
    }

    const bins = diagnostics.spectrum;
    if (!bins || bins.length < 4) {
      ctx.fillStyle = '#56627A';
      ctx.font = '500 13px "IBM Plex Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        emptyMessage ?? 'Start the camera and face forward to view the spectrum.',
        padLeft + plotW / 2,
        padTop + plotH / 2
      );
      return;
    }

    // Filled area inside search band
    ctx.beginPath();
    let started = false;
    let firstX = bandX1;
    let lastX = bandX2;
    for (const bin of bins) {
      if (!bin.inSearchBand) continue;
      if (bin.bpm < minBpm || bin.bpm > maxBpm) continue;
      const x = toX(bin.bpm);
      const y = toY(bin.normalizedPower);
      if (!started) {
        firstX = x;
        ctx.moveTo(x, padTop + plotH);
        ctx.lineTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
      lastX = x;
    }
    if (started) {
      ctx.lineTo(lastX, padTop + plotH);
      ctx.lineTo(firstX, padTop + plotH);
      ctx.closePath();
      ctx.fillStyle = hasReading ? 'rgba(59, 63, 216, 0.14)' : 'rgba(154, 83, 0, 0.12)';
      ctx.fill();
    }

    // Main spectrum curve
    ctx.strokeStyle = hasReading ? '#3B3FD8' : '#9A5300';
    ctx.lineWidth = 2.1;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let lineStarted = false;
    for (const bin of bins) {
      if (bin.bpm < minBpm || bin.bpm > maxBpm) continue;
      const x = toX(bin.bpm);
      const y = toY(bin.normalizedPower);
      if (!lineStarted) {
        ctx.moveTo(x, y);
        lineStarted = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();

    const drawClampedLabel = (
      text: string,
      anchorX: number,
      topY: number,
      fg: string,
      bg: string,
      border: string,
      fontSize: number
    ) => {
      ctx.font = `600 ${fontSize}px "IBM Plex Sans", sans-serif`;
      const tw = ctx.measureText(text).width;
      const boxW = tw + 14;
      const boxH = fontSize + 10;
      const clampedX = Math.max(
        padLeft + 4,
        Math.min(padLeft + plotW - boxW - 4, anchorX - boxW / 2)
      );
      const clampedY = Math.max(padTop + 2, topY);

      ctx.fillStyle = bg;
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(clampedX, clampedY, boxW, boxH, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, clampedX + boxW / 2, clampedY + boxH / 2 + 0.5);

      return { left: clampedX, right: clampedX + boxW, top: clampedY, bottom: clampedY + boxH };
    };

    let peakBox: { left: number; right: number; top: number; bottom: number } | null = null;
    if (diagnostics.peakBpm !== null && diagnostics.peakFreqHz !== null) {
      const px = toX(diagnostics.peakBpm);
      const peakY = toY(1.0);
      const peakColor = hasReading ? '#3B3FD8' : '#9A5300';

      ctx.strokeStyle = peakColor;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(px, peakY);
      ctx.lineTo(px, padTop + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = peakColor;
      ctx.beginPath();
      ctx.arc(px, peakY, 5, 0, Math.PI * 2);
      ctx.fill();

      const labelText = `Peak ${Math.round(diagnostics.peakBpm)} BPM`;
      peakBox = drawClampedLabel(
        labelText,
        px,
        peakY - 30,
        '#FFFFFF',
        peakColor,
        peakColor,
        12
      );

      // Label small "2nd harmonic" peak when distinct inside the search band
      const harmonicTargetBpm = diagnostics.peakBpm * 2;
      if (harmonicTargetBpm <= MAX_BAND_HZ * 60 - 6 && harmonicTargetBpm >= MIN_BAND_HZ * 60 + 6) {
        let bestHarmonic = null;
        for (const b of bins) {
          if (!b.inSearchBand) continue;
          if (Math.abs(b.bpm - harmonicTargetBpm) <= 8) {
            if (!bestHarmonic || b.normalizedPower > bestHarmonic.normalizedPower) {
              bestHarmonic = b;
            }
          }
        }
        if (bestHarmonic && bestHarmonic.normalizedPower >= 0.015) {
          const hx = toX(bestHarmonic.bpm);
          const hy = toY(bestHarmonic.normalizedPower);
          const estimatedLabelW = 92;
          const hLeft = Math.max(padLeft + 4, Math.min(padLeft + plotW - estimatedLabelW - 4, hx - estimatedLabelW / 2));
          const hRight = hLeft + estimatedLabelW;
          const overlapsPeak =
            peakBox !== null && !(hRight + 6 < peakBox.left || hLeft - 6 > peakBox.right) && Math.abs(hy - 28 - peakBox.top) < 28;

          ctx.fillStyle = '#E5486A';
          ctx.beginPath();
          ctx.arc(hx, hy, 4, 0, Math.PI * 2);
          ctx.fill();

          if (!overlapsPeak) {
            drawClampedLabel(
              '2nd harmonic',
              hx,
              Math.min(padTop + plotH - 26, hy - 28),
              '#14203A',
              '#FFFFFF',
              '#CBD3E3',
              11
            );
          }
        }
      }
    }
  }, [diagnostics, hasReading, size, emptyMessage]);

  return (
    <section className="flex flex-col rounded-xl border border-[#E2E6F0] bg-[#FFFFFF] p-4 sm:p-5">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-[#14203A]">
            Frequency spectrum (FFT)
          </h2>
          <p className="text-xs text-[#56627A]">
            Search band: 42–180 BPM (0.7–3.0 Hz) · simulated signal processed with real Hann zero-padded FFT
          </p>
        </div>

        <span className="rounded-full bg-[#F7F8FC] px-2.5 py-1 text-xs font-medium text-[#56627A] tabular-nums">
          {diagnostics.snrDb !== null
            ? `SNR ${diagnostics.snrDb.toFixed(1)} dB · 4.0 dB gate`
            : '4.0 dB quality gate'}
        </span>
      </div>

      <div ref={containerRef} className="h-[250px] w-full sm:h-[275px]">
        <canvas
          ref={canvasRef}
          className="h-full w-full"
          aria-label="Frequency spectrum chart in beats per minute with Peak and 2nd harmonic markers"
        />
      </div>
    </section>
  );
}
