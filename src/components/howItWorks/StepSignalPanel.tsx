import { useEffect, useRef } from 'react';
import { MAX_BAND_HZ, MIN_BAND_HZ } from '../../dsp/fft';
import type { ScenarioId } from '../../types/signal';
import { formatBpm } from '../../utils/format';
import type { SharedPipelineState } from './sharedPipeline';
import { FAIL_COMPARE_SCENARIOS, LANDMARK_INDICES } from './stepMeta';

interface StepSignalPanelProps {
  step: number;
  state: SharedPipelineState;
  qualityCompareScenario: ScenarioId;
  onSelectQualityCompare: (scenario: ScenarioId) => void;
}

function useCanvasDraw(
  ref: React.RefObject<HTMLCanvasElement>,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  deps: unknown[]
) {
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = Math.max(200, Math.round(canvas.clientWidth || 320));
    const h = Math.max(120, Math.round(canvas.clientHeight || 160));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    draw(ctx, w, h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export function StepSignalPanel({
  step,
  state,
  qualityCompareScenario,
  onSelectQualityCompare,
}: StepSignalPanelProps) {
  const c1Ref = useRef<HTMLCanvasElement>(null);
  const c2Ref = useRef<HTMLCanvasElement>(null);
  const c3Ref = useRef<HTMLCanvasElement>(null);
  const c4Ref = useRef<HTMLCanvasElement>(null);

  // Step 1: Frame interval timing chart
  useCanvasDraw(
    c1Ref,
    (ctx, w, h) => {
      const intervals = state.rawIntervalsMs.slice(-40);
      const padL = 36;
      const padB = 22;
      const plotW = w - padL - 10;
      const plotH = h - 20 - padB;
      const maxMs = Math.max(60, Math.min(200, Math.max(40, ...intervals) * 1.15));
      const toY = (ms: number) => 12 + plotH - Math.min(1, ms / maxMs) * plotH;

      // Nominal 33.3 ms line
      const nomY = toY(33.3);
      ctx.strokeStyle = '#3B3FD8';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(padL, nomY);
      ctx.lineTo(padL + plotW, nomY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#3B3FD8';
      ctx.font = '600 10px "IBM Plex Sans", sans-serif';
      ctx.fillText('33 ms', 2, nomY + 3);

      const barW = Math.max(2, plotW / Math.max(1, intervals.length) - 1.5);
      for (let i = 0; i < intervals.length; i++) {
        const dt = intervals[i];
        const y = toY(dt);
        const x = padL + i * (barW + 1.5);
        ctx.fillStyle = dt > 100 ? '#9A5300' : '#0B7F62';
        ctx.fillRect(x, y, barW, 12 + plotH - y);
      }

      ctx.fillStyle = '#56627A';
      ctx.font = '500 10px "IBM Plex Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Frame-to-frame interval (ms)', padL + plotW / 2, h - 5);
    },
    [step, state.rawIntervalsMs]
  );

  // Step 3: Uneven raw dots vs even 30 Hz resampled green line
  useCanvasDraw(
    c2Ref,
    (ctx, w, h) => {
      const padL = 12;
      const padR = 12;
      const plotW = w - padL - padR;
      const rawT = state.rawTimestampsMs.slice(-24);
      const rawG = state.rawG.slice(-24);
      const resG = state.resampledG.slice(-24);

      if (rawT.length < 3 || resG.length < 3) {
        ctx.fillStyle = '#56627A';
        ctx.font = '500 12px "IBM Plex Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('No face signal to resample.', w / 2, h / 2);
        return;
      }

      const valid = [...rawG.filter(Number.isFinite), ...resG];
      const min = Math.min(...valid);
      const max = Math.max(...valid);
      const span = Math.max(1.5, max - min);
      const t0 = rawT[0];
      const tSpan = Math.max(1, rawT[rawT.length - 1] - t0);

      // Even vertical gridlines
      ctx.strokeStyle = '#E6E9F2';
      ctx.lineWidth = 1;
      for (let i = 0; i < 8; i++) {
        const x = padL + (i / 7) * plotW;
        ctx.beginPath();
        ctx.moveTo(x, 12);
        ctx.lineTo(x, h - 22);
        ctx.stroke();
      }

      // Evenly resampled curve
      ctx.strokeStyle = '#0B7F62';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < resG.length; i++) {
        const x = padL + (i / (resG.length - 1)) * plotW;
        const y = h - 24 - ((resG[i] - min) / span) * (h - 44);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Raw uneven dots
      ctx.fillStyle = '#9A5300';
      for (let i = 0; i < rawG.length; i++) {
        if (!Number.isFinite(rawG[i])) continue;
        const x = padL + ((rawT[i] - t0) / tSpan) * plotW;
        const y = h - 24 - ((rawG[i] - min) / span) * (h - 44);
        ctx.beginPath();
        ctx.arc(x, y, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = '#56627A';
      ctx.font = '500 10px "IBM Plex Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('● Raw uneven   — Even 30 Hz grid', padL, h - 6);
    },
    [step, state.rawTimestampsMs, state.rawG, state.resampledG]
  );

  // Step 4: R, G, B traces turning into POS pulse wave
  useCanvasDraw(
    c3Ref,
    (ctx, w, h) => {
      const r = state.resampledR.slice(-150);
      const g = state.resampledG.slice(-150);
      const b = state.resampledB.slice(-150);
      const p = state.posWave.slice(-150);

      if (p.length < 6) {
        ctx.fillStyle = '#56627A';
        ctx.font = '500 12px "IBM Plex Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Collecting 1.6 s POS sub-windows…', w / 2, h / 2);
        return;
      }

      const drawTrack = (
        arr: number[],
        color: string,
        yTop: number,
        trackH: number,
        label: string,
        lw = 1.6
      ) => {
        let min = Infinity;
        let max = -Infinity;
        for (const v of arr) {
          if (v < min) min = v;
          if (v > max) max = v;
        }
        const span = Math.max(0.0001, max - min);
        ctx.strokeStyle = color;
        ctx.lineWidth = lw;
        ctx.beginPath();
        for (let i = 0; i < arr.length; i++) {
          const x = 32 + (i / (arr.length - 1)) * (w - 42);
          const y = yTop + trackH - ((arr[i] - min) / span) * (trackH - 4) - 2;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.font = '700 10px "IBM Plex Sans", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(label, 6, yTop + trackH / 2 + 3);
      };

      drawTrack(r, '#B5192F', 8, 28, 'R');
      drawTrack(g, '#0B7F62', 40, 28, 'G');
      drawTrack(b, '#3B3FD8', 72, 28, 'B');

      // Divider
      ctx.strokeStyle = '#E2E6F0';
      ctx.beginPath();
      ctx.moveTo(6, 108);
      ctx.lineTo(w - 6, 108);
      ctx.stroke();

      drawTrack(p, '#E5486A', 114, 52, 'POS', 2.4);
    },
    [step, state.resampledR, state.resampledG, state.resampledB, state.posWave]
  );

  // Step 5: FFT spectrum chart
  useCanvasDraw(
    c4Ref,
    (ctx, w, h) => {
      const bins = state.spectrum;
      const padL = 34;
      const padR = 12;
      const padT = 18;
      const padB = 34;
      const plotW = w - padL - padR;
      const plotH = h - padT - padB;
      const peakH = plotH * 0.72;
      const minBpm = 30;
      const maxBpm = 195;
      const toX = (bpm: number) => padL + ((bpm - minBpm) / (maxBpm - minBpm)) * plotW;
      const toY = (np: number) => padT + plotH - Math.max(0, Math.min(1, np)) * peakH;

      // Search band shading
      ctx.fillStyle = 'rgba(59, 63, 216, 0.08)';
      ctx.fillRect(toX(MIN_BAND_HZ * 60), padT, toX(MAX_BAND_HZ * 60) - toX(MIN_BAND_HZ * 60), plotH);

      ctx.strokeStyle = '#CBD3E3';
      ctx.beginPath();
      ctx.moveTo(padL, padT + plotH);
      ctx.lineTo(padL + plotW, padT + plotH);
      ctx.stroke();

      ctx.fillStyle = '#56627A';
      ctx.font = '500 10px "IBM Plex Sans", sans-serif';
      ctx.textAlign = 'center';
      for (const bpm of [45, 90, 135, 180]) {
        const x = toX(bpm);
        ctx.fillText(`${bpm}`, x, h - 18);
        ctx.fillText(`${(bpm / 60).toFixed(1)}Hz`, x, h - 6);
      }

      if (bins.length < 4) {
        ctx.fillText('No spectrum yet', padL + plotW / 2, padT + plotH / 2);
        return;
      }

      ctx.strokeStyle = state.gatePassed ? '#3B3FD8' : '#9A5300';
      ctx.lineWidth = 2;
      ctx.beginPath();
      let started = false;
      for (const bin of bins) {
        if (bin.bpm < minBpm || bin.bpm > maxBpm) continue;
        const x = toX(bin.bpm);
        const y = toY(bin.normalizedPower);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else ctx.lineTo(x, y);
      }
      ctx.stroke();

      if (state.peakBpm !== null) {
        const px = toX(state.peakBpm);
        const py = toY(1.0);
        ctx.fillStyle = state.gatePassed ? '#3B3FD8' : '#9A5300';
        ctx.beginPath();
        ctx.arc(px, py, 4, 0, Math.PI * 2);
        ctx.fill();

        const label = `Peak ${Math.round(state.peakBpm)} BPM`;
        ctx.font = '700 11px "IBM Plex Sans", sans-serif';
        const lw = ctx.measureText(label).width + 12;
        const lx = Math.max(padL, Math.min(padL + plotW - lw, px - lw / 2));
        ctx.fillStyle = state.gatePassed ? '#3B3FD8' : '#9A5300';
        ctx.fillRect(lx, Math.max(2, py - 24), lw, 18);
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.fillText(label, lx + lw / 2, Math.max(2, py - 24) + 12.5);
      }
    },
    [step, state.spectrum, state.peakBpm, state.gatePassed]
  );

  return (
    <aside className="flex h-full flex-col gap-3 rounded-xl border border-[#E2E6F0] bg-[#FFFFFF] p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2 border-b border-[#E2E6F0] pb-2.5">
        <span className="text-xs font-bold uppercase tracking-wider text-[#56627A]">
          Live signal panel
        </span>
        <span className="rounded-full bg-[#F7F8FC] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B3FD8]">
          {state.scenario}
        </span>
      </div>

      {/* Step 1 */}
      {step === 1 && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            <Metric label="Frame rate" value={`${Math.round(state.captureFps)} fps`} />
            <Metric label="Lost" value={`${state.framesLost}`} />
            <Metric label="Exposure" value={state.exposureLocked ? 'Locked' : 'Unlocked'} />
          </div>
          <canvas ref={c1Ref} className="h-[175px] w-full rounded-lg bg-[#F7F8FC]" aria-label="Frame-to-frame interval chart" />
          <p className="text-xs text-[#56627A]">
            Target: <strong className="text-[#14203A]">640×480</strong>, <strong className="text-[#14203A]">30 fps</strong>. Frames below <strong className="text-[#9A5300]">10 fps</strong> fail the quality gate.
          </p>
        </div>
      )}

      {/* Step 2 */}
      {step === 2 && (
        <div className="space-y-3">
          <div className="rounded-lg bg-[#F7F8FC] p-3">
            <div className="text-[11px] text-[#56627A]">Current mean skin RGB (simulated)</div>
            <div className="mt-1.5 flex items-center gap-3">
              <span
                className="inline-block h-10 w-10 rounded-lg border border-[#D5DBE8]"
                style={{
                  backgroundColor: state.latestRgb
                    ? `rgb(${Math.round(state.latestRgb[0])},${Math.round(state.latestRgb[1])},${Math.round(state.latestRgb[2])})`
                    : '#E2E6F0',
                }}
              />
              <div className="text-sm font-bold text-[#14203A] tabular-nums">
                {state.latestRgb
                  ? `R ${Math.round(state.latestRgb[0])} · G ${Math.round(state.latestRgb[1])} · B ${Math.round(state.latestRgb[2])}`
                  : 'No face detected'}
              </div>
            </div>
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="font-semibold text-[#14203A]">Exact MediaPipe patch anchor indices</div>
            <div className="rounded-lg bg-[#F7F8FC] p-2.5 tabular-nums text-[#56627A]">
              <div><strong className="text-[#14203A]">Forehead:</strong> {LANDMARK_INDICES.forehead} (0.42w × 0.14h)</div>
              <div className="mt-1"><strong className="text-[#14203A]">Left cheek:</strong> {LANDMARK_INDICES.leftCheek} (0.19w × 0.14h)</div>
              <div className="mt-1"><strong className="text-[#14203A]">Right cheek:</strong> {LANDMARK_INDICES.rightCheek} (0.19w × 0.14h)</div>
            </div>
          </div>
          <p className="text-[11px] text-[#56627A]">
            Note: On the Live screen, real MediaPipe patch RGB is displayed only; DSP reads simulated RGB.
          </p>
        </div>
      )}

      {/* Step 3 */}
      {step === 3 && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Metric label="Raw samples (10 s)" value={`${state.rawTimestampsMs.length}`} />
            <Metric label="Grid rate" value="30 Hz even" />
          </div>
          <canvas ref={c2Ref} className="h-[180px] w-full rounded-lg bg-[#F7F8FC]" aria-label="Uneven raw dots resampled onto even 30 Hz grid" />
          <p className="text-xs text-[#56627A]">
            Uses <code className="rounded bg-[#F7F8FC] px-1 text-[#14203A]">resampleEvenGrid()</code> with linear interpolation over frame timestamps.
          </p>
        </div>
      )}

      {/* Step 4 */}
      {step === 4 && (
        <div className="space-y-3">
          <canvas ref={c3Ref} className="h-[182px] w-full rounded-lg bg-[#F7F8FC]" aria-label="Normalized R, G, B traces turning into the POS pulse signal" />
          <div className="rounded-lg bg-[#F7F8FC] p-2.5 text-[11px] leading-relaxed text-[#56627A]">
            <div><strong className="text-[#14203A]">Sub-window:</strong> 1.6 s (48 samples at 30 Hz)</div>
            <div><strong className="text-[#14203A]">Projection:</strong> S1 = G − B, S2 = G + B − 2R</div>
            <div><strong className="text-[#14203A]">Output:</strong> h = S1 + (std(S1)/std(S2)) × S2, overlap-add</div>
          </div>
          <span className="inline-block rounded-full bg-[#FDECEF] px-2.5 py-0.5 text-[11px] font-semibold text-[#E5486A]">
            Exaggerated for visibility (3D skin tint)
          </span>
        </div>
      )}

      {/* Step 5 */}
      {step === 5 && (
        <div className="space-y-3">
          <canvas ref={c4Ref} className="h-[195px] w-full rounded-lg bg-[#F7F8FC]" aria-label="FFT frequency spectrum with peak marker" />
          <div className="grid grid-cols-3 gap-2 text-center">
            <Metric label="FFT size" value={`${state.fftSize || 4096}`} />
            <Metric label="Peak" value={state.peakBpm ? `${Math.round(state.peakBpm)} BPM` : '—'} />
            <Metric label="SNR" value={state.snrDb !== null ? `${state.snrDb.toFixed(1)} dB` : '—'} />
          </div>
          <p className="text-xs text-[#56627A]">
            Search band: <strong className="text-[#14203A]">0.7–3.0 Hz</strong> (42–180 BPM) with Hann window and parabolic peak interpolation.
          </p>
        </div>
      )}

      {/* Step 6 */}
      {step === 6 && (
        <div className="space-y-2.5">
          <div className="space-y-1.5">
            {state.checks.map((chk) => (
              <div
                key={chk.id}
                className="flex items-center justify-between gap-2 rounded-lg bg-[#F7F8FC] px-3 py-2 text-xs"
              >
                <div>
                  <div className="font-semibold text-[#14203A]">
                    <span className={chk.passed ? 'text-[#0B7F62]' : 'text-[#9A5300]'}>
                      {chk.passed ? '✓ ' : '✗ '}
                    </span>
                    {chk.label}
                  </div>
                  <div className="text-[11px] text-[#56627A]">Rule: {chk.threshold}</div>
                </div>
                <span className="font-semibold text-[#14203A] tabular-nums">{chk.measured}</span>
              </div>
            ))}
          </div>

          <div className="rounded-lg border border-[#E2E6F0] p-2.5">
            <div className="mb-1.5 text-[11px] font-semibold text-[#56627A]">
              Quick pass / fail comparison
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => onSelectQualityCompare('good-light')}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                  qualityCompareScenario === 'good-light'
                    ? 'bg-[#0B7F62] text-[#FFFFFF]'
                    : 'bg-[#F7F8FC] text-[#14203A] hover:bg-[#E6F5F0]'
                }`}
              >
                ✓ Passing (Good light)
              </button>
              {FAIL_COMPARE_SCENARIOS.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => onSelectQualityCompare(sc.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                    qualityCompareScenario === sc.id
                      ? 'bg-[#9A5300] text-[#FFFFFF]'
                      : 'bg-[#F7F8FC] text-[#14203A] hover:bg-[#FEF3E6]'
                  }`}
                >
                  ✗ {sc.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Step 7 */}
      {step === 7 && (
        <div className="space-y-3">
          <div className="rounded-xl bg-[#F7F8FC] p-4 text-center">
            <div className="text-xs font-medium text-[#56627A]">Camera pulse (estimate)</div>
            {state.gatePassed && state.cameraBpm !== null && state.uncertaintyBpm !== null ? (
              <div className="mt-1 text-4xl font-bold text-[#14203A] tabular-nums">
                {formatBpm(state.cameraBpm, 1)}{' '}
                <span className="text-xl font-medium text-[#56627A]">
                  ± {formatBpm(state.uncertaintyBpm, 1)} BPM
                </span>
              </div>
            ) : (
              <div className="mt-1">
                <div className="text-3xl font-bold text-[#9A5300]">NO READING</div>
                <div className="mt-1 text-xs font-medium text-[#14203A]">
                  ▲ {state.gateReason ?? 'Quality gate failed.'}
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Metric label="Finger (simulated)" value={`${state.fingerBpm} BPM`} />
            <Metric
              label="ME-rPPG (simulated)"
              value={state.meRppgBpm !== null ? `${formatBpm(state.meRppgBpm, 1)} BPM` : 'NO READING'}
            />
          </div>

          <div className="rounded-lg bg-[#F7F8FC] p-3 text-xs text-[#56627A] tabular-nums">
            <div className="flex justify-between">
              <span>Difference vs finger</span>
              <strong className="text-[#14203A]">
                {state.differenceBpm !== null ? `${state.differenceBpm.toFixed(1)} BPM` : '—'}
              </strong>
            </div>
            <div className="mt-1 flex justify-between">
              <span>EC13 allowed error</span>
              <strong className="text-[#14203A]">±{state.allowedErrorBpm.toFixed(1)} BPM</strong>
            </div>
            <div className="mt-1 flex justify-between">
              <span>Method agreement</span>
              <strong className={state.meRppgAgrees ? 'text-[#0B7F62]' : 'text-[#9A5300]'}>
                {state.meRppgAgrees === null
                  ? `Limit ±${state.agreementThresholdBpm} BPM`
                  : state.meRppgAgrees
                    ? `✓ Agree (≤ ${state.agreementThresholdBpm})`
                    : `✗ Disagree (> ${state.agreementThresholdBpm})`}
              </strong>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-[#F7F8FC] px-2.5 py-2">
      <div className="text-[10px] font-medium text-[#56627A]">{label}</div>
      <div className="mt-0.5 truncate text-xs font-bold text-[#14203A] tabular-nums">{value}</div>
    </div>
  );
}
