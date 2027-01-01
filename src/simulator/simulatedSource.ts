import {
  computeAllowedErrorBpm,
  REQUIRED_USABLE_SECONDS,
  runPipeline,
  SNR_GATE_DB,
  TARGET_SAMPLE_RATE_HZ,
  WINDOW_SECONDS,
} from '../dsp/pipeline';
import type {
  FrameSample,
  ReadingSnapshot,
  SignalListener,
  SignalSource,
  SignalSourceConfig,
} from '../types/signal';
import { SeededRng } from './rng';
import { SCENARIO_PARAMS } from './scenarios';

export const DEFAULT_SEED = 202705;
export const DEFAULT_PULSE_BPM = 72;
export const DEFAULT_AGREEMENT_THRESHOLD_BPM = 5;
export const BREATHING_REQUIRED_SECONDS = 15;

const MAX_BUFFER_SECONDS = 12;

/**
 * Relative R:G:B pulse strength from the specification: 0.33 : 0.77 : 0.53
 * Normalized to green = 1.0 so a 1% green pulse depth matches exactly.
 */
const PULSE_WEIGHT_R = 0.33 / 0.77;
const PULSE_WEIGHT_G = 1.0;
const PULSE_WEIGHT_B = 0.53 / 0.77;

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, v));
}

function makeInitialSnapshot(config: SignalSourceConfig): ReadingSnapshot {
  return {
    hasReading: false,
    cameraBpm: null,
    uncertaintyBpm: null,
    noReadingReason: 'Collecting signal, 0 of 9 s',
    collectingSeconds: 0,
    requiredSeconds: REQUIRED_USABLE_SECONDS,
    meRppgBpm: null,
    meRppgAgrees: null,
    agreementThresholdBpm: config.agreementThresholdBpm,
    fingerBpm: Math.round(config.truePulseBpm),
    differenceBpm: null,
    allowedErrorBpm: computeAllowedErrorBpm(config.truePulseBpm),
    withinAllowedError: null,
    snrDb: null,
    snrGateDb: SNR_GATE_DB,
    fps: 0,
    framesLost: 0,
    offline: true,
    truePulseBpm: config.truePulseBpm,
    scenario: config.scenario,
    isTalking: SCENARIO_PARAMS[config.scenario].isTalking,
    diagnostics: {
      captureFps: 0,
      framesLost: 0,
      exposureLocked: true,
      hasFace: SCENARIO_PARAMS[config.scenario].hasFace,
      meanBrightness: 0,
      usableSeconds: 0,
      rawTimestampsMs: [],
      rawGreen: [],
      resampledTimesSec: [],
      resampledGreen: [],
      posWave: [],
      spectrum: [],
      peakFreqHz: null,
      peakBpm: null,
      halfWidthBpm: null,
      snrDb: null,
      gatePassed: false,
      gateReason: 'Collecting signal, 0 of 9 s',
      motionLevel: 0,
    },
    planned: {
      enabled: config.previewPlannedFeatures,
      breathingBpm: null,
      breathingUncertaintyBpm: null,
      breathingStatus: config.previewPlannedFeatures
        ? `Collecting breathing window (0/${BREATHING_REQUIRED_SECONDS} s)`
        : 'Preview paused',
      breathingSecondsCollected: 0,
      breathingRequiredSeconds: BREATHING_REQUIRED_SECONDS,
      breathingWave: [],
      blinksPerMin: null,
      eyeAspectRatio: 0.4,
      earTrace: [],
      totalBlinks: 0,
      blinksStatus: config.previewPlannedFeatures ? 'Preview, simulated' : 'Preview paused',
    },
    elapsedSec: 0,
    seed: config.seed,
    latestFrame: null,
  };
}

/**
 * Simulated SignalSource implementation.
 * Generates synthetic R, G, B skin averages (plus optional blink EAR and breathing state),
 * feeds them through the real DSP pipeline (resample -> POS -> Hann zero-padded FFT -> 4 dB gate),
 * and produces ReadingSnapshots without any hard-coded pulse or spectrum numbers.
 */
export class SimulatedSignalSource implements SignalSource {
  private config: SignalSourceConfig;
  private rng: SeededRng;
  private frames: FrameSample[] = [];
  private listeners = new Set<SignalListener>();
  private snapshot: ReadingSnapshot;
  private timerId: ReturnType<typeof setInterval> | null = null;

  private simTimeMs = 0;
  private lastSampleNominalMs = 0;
  private nextFrameTimeMs = 0;
  private pulsePhaseRad = 0;
  private lastReadoutTimeMs = -1000;
  private lastReadoutState: {
    hasReading: boolean;
    cameraBpm: number | null;
    uncertaintyBpm: number | null;
    noReadingReason: string | null;
    meRppgBpm: number | null;
    meRppgAgrees: boolean | null;
    fingerBpm: number;
    differenceBpm: number | null;
    withinAllowedError: boolean | null;
    snrDb: number | null;
  } | null = null;

  // Planned-feature preview state (simulated)
  private quietBreathingSec = 0;
  private breathingRateTarget = 15.0;
  private breathingPhaseRad = 0;
  private breathingWave: number[] = [];
  private earTrace: number[] = [];
  private blinkPhaseSec = 0;
  private nextBlinkAtSec = 3.2;
  private totalBlinks = 0;
  private inBlinkDip = false;
  private blinkTimestampsSec: number[] = [];

  // Persistent random-walk drift for simulated ME-rPPG offset
  private meRppgDrift = 0.6;
  private fingerJitter = 0;

  constructor(initial?: Partial<SignalSourceConfig>) {
    this.config = {
      truePulseBpm: initial?.truePulseBpm ?? DEFAULT_PULSE_BPM,
      scenario: initial?.scenario ?? 'good-light',
      agreementThresholdBpm: initial?.agreementThresholdBpm ?? DEFAULT_AGREEMENT_THRESHOLD_BPM,
      previewPlannedFeatures: initial?.previewPlannedFeatures ?? true,
      seed: initial?.seed ?? DEFAULT_SEED,
    };
    this.rng = new SeededRng(this.config.seed);
    this.snapshot = makeInitialSnapshot(this.config);
  }

  start(): void {
    if (this.timerId !== null) return;
    // Tick at ~30 Hz (33 ms) so charts feel live while numbers update once per second
    const tickMs = 33;
    this.timerId = setInterval(() => {
      this.advance(tickMs);
    }, tickMs);
  }

  stop(): void {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  reset(seed?: number): void {
    if (seed !== undefined) {
      this.config = { ...this.config, seed };
    }
    this.rng = new SeededRng(this.config.seed);
    this.frames = [];
    this.simTimeMs = 0;
    this.lastSampleNominalMs = 0;
    this.nextFrameTimeMs = 0;
    this.pulsePhaseRad = 0;
    this.lastReadoutTimeMs = -1000;
    this.lastReadoutState = null;
    this.quietBreathingSec = 0;
    this.breathingPhaseRad = 0;
    this.breathingWave = [];
    this.earTrace = [];
    this.blinkPhaseSec = 0;
    this.nextBlinkAtSec = 2.5 + this.rng.range(0, 1.5);
    this.totalBlinks = 0;
    this.inBlinkDip = false;
    this.blinkTimestampsSec = [];
    this.meRppgDrift = 0.6;
    this.fingerJitter = 0;
    this.snapshot = makeInitialSnapshot(this.config);
    this.emit();
  }

  configure(partial: Partial<SignalSourceConfig>): void {
    const prevScenario = this.config.scenario;
    const prevThreshold = this.config.agreementThresholdBpm;
    this.config = { ...this.config, ...partial };

    // Immediately re-evaluate agreement if only threshold changed
    if (this.config.agreementThresholdBpm !== prevThreshold && this.lastReadoutState) {
      const { cameraBpm, meRppgBpm } = this.lastReadoutState;
      this.lastReadoutState = {
        ...this.lastReadoutState,
        meRppgAgrees:
          cameraBpm !== null && meRppgBpm !== null
            ? Math.abs(cameraBpm - meRppgBpm) <= this.config.agreementThresholdBpm
            : null,
      };
    }

    // Reset quiet breathing timer when switching into talking / bad scenario
    if (partial.scenario && partial.scenario !== prevScenario) {
      const params = SCENARIO_PARAMS[this.config.scenario];
      if (!params.hasFace || params.isTalking || params.motionLevel >= 0.6) {
        this.quietBreathingSec = 0;
      }
      // Force immediate readout refresh on scenario switch once next frame arrives
      this.lastReadoutTimeMs = this.simTimeMs - 1000;
    }

    this.snapshot = {
      ...this.snapshot,
      truePulseBpm: this.config.truePulseBpm,
      scenario: this.config.scenario,
      isTalking: SCENARIO_PARAMS[this.config.scenario].isTalking,
      agreementThresholdBpm: this.config.agreementThresholdBpm,
      planned: {
        ...this.snapshot.planned,
        enabled: this.config.previewPlannedFeatures,
        breathingStatus: this.config.previewPlannedFeatures
          ? this.snapshot.planned.breathingStatus
          : 'Preview paused',
        blinksStatus: this.config.previewPlannedFeatures
          ? this.snapshot.planned.blinksStatus
          : 'Preview paused',
      },
    };
    this.emit();
  }

  getConfig(): SignalSourceConfig {
    return { ...this.config };
  }

  getSnapshot(): ReadingSnapshot {
    return this.snapshot;
  }

  subscribe(listener: SignalListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Advance the simulation deterministically by deltaMs.
   * Exposed publicly so unit tests can step exact durations (e.g. 12 s) synchronously.
   */
  public advance(deltaMs: number): void {
    const params = SCENARIO_PARAMS[this.config.scenario];
    const targetEndMs = this.simTimeMs + deltaMs;
    const frameIntervalMs = 1000 / params.fps;

    while (this.nextFrameTimeMs <= targetEndMs) {
      const nominalTs = this.nextFrameTimeMs;
      const dtSec = Math.max(0, (nominalTs - this.lastSampleNominalMs) / 1000);
      this.lastSampleNominalMs = nominalTs;
      this.simTimeMs = nominalTs;

      // Update continuous pulse phase so slider BPM changes stay smooth with no jump
      const pulseFreqHz = this.config.truePulseBpm / 60;
      this.pulsePhaseRad += 2 * Math.PI * pulseFreqHz * dtSec;

      // Update simulated blink EAR (~0.40 open, dips below 0.20 = 1 blink)
      const ear = this.stepEyeAspectRatio(dtSec);
      if (params.hasFace) {
        this.earTrace.push(ear);
        if (this.earTrace.length > 240) this.earTrace.shift();
      }

      // Update quiet breathing window counter & slow breathing wave
      if (params.hasFace && !params.isTalking && params.motionLevel < 0.5 && params.fps >= 10) {
        this.quietBreathingSec = Math.min(60, this.quietBreathingSec + dtSec);
        const breathHz = this.breathingRateTarget / 60;
        this.breathingPhaseRad += 2 * Math.PI * breathHz * dtSec;
        this.breathingWave.push(Math.sin(this.breathingPhaseRad) + 0.08 * this.rng.gaussian());
      } else {
        this.quietBreathingSec = 0;
        if (params.hasFace) {
          this.breathingWave.push(0.25 * this.rng.gaussian());
        }
      }
      if (this.breathingWave.length > 360) this.breathingWave.shift();

      // Advance frame slot; simulate dropped frames if dropProb > 0
      let dropped = 0;
      if (params.dropProb > 0 && this.rng.next() < params.dropProb) {
        dropped = 1;
        this.nextFrameTimeMs += frameIntervalMs;
        // Record drop on next generated sample
        const jitteredTs = nominalTs + this.rng.gaussian() * params.timestampJitterMs;
        this.pushSample(jitteredTs, ear, dropped);
        continue;
      }

      const jitteredTs = Math.max(
        this.frames.length > 0 ? this.frames[this.frames.length - 1].timestampMs + 1 : 0,
        nominalTs + this.rng.gaussian() * params.timestampJitterMs
      );
      this.pushSample(jitteredTs, ear, dropped);
      this.nextFrameTimeMs += frameIntervalMs;
    }

    this.simTimeMs = targetEndMs;
    this.updateSnapshot();
    this.emit();
  }

  private stepEyeAspectRatio(dtSec: number): number {
    this.blinkPhaseSec += dtSec;
    const elapsedSec = this.simTimeMs / 1000;

    // Typical ~17 blinks/min -> mean inter-blink interval ~3.53 s
    const blinkDurationSec = 0.22;
    let ear = 0.4 + this.rng.gaussian() * 0.008;

    const timeSinceBlinkStart = this.blinkPhaseSec - this.nextBlinkAtSec;
    if (timeSinceBlinkStart >= 0 && timeSinceBlinkStart <= blinkDurationSec) {
      const u = timeSinceBlinkStart / blinkDurationSec;
      // Smooth dip from 0.40 down to ~0.12 and back to 0.40
      const dip = Math.sin(Math.PI * u);
      ear = 0.4 - 0.28 * dip + this.rng.gaussian() * 0.005;
      if (ear < 0.2 && !this.inBlinkDip) {
        this.inBlinkDip = true;
        this.totalBlinks += 1;
        this.blinkTimestampsSec.push(elapsedSec);
      }
    } else if (timeSinceBlinkStart > blinkDurationSec) {
      this.inBlinkDip = false;
      this.nextBlinkAtSec = this.blinkPhaseSec + this.rng.range(2.6, 4.4);
    }

    // Keep last 60 seconds of blink timestamps
    const cutoff = elapsedSec - 60;
    while (this.blinkTimestampsSec.length > 0 && this.blinkTimestampsSec[0] < cutoff) {
      this.blinkTimestampsSec.shift();
    }

    return Math.max(0.08, Math.min(0.46, ear));
  }

  private pushSample(timestampMs: number, eyeAspectRatio: number, droppedFramesSincePrev: number): void {
    const params = SCENARIO_PARAMS[this.config.scenario];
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

      // Slow baseline drift (~0.09 Hz + 0.03 Hz)
      const slowDrift =
        params.driftAmp * (0.65 * Math.sin(2 * Math.PI * 0.09 * tSec) + 0.35 * Math.cos(2 * Math.PI * 0.03 * tSec));

      // Shared brightness variations (room lighting flicker + subtle head tilt)
      const sharedBrightness =
        params.sharedBrightnessAmp *
        (0.6 * Math.sin(2 * Math.PI * 0.31 * tSec) +
          0.4 * Math.sin(2 * Math.PI * 0.52 * tSec + 0.8) +
          0.25 * this.rng.gaussian());

      // Pulse waveform: fundamental + small second harmonic (dicrotic shape)
      const pulseWave =
        Math.sin(this.pulsePhaseRad) + 0.15 * Math.sin(2 * this.pulsePhaseRad - 0.6);
      const pulseMod = params.greenPulseDepth * pulseWave;

      // Non-stationary chromatic motion noise (dominant in talking / moving)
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

      const brightness = (r + g + b) / 3;

      this.frames.push({
        timestampMs,
        rgb: [r, g, b],
        brightness,
        motionLevel: Math.max(0, Math.min(1, params.motionLevel + Math.abs(this.rng.gaussian()) * 0.04)),
        hasFace: true,
        eyeAspectRatio,
        exposureLocked: params.exposureLocked,
        droppedFramesSincePrev,
      });
    }

    // Prune rolling buffer to MAX_BUFFER_SECONDS
    const pruneCutoff = timestampMs - MAX_BUFFER_SECONDS * 1000;
    while (this.frames.length > 0 && this.frames[0].timestampMs < pruneCutoff) {
      this.frames.shift();
    }
  }

  private updateSnapshot(): void {
    const params = SCENARIO_PARAMS[this.config.scenario];
    const diagnostics = runPipeline(this.frames, {
      windowSeconds: WINDOW_SECONDS,
      requiredSeconds: REQUIRED_USABLE_SECONDS,
      sampleRateHz: TARGET_SAMPLE_RATE_HZ,
      snrGateDb: SNR_GATE_DB,
    });

    // Update numeric readout once per second (never leave a stale number when gate fails!)
    const prevHasReading = this.lastReadoutState?.hasReading ?? false;
    const justPassedGate = diagnostics.gatePassed && !prevHasReading;
    const shouldUpdateReadout =
      this.lastReadoutState === null ||
      justPassedGate ||
      this.simTimeMs - this.lastReadoutTimeMs >= 1000;

    if (!diagnostics.gatePassed) {
      // Immediately clear stale numbers whenever any quality gate fails
      this.fingerJitter = this.rng.range(-1, 1);
      const fingerBpm = Math.round(this.config.truePulseBpm + this.fingerJitter);
      this.lastReadoutState = {
        hasReading: false,
        cameraBpm: null,
        uncertaintyBpm: null,
        noReadingReason: diagnostics.gateReason,
        meRppgBpm: null,
        meRppgAgrees: null,
        fingerBpm,
        differenceBpm: null,
        withinAllowedError: null,
        snrDb: diagnostics.snrDb,
      };
      if (shouldUpdateReadout) {
        this.lastReadoutTimeMs = this.simTimeMs;
      }
    } else if (shouldUpdateReadout && diagnostics.peakBpm !== null && diagnostics.halfWidthBpm !== null) {
      this.lastReadoutTimeMs = this.simTimeMs;

      const cameraBpm = Math.round(diagnostics.peakBpm * 10) / 10;
      const uncertaintyBpm = Math.round(diagnostics.halfWidthBpm * 10) / 10;

      // Simulated ME-rPPG: POS result + small seeded offset (wider under noisier scenarios)
      this.meRppgDrift = Math.max(
        -params.meRppgOffsetRange,
        Math.min(params.meRppgOffsetRange, this.meRppgDrift * 0.4 + this.rng.gaussian() * (params.meRppgOffsetRange * 0.55))
      );
      const meRppgBpm = Math.round((cameraBpm + this.meRppgDrift) * 10) / 10;
      const meRppgAgrees = Math.abs(cameraBpm - meRppgBpm) <= this.config.agreementThresholdBpm;

      // Simulated finger sensor (MAX30102 on ESP32): true pulse ± ~1 BPM jitter
      this.fingerJitter = this.rng.range(-1, 1);
      const fingerBpm = Math.round(this.config.truePulseBpm + this.fingerJitter);

      const differenceBpm = Math.round(Math.abs(cameraBpm - fingerBpm) * 10) / 10;
      const allowedErrorBpm = computeAllowedErrorBpm(fingerBpm);
      const withinAllowedError = differenceBpm <= allowedErrorBpm;

      this.lastReadoutState = {
        hasReading: true,
        cameraBpm,
        uncertaintyBpm,
        noReadingReason: null,
        meRppgBpm,
        meRppgAgrees,
        fingerBpm,
        differenceBpm,
        withinAllowedError,
        snrDb: diagnostics.snrDb,
      };
    }

    const r = this.lastReadoutState!;
    const allowedErrorBpm = computeAllowedErrorBpm(r.fingerBpm);
    const elapsedSec = this.simTimeMs / 1000;
    const latestFrame = this.frames.length > 0 ? this.frames[this.frames.length - 1] : null;

    // Planned features (Breathing & Blinks) — tagged "Preview, simulated"
    const previewEnabled = this.config.previewPlannedFeatures;
    let breathingBpm: number | null = null;
    let breathingUncertaintyBpm: number | null = null;
    let breathingStatus = 'Preview paused';
    let blinksPerMin: number | null = null;
    let blinksStatus = 'Preview paused';

    if (previewEnabled) {
      if (!params.hasFace) {
        breathingStatus = 'NO READING: Face the camera.';
        blinksStatus = 'NO READING: Face the camera.';
      } else if (params.isTalking) {
        breathingStatus = 'NO READING while talking';
        const windowSec = Math.max(10, Math.min(60, elapsedSec));
        const rawRate = (this.blinkTimestampsSec.length / windowSec) * 60;
        blinksPerMin = elapsedSec < 10 ? 17 : Math.round(rawRate);
        blinksStatus = 'Preview, simulated · typical ~17/min at rest';
      } else if (params.motionLevel >= 0.6) {
        breathingStatus = 'NO READING: Hold still.';
        blinksStatus = 'Preview, simulated · paused while moving';
      } else if (this.quietBreathingSec < BREATHING_REQUIRED_SECONDS) {
        breathingStatus = `Collecting quiet window (${Math.floor(this.quietBreathingSec)}/${BREATHING_REQUIRED_SECONDS} s demo shortcut)`;
        const windowSec = Math.max(10, Math.min(60, elapsedSec));
        const rawRate = (this.blinkTimestampsSec.length / windowSec) * 60;
        blinksPerMin = elapsedSec < 10 ? 17 : Math.round(rawRate);
        blinksStatus = 'Preview, simulated · typical ~17/min at rest';
      } else {
        breathingBpm = Math.max(
          12,
          Math.min(
            18,
            Math.round(this.breathingRateTarget + 0.7 * Math.sin(2 * Math.PI * 0.04 * elapsedSec))
          )
        );
        breathingUncertaintyBpm = 1;
        breathingStatus = 'Normal resting range: 12–18 /min (demo shortcut; real method needs 30–60 s)';
        const windowSec = Math.max(10, Math.min(60, elapsedSec));
        const rawRate = (this.blinkTimestampsSec.length / windowSec) * 60;
        blinksPerMin = elapsedSec < 10 ? 17 : Math.round(rawRate);
        blinksStatus = 'Preview, simulated · typical ~17/min at rest';
      }
    }

    this.snapshot = {
      hasReading: r.hasReading,
      cameraBpm: r.cameraBpm,
      uncertaintyBpm: r.uncertaintyBpm,
      noReadingReason: r.noReadingReason,
      collectingSeconds: Math.min(REQUIRED_USABLE_SECONDS, Math.floor(diagnostics.usableSeconds)),
      requiredSeconds: REQUIRED_USABLE_SECONDS,
      meRppgBpm: r.meRppgBpm,
      meRppgAgrees: r.meRppgAgrees,
      agreementThresholdBpm: this.config.agreementThresholdBpm,
      fingerBpm: r.fingerBpm,
      differenceBpm: r.differenceBpm,
      allowedErrorBpm,
      withinAllowedError: r.withinAllowedError,
      snrDb: diagnostics.snrDb,
      snrGateDb: SNR_GATE_DB,
      fps: diagnostics.captureFps,
      framesLost: diagnostics.framesLost,
      offline: true,
      truePulseBpm: this.config.truePulseBpm,
      scenario: this.config.scenario,
      isTalking: params.isTalking,
      diagnostics,
      planned: {
        enabled: previewEnabled,
        breathingBpm,
        breathingUncertaintyBpm,
        breathingStatus,
        breathingSecondsCollected: Math.floor(this.quietBreathingSec),
        breathingRequiredSeconds: BREATHING_REQUIRED_SECONDS,
        breathingWave: this.breathingWave.slice(-240),
        blinksPerMin,
        eyeAspectRatio: latestFrame?.eyeAspectRatio ?? 0.4,
        earTrace: this.earTrace.slice(-180),
        totalBlinks: this.totalBlinks,
        blinksStatus,
      },
      elapsedSec,
      seed: this.config.seed,
      latestFrame,
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }
}
