import { analyzeSpectrum, MAX_BAND_HZ, MIN_BAND_HZ } from '../../dsp/fft';
import {
  computeAllowedErrorBpm,
  DIM_BRIGHTNESS_THRESHOLD,
  HIGH_MOTION_THRESHOLD,
  measureFps,
  MIN_FPS,
  POS_SUBWINDOW_SECONDS,
  REQUIRED_USABLE_SECONDS,
  runPipeline,
  SNR_GATE_DB,
  TARGET_SAMPLE_RATE_HZ,
  WINDOW_SECONDS,
} from '../../dsp/pipeline';
import { computePos } from '../../dsp/pos';
import { resampleEvenGrid, type TimedRgbSample } from '../../dsp/resample';
import { SeededRng } from '../../simulator/rng';
import { SCENARIO_PARAMS } from '../../simulator/scenarios';
import type { FrameSample, ScenarioId, SpectrumBin } from '../../types/signal';

const PULSE_WEIGHT_R = 0.33 / 0.77;
const PULSE_WEIGHT_G = 1.0;
const PULSE_WEIGHT_B = 0.53 / 0.77;
const MAX_BUFFER_SECONDS = 12;

export interface QualityGateCheck {
  id: 'face' | 'fps' | 'brightness' | 'usable' | 'motion' | 'snr';
  label: string;
  measured: string;
  threshold: string;
  passed: boolean;
  failMessage: string;
}

export interface SharedPipelineState {
  scenario: ScenarioId;
  truePulseBpm: number;
  agreementThresholdBpm: number;
  elapsedSec: number;
  /** Step 1: capture metrics */
  captureFps: number;
  framesLost: number;
  exposureLocked: boolean;
  rawTimestampsMs: number[];
  rawIntervalsMs: number[];
  /** Step 2: RGB skin values */
  hasFace: boolean;
  latestRgb: [number, number, number] | null;
  meanBrightness: number;
  motionLevel: number;
  /** Step 3: uneven raw & evenly resampled RGB */
  rawR: number[];
  rawG: number[];
  rawB: number[];
  resampledTimesSec: number[];
  resampledR: number[];
  resampledG: number[];
  resampledB: number[];
  /** Step 4: POS wave */
  posWave: number[];
  /** Step 5: FFT spectrum */
  spectrum: SpectrumBin[];
  peakFreqHz: number | null;
  peakBpm: number | null;
  halfWidthBpm: number | null;
  snrDb: number | null;
  fftSize: number;
  /** Step 6: exact ordered quality gate checks */
  usableSeconds: number;
  checks: QualityGateCheck[];
  gatePassed: boolean;
  gateReason: string | null;
  /** Step 7: final estimate + simulated comparisons */
  cameraBpm: number | null;
  uncertaintyBpm: number | null;
  meRppgBpm: number | null;
  meRppgAgrees: boolean | null;
  fingerBpm: number;
  differenceBpm: number | null;
  allowedErrorBpm: number;
  withinAllowedError: boolean | null;
  /** Normalized cardiac phase in [0, 2π) for smooth 3D vessel pulse animation */
  pulsePhaseRad: number;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, v));
}

/**
 * Single shared signal stream exclusively for the "How it works" 3D simulation.
 * Calls the prototype's own real DSP modules directly so every step consumes
 * the exact output of the previous step, while also exposing R, G, and B channels.
 * Does NOT modify src/dsp or src/simulator.
 */
export class SharedHowItWorksPipeline {
  private rng: SeededRng;
  private frames: FrameSample[] = [];
  private simTimeMs = 0;
  private lastSampleNominalMs = 0;
  private nextFrameTimeMs = 0;
  private pulsePhaseRad = 0;
  private meRppgDrift = 0.6;
  private fingerJitter = 0;
  private lastReadoutTimeMs = -1000;
  private lastReadout: {
    cameraBpm: number | null;
    uncertaintyBpm: number | null;
    meRppgBpm: number | null;
    meRppgAgrees: boolean | null;
    fingerBpm: number;
    differenceBpm: number | null;
    withinAllowedError: boolean | null;
  } | null = null;

  private scenario: ScenarioId;
  private truePulseBpm: number;
  private agreementThresholdBpm: number;
  private seed: number;

  constructor(config: {
    scenario: ScenarioId;
    truePulseBpm: number;
    agreementThresholdBpm: number;
    seed: number;
  }) {
    this.scenario = config.scenario;
    this.truePulseBpm = config.truePulseBpm;
    this.agreementThresholdBpm = config.agreementThresholdBpm;
    this.seed = config.seed;
    this.rng = new SeededRng(config.seed);
  }

  public configure(next: {
    scenario?: ScenarioId;
    truePulseBpm?: number;
    agreementThresholdBpm?: number;
    seed?: number;
  }): void {
    const scenarioChanged = next.scenario !== undefined && next.scenario !== this.scenario;
    const seedChanged = next.seed !== undefined && next.seed !== this.seed;

    if (next.truePulseBpm !== undefined) this.truePulseBpm = next.truePulseBpm;
    if (next.agreementThresholdBpm !== undefined) {
      this.agreementThresholdBpm = next.agreementThresholdBpm;
    }
    if (seedChanged && next.seed !== undefined) {
      this.seed = next.seed;
      this.reset(this.seed);
      return;
    }
    if (scenarioChanged && next.scenario !== undefined) {
      this.scenario = next.scenario;
      // Clear recent buffer tail gently by re-warming cleanly when switching scenarios
      this.lastReadoutTimeMs = this.simTimeMs - 1000;
      this.reset(this.seed);
      this.prewarm(11.0);
    }
  }

  public reset(seed = this.seed): void {
    this.seed = seed;
    this.rng = new SeededRng(seed);
    this.frames = [];
    this.simTimeMs = 0;
    this.lastSampleNominalMs = 0;
    this.nextFrameTimeMs = 0;
    this.pulsePhaseRad = 0;
    this.meRppgDrift = 0.6;
    this.fingerJitter = 0;
    this.lastReadoutTimeMs = -1000;
    this.lastReadout = null;
  }

  public prewarm(seconds: number): void {
    const steps = Math.max(1, Math.round(seconds * 10));
    for (let i = 0; i < steps; i++) {
      this.advance(100);
    }
  }

  public advance(deltaMs: number): void {
    const params = SCENARIO_PARAMS[this.scenario];
    const targetEndMs = this.simTimeMs + deltaMs;
    const frameIntervalMs = 1000 / params.fps;

    while (this.nextFrameTimeMs <= targetEndMs) {
      const nominalTs = this.nextFrameTimeMs;
      const dtSec = Math.max(0, (nominalTs - this.lastSampleNominalMs) / 1000);
      this.lastSampleNominalMs = nominalTs;
      this.simTimeMs = nominalTs;

      const pulseFreqHz = this.truePulseBpm / 60;
      this.pulsePhaseRad += 2 * Math.PI * pulseFreqHz * dtSec;

      let dropped = 0;
      if (params.dropProb > 0 && this.rng.next() < params.dropProb) {
        dropped = 1;
        this.nextFrameTimeMs += frameIntervalMs;
        const jitteredTs = nominalTs + this.rng.gaussian() * params.timestampJitterMs;
        this.pushSample(jitteredTs, dropped);
        continue;
      }

      const jitteredTs = Math.max(
        this.frames.length > 0 ? this.frames[this.frames.length - 1].timestampMs + 1 : 0,
        nominalTs + this.rng.gaussian() * params.timestampJitterMs
      );
      this.pushSample(jitteredTs, dropped);
      this.nextFrameTimeMs += frameIntervalMs;
    }

    this.simTimeMs = targetEndMs;
  }

  private pushSample(timestampMs: number, droppedFramesSincePrev: number): void {
    const params = SCENARIO_PARAMS[this.scenario];
    const tSec = timestampMs / 1000;

    if (!params.hasFace) {
      this.frames.push({
        timestampMs,
        rgb: null,
        brightness: 145 + this.rng.gaussian() * 2,
        motionLevel: 0,
        hasFace: false,
        eyeAspectRatio: 0.4,
        exposureLocked: params.exposureLocked,
        droppedFramesSincePrev,
      });
    } else {
      const [baseR, baseG, baseB] = params.baseRgb;
      const slowDrift =
        params.driftAmp *
        (0.65 * Math.sin(2 * Math.PI * 0.09 * tSec) + 0.35 * Math.cos(2 * Math.PI * 0.03 * tSec));
      const sharedBrightness =
        params.sharedBrightnessAmp *
        (0.6 * Math.sin(2 * Math.PI * 0.31 * tSec) +
          0.4 * Math.sin(2 * Math.PI * 0.52 * tSec + 0.8) +
          0.25 * this.rng.gaussian());

      const pulseWave = Math.sin(this.pulsePhaseRad) + 0.15 * Math.sin(2 * this.pulsePhaseRad - 0.6);
      const pulseMod = params.greenPulseDepth * pulseWave;

      const motionBurst =
        params.motionArtifactAmp > 0
          ? params.motionArtifactAmp *
            (Math.sin(2 * Math.PI * 1.45 * tSec + 0.4) * 0.55 +
              Math.sin(2 * Math.PI * 2.15 * tSec + 1.3) * 0.45)
          : 0;

      const motionR = motionBurst * (0.9 + 0.4 * this.rng.gaussian());
      const motionG = motionBurst * (-0.5 + 0.4 * this.rng.gaussian());
      const motionB = motionBurst * (0.7 + 0.4 * this.rng.gaussian());

      const r = clampByte(
        baseR * (1 + slowDrift + sharedBrightness + pulseMod * PULSE_WEIGHT_R + motionR) +
          this.rng.gaussian() * params.independentNoiseStd
      );
      const g = clampByte(
        baseG * (1 + slowDrift + sharedBrightness + pulseMod * PULSE_WEIGHT_G + motionG) +
          this.rng.gaussian() * params.independentNoiseStd
      );
      const b = clampByte(
        baseB * (1 + slowDrift + sharedBrightness + pulseMod * PULSE_WEIGHT_B + motionB) +
          this.rng.gaussian() * params.independentNoiseStd
      );

      this.frames.push({
        timestampMs,
        rgb: [r, g, b],
        brightness: (r + g + b) / 3,
        motionLevel: Math.max(0, Math.min(1, params.motionLevel + Math.abs(this.rng.gaussian()) * 0.04)),
        hasFace: true,
        eyeAspectRatio: 0.4,
        exposureLocked: params.exposureLocked,
        droppedFramesSincePrev,
      });
    }

    const pruneCutoff = timestampMs - MAX_BUFFER_SECONDS * 1000;
    while (this.frames.length > 0 && this.frames[0].timestampMs < pruneCutoff) {
      this.frames.shift();
    }
  }

  public getState(): SharedPipelineState {
    const params = SCENARIO_PARAMS[this.scenario];
    const diag = runPipeline(this.frames, {
      windowSeconds: WINDOW_SECONDS,
      requiredSeconds: REQUIRED_USABLE_SECONDS,
      sampleRateHz: TARGET_SAMPLE_RATE_HZ,
      snrGateDb: SNR_GATE_DB,
    });

    const endTs = this.frames.length > 0 ? this.frames[this.frames.length - 1].timestampMs : 0;
    const windowFrames = this.frames.filter((f) => f.timestampMs >= endTs - WINDOW_SECONDS * 1000);

    const rawTimestampsMs = windowFrames.map((f) => f.timestampMs);
    const rawIntervalsMs: number[] = [];
    for (let i = 1; i < windowFrames.length; i++) {
      rawIntervalsMs.push(windowFrames[i].timestampMs - windowFrames[i - 1].timestampMs);
    }

    const validSamples: TimedRgbSample[] = [];
    const rawR: number[] = [];
    const rawG: number[] = [];
    const rawB: number[] = [];
    for (const f of windowFrames) {
      if (f.hasFace && f.rgb !== null) {
        validSamples.push({ timestampMs: f.timestampMs, rgb: f.rgb });
        rawR.push(f.rgb[0]);
        rawG.push(f.rgb[1]);
        rawB.push(f.rgb[2]);
      } else {
        rawR.push(NaN);
        rawG.push(NaN);
        rawB.push(NaN);
      }
    }

    // Call real Step 3, Step 4, Step 5 functions on the SAME shared buffer
    const resampled = resampleEvenGrid(validSamples, TARGET_SAMPLE_RATE_HZ, WINDOW_SECONDS, endTs);
    const posWave =
      resampled.g.length >= Math.round(POS_SUBWINDOW_SECONDS * TARGET_SAMPLE_RATE_HZ)
        ? computePos(resampled.r, resampled.g, resampled.b, TARGET_SAMPLE_RATE_HZ, POS_SUBWINDOW_SECONDS)
        : [];
    const spec =
      posWave.length >= 16
        ? analyzeSpectrum(posWave, TARGET_SAMPLE_RATE_HZ, { minHz: MIN_BAND_HZ, maxHz: MAX_BAND_HZ })
        : {
            bins: [],
            peakFreqHz: null,
            peakBpm: null,
            peakPower: 0,
            halfWidthHz: null,
            halfWidthBpm: null,
            snrDb: null,
            fftSize: 0,
          };

    const fps = measureFps(windowFrames);
    const latestFrame = windowFrames.length > 0 ? windowFrames[windowFrames.length - 1] : null;

    // Exact ordered checks matching src/dsp/pipeline.ts lines 155–182
    const checks: QualityGateCheck[] = [
      {
        id: 'face',
        label: 'Face present',
        measured: diag.hasFace ? 'Detected' : 'Missing',
        threshold: '≥ 50% in last 1.5 s',
        passed: diag.hasFace,
        failMessage: 'Face the camera.',
      },
      {
        id: 'fps',
        label: 'Frame rate',
        measured: `${fps.toFixed(1)} fps`,
        threshold: `≥ ${MIN_FPS} fps`,
        passed: windowFrames.length < 3 || fps >= MIN_FPS,
        failMessage: 'Camera is too slow.',
      },
      {
        id: 'brightness',
        label: 'Lighting',
        measured: `${diag.meanBrightness.toFixed(1)} / 255`,
        threshold: `≥ ${DIM_BRIGHTNESS_THRESHOLD}`,
        passed: !diag.hasFace ? false : diag.meanBrightness >= DIM_BRIGHTNESS_THRESHOLD,
        failMessage: 'Too dark. Turn on the ring light.',
      },
      {
        id: 'usable',
        label: 'Usable signal',
        measured: `${diag.usableSeconds.toFixed(1)} s`,
        threshold: `≥ ${REQUIRED_USABLE_SECONDS} s of 10 s`,
        passed: diag.usableSeconds >= REQUIRED_USABLE_SECONDS,
        failMessage: `Collecting signal, ${Math.min(Math.floor(diag.usableSeconds), REQUIRED_USABLE_SECONDS - 1)} of ${REQUIRED_USABLE_SECONDS} s`,
      },
      {
        id: 'motion',
        label: 'Motion level',
        measured: diag.motionLevel.toFixed(2),
        threshold: `< ${HIGH_MOTION_THRESHOLD.toFixed(2)}`,
        passed: diag.motionLevel < HIGH_MOTION_THRESHOLD,
        failMessage: 'Hold still.',
      },
      {
        id: 'snr',
        label: 'Peak SNR',
        measured: diag.snrDb !== null ? `${diag.snrDb.toFixed(1)} dB` : '—',
        threshold: `≥ ${SNR_GATE_DB.toFixed(1)} dB`,
        passed: diag.snrDb !== null && diag.snrDb >= SNR_GATE_DB,
        failMessage:
          diag.motionLevel >= 0.25 ? 'Too much motion or talking.' : 'Weak signal (below 4 dB gate).',
      },
    ];

    const shouldRefresh =
      this.lastReadout === null ||
      (diag.gatePassed && this.lastReadout.cameraBpm === null) ||
      this.simTimeMs - this.lastReadoutTimeMs >= 1000;

    if (!diag.gatePassed) {
      this.fingerJitter = this.rng.range(-1, 1);
      this.lastReadout = {
        cameraBpm: null,
        uncertaintyBpm: null,
        meRppgBpm: null,
        meRppgAgrees: null,
        fingerBpm: Math.round(this.truePulseBpm + this.fingerJitter),
        differenceBpm: null,
        withinAllowedError: null,
      };
      if (shouldRefresh) this.lastReadoutTimeMs = this.simTimeMs;
    } else if (shouldRefresh && spec.peakBpm !== null && spec.halfWidthBpm !== null) {
      this.lastReadoutTimeMs = this.simTimeMs;
      const cameraBpm = Math.round(spec.peakBpm * 10) / 10;
      const uncertaintyBpm = Math.round(spec.halfWidthBpm * 10) / 10;

      this.meRppgDrift = Math.max(
        -params.meRppgOffsetRange,
        Math.min(
          params.meRppgOffsetRange,
          this.meRppgDrift * 0.4 + this.rng.gaussian() * (params.meRppgOffsetRange * 0.55)
        )
      );
      const meRppgBpm = Math.round((cameraBpm + this.meRppgDrift) * 10) / 10;
      const meRppgAgrees = Math.abs(cameraBpm - meRppgBpm) <= this.agreementThresholdBpm;

      this.fingerJitter = this.rng.range(-1, 1);
      const fingerBpm = Math.round(this.truePulseBpm + this.fingerJitter);
      const differenceBpm = Math.round(Math.abs(cameraBpm - fingerBpm) * 10) / 10;
      const allowedErrorBpm = computeAllowedErrorBpm(fingerBpm);

      this.lastReadout = {
        cameraBpm,
        uncertaintyBpm,
        meRppgBpm,
        meRppgAgrees,
        fingerBpm,
        differenceBpm,
        withinAllowedError: differenceBpm <= allowedErrorBpm,
      };
    }

    const r = this.lastReadout!;
    const allowedErrorBpm = computeAllowedErrorBpm(r.fingerBpm);

    return {
      scenario: this.scenario,
      truePulseBpm: this.truePulseBpm,
      agreementThresholdBpm: this.agreementThresholdBpm,
      elapsedSec: this.simTimeMs / 1000,
      captureFps: diag.captureFps,
      framesLost: diag.framesLost,
      exposureLocked: diag.exposureLocked,
      rawTimestampsMs,
      rawIntervalsMs,
      hasFace: diag.hasFace,
      latestRgb: latestFrame?.rgb ?? null,
      meanBrightness: diag.meanBrightness,
      motionLevel: diag.motionLevel,
      rawR,
      rawG,
      rawB,
      resampledTimesSec: resampled.timesSec,
      resampledR: resampled.r,
      resampledG: resampled.g,
      resampledB: resampled.b,
      posWave,
      spectrum: spec.bins,
      peakFreqHz: spec.peakFreqHz,
      peakBpm: spec.peakBpm,
      halfWidthBpm: spec.halfWidthBpm,
      snrDb: spec.snrDb,
      fftSize: spec.fftSize,
      usableSeconds: diag.usableSeconds,
      checks,
      gatePassed: diag.gatePassed,
      gateReason: diag.gateReason,
      cameraBpm: r.cameraBpm,
      uncertaintyBpm: r.uncertaintyBpm,
      meRppgBpm: r.meRppgBpm,
      meRppgAgrees: r.meRppgAgrees,
      fingerBpm: r.fingerBpm,
      differenceBpm: r.differenceBpm,
      allowedErrorBpm,
      withinAllowedError: r.withinAllowedError,
      pulsePhaseRad: this.pulsePhaseRad,
    };
  }
}
