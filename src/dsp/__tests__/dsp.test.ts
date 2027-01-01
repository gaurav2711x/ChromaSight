import { describe, expect, it } from 'vitest';
import { analyzeSpectrum } from '../fft';
import { computeAllowedErrorBpm, runPipeline, SNR_GATE_DB } from '../pipeline';
import { computePos } from '../pos';
import { resampleEvenGrid } from '../resample';
import { SeededRng } from '../../simulator/rng';
import type { FrameSample } from '../../types/signal';

describe('DSP: even-grid resampling', () => {
  it('resamples irregular timestamps onto a uniform 30 Hz grid', () => {
    const samples = [
      { timestampMs: 0, rgb: [190, 150, 130] as [number, number, number] },
      { timestampMs: 40, rgb: [194, 154, 134] as [number, number, number] },
      { timestampMs: 70, rgb: [197, 157, 137] as [number, number, number] },
      { timestampMs: 100, rgb: [200, 160, 140] as [number, number, number] },
    ];
    const out = resampleEvenGrid(samples, 30, 10, 100);
    expect(out.r.length).toBeGreaterThanOrEqual(4);
    expect(out.timesSec[0]).toBeCloseTo(0, 5);
    expect(out.g[0]).toBeCloseTo(150, 5);
    expect(out.g[out.g.length - 1]).toBeCloseTo(160, 5);
    // Monotonic even spacing
    const step = out.timesSec[1] - out.timesSec[0];
    expect(step).toBeCloseTo(1 / 30, 5);
  });
});

describe('DSP: POS algorithm', () => {
  it('preserves pulse frequency while cancelling shared brightness changes', () => {
    const fs = 30;
    const durationSec = 10;
    const n = fs * durationSec;
    const pulseHz = 1.2; // 72 BPM
    const r: number[] = [];
    const g: number[] = [];
    const b: number[] = [];

    for (let i = 0; i < n; i++) {
      const t = i / fs;
      // Strong shared illumination swing (5x larger than pulse)
      const shared = 0.08 * Math.sin(2 * Math.PI * 0.4 * t) + 0.04 * Math.sin(2 * Math.PI * 1.9 * t);
      const p = 0.01 * Math.sin(2 * Math.PI * pulseHz * t);

      r.push(190 * (1 + shared + p * (0.33 / 0.77)));
      g.push(150 * (1 + shared + p * 1.0));
      b.push(130 * (1 + shared + p * (0.53 / 0.77)));
    }

    const pos = computePos(r, g, b, fs, 1.6);
    expect(pos.length).toBe(n);

    const spec = analyzeSpectrum(pos, fs);
    expect(spec.peakBpm).not.toBeNull();
    expect(Math.abs(spec.peakBpm! - 72)).toBeLessThan(1.5);
    expect(spec.snrDb!).toBeGreaterThan(SNR_GATE_DB);
  });

  it('produces near-zero output on pure shared brightness with zero pulse', () => {
    const fs = 30;
    const n = fs * 6;
    const r: number[] = [];
    const g: number[] = [];
    const b: number[] = [];

    for (let i = 0; i < n; i++) {
      const t = i / fs;
      const shared = 0.1 * Math.sin(2 * Math.PI * 1.3 * t);
      r.push(190 * (1 + shared));
      g.push(150 * (1 + shared));
      b.push(130 * (1 + shared));
    }

    const pos = computePos(r, g, b, fs, 1.6);
    const maxAbs = Math.max(...pos.map((v) => Math.abs(v)));
    expect(maxAbs).toBeLessThan(1e-6);
  });
});

describe('DSP: Hann-windowed FFT peak finding and 4 dB quality gate', () => {
  it('finds an exact sinusoid peak and reports ~±4–6 BPM half-width for a 10 s window', () => {
    const fs = 30;
    const n = fs * 10;
    const targetBpm = 84;
    const freqHz = targetBpm / 60;
    const signal = Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * freqHz * i) / fs));

    const result = analyzeSpectrum(signal, fs);
    expect(result.peakBpm).not.toBeNull();
    expect(Math.abs(result.peakBpm! - targetBpm)).toBeLessThan(0.8);
    expect(result.halfWidthBpm).not.toBeNull();
    expect(result.halfWidthBpm!).toBeGreaterThan(3);
    expect(result.halfWidthBpm!).toBeLessThan(7);
    // For a 10 s Hann-windowed pure tone, ±0.1 Hz excludes the outer main-lobe skirt (0.1–0.2 Hz),
    // yielding ~10.2 dB theoretical peak-to-remaining-band ratio.
    expect(result.snrDb!).toBeGreaterThan(9.5);
  });

  it('fails the 4 dB gate and gives NO READING for a noise-only signal', () => {
    const rng = new SeededRng(42);
    const fs = 30;
    const n = fs * 10;
    const frames: FrameSample[] = [];

    for (let i = 0; i < n; i++) {
      frames.push({
        timestampMs: (i * 1000) / fs,
        rgb: [
          190 + rng.gaussian() * 4,
          150 + rng.gaussian() * 4,
          130 + rng.gaussian() * 4,
        ],
        brightness: 156,
        motionLevel: 0.05,
        hasFace: true,
        eyeAspectRatio: 0.4,
        exposureLocked: true,
        droppedFramesSincePrev: 0,
      });
    }

    const diag = runPipeline(frames);
    expect(diag.snrDb).not.toBeNull();
    expect(diag.snrDb!).toBeLessThan(SNR_GATE_DB);
    expect(diag.gatePassed).toBe(false);
    expect(diag.gateReason).toBeTruthy();
  });

  it('computes ANSI/AAMI EC13 allowed error as max(5 BPM, 10% of finger reading)', () => {
    expect(computeAllowedErrorBpm(45)).toBe(5);
    expect(computeAllowedErrorBpm(50)).toBe(5);
    expect(computeAllowedErrorBpm(72)).toBeCloseTo(7.2, 5);
    expect(computeAllowedErrorBpm(140)).toBeCloseTo(14.0, 5);
  });
});
