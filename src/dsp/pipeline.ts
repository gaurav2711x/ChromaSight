import type { FrameSample, PipelineStepDiagnostics } from '../types/signal';
import { analyzeSpectrum, MAX_BAND_HZ, MIN_BAND_HZ } from './fft';
import { computePos } from './pos';
import { resampleEvenGrid, type TimedRgbSample } from './resample';

export const TARGET_SAMPLE_RATE_HZ = 30;
export const WINDOW_SECONDS = 10;
export const REQUIRED_USABLE_SECONDS = 9;
export const MIN_FPS = 10;
export const SNR_GATE_DB = 4;
export const DIM_BRIGHTNESS_THRESHOLD = 75;
export const HIGH_MOTION_THRESHOLD = 0.6;
export const POS_SUBWINDOW_SECONDS = 1.6;

/**
 * ANSI/AAMI EC13 allowed error threshold:
 * 5 BPM or 10% of the reference reading, whichever is greater.
 */
export function computeAllowedErrorBpm(fingerBpm: number): number {
  return Math.max(5, Math.abs(fingerBpm) * 0.1);
}

/**
 * Measure effective frame rate from recent frame timestamps (last 2 seconds).
 */
export function measureFps(frames: FrameSample[]): number {
  if (frames.length < 2) return 0;
  const endTs = frames[frames.length - 1].timestampMs;
  const cutoffTs = endTs - 2000;

  let startIdx = frames.length - 1;
  while (startIdx > 0 && frames[startIdx - 1].timestampMs >= cutoffTs) {
    startIdx--;
  }

  const spanSec = (endTs - frames[startIdx].timestampMs) / 1000;
  const intervals = frames.length - 1 - startIdx;
  if (spanSec <= 0 || intervals <= 0) return 0;
  return intervals / spanSec;
}

/**
 * Run Steps 3-7 of the ChromaSight Mode 1 pipeline on a rolling buffer of frames.
 */
export function runPipeline(
  frames: FrameSample[],
  options?: {
    windowSeconds?: number;
    requiredSeconds?: number;
    sampleRateHz?: number;
    snrGateDb?: number;
    minFps?: number;
  }
): PipelineStepDiagnostics {
  const windowSeconds = options?.windowSeconds ?? WINDOW_SECONDS;
  const requiredSeconds = options?.requiredSeconds ?? REQUIRED_USABLE_SECONDS;
  const sampleRateHz = options?.sampleRateHz ?? TARGET_SAMPLE_RATE_HZ;
  const snrGateDb = options?.snrGateDb ?? SNR_GATE_DB;
  const minFps = options?.minFps ?? MIN_FPS;

  if (frames.length === 0) {
    return {
      captureFps: 0,
      framesLost: 0,
      exposureLocked: true,
      hasFace: false,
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
    };
  }

  const endTs = frames[frames.length - 1].timestampMs;
  const windowStartTs = endTs - windowSeconds * 1000;
  const windowFrames = frames.filter((f) => f.timestampMs >= windowStartTs);

  const captureFps = measureFps(windowFrames);
  const framesLost = windowFrames.reduce((acc, f) => acc + f.droppedFramesSincePrev, 0);
  const latestFrame = windowFrames[windowFrames.length - 1];

  // Recent 1.5s window for immediate face/brightness/motion state
  const recentCutoff = endTs - 1500;
  const recentFrames = windowFrames.filter((f) => f.timestampMs >= recentCutoff);
  const recentFaceCount = recentFrames.filter((f) => f.hasFace && f.rgb !== null).length;
  const hasFace = recentFrames.length > 0 && recentFaceCount / recentFrames.length >= 0.5;

  const meanBrightness =
    recentFrames.length > 0
      ? recentFrames.reduce((sum, f) => sum + f.brightness, 0) / recentFrames.length
      : 0;

  const meanMotion =
    recentFrames.length > 0
      ? recentFrames.reduce((sum, f) => sum + f.motionLevel, 0) / recentFrames.length
      : 0;

  const validSamples: TimedRgbSample[] = [];
  for (const f of windowFrames) {
    if (f.hasFace && f.rgb !== null) {
      validSamples.push({ timestampMs: f.timestampMs, rgb: f.rgb });
    }
  }

  // Count usable seconds based on timestamp gaps covered by valid face frames
  let usableMs = 0;
  for (let i = 1; i < windowFrames.length; i++) {
    const prev = windowFrames[i - 1];
    const curr = windowFrames[i];
    const dt = curr.timestampMs - prev.timestampMs;
    if (prev.hasFace && curr.hasFace && prev.rgb !== null && curr.rgb !== null && dt > 0 && dt <= 250) {
      usableMs += dt;
    }
  }
  const usableSeconds = Math.min(windowSeconds, usableMs / 1000);

  // Raw green trace for "How it works" Step 3 visualization
  const rawTimestampsMs = windowFrames.map((f) => f.timestampMs);
  const rawGreen = windowFrames.map((f) => (f.rgb ? f.rgb[1] : NaN));

  // Step 3: Even-grid resampling
  const resampled = resampleEvenGrid(validSamples, sampleRateHz, windowSeconds, endTs);

  // Step 4: POS algorithm (1.6 s sub-windows, overlap-add)
  const posWave =
    resampled.g.length >= Math.round(POS_SUBWINDOW_SECONDS * sampleRateHz)
      ? computePos(resampled.r, resampled.g, resampled.b, sampleRateHz, POS_SUBWINDOW_SECONDS)
      : [];

  // Step 5: Hann-windowed zero-padded FFT
  const spectrumAnalysis =
    posWave.length >= 16
      ? analyzeSpectrum(posWave, sampleRateHz, {
          minHz: MIN_BAND_HZ,
          maxHz: MAX_BAND_HZ,
        })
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

  // Step 6: Quality gate (order matters so the visitor always gets the clearest reason)
  let gatePassed = false;
  let gateReason: string | null = null;

  if (!hasFace) {
    gateReason = 'Face the camera.';
  } else if (windowFrames.length >= 3 && captureFps < minFps) {
    gateReason = 'Camera is too slow.';
  } else if (meanBrightness < DIM_BRIGHTNESS_THRESHOLD) {
    gateReason = 'Too dark. Turn on the ring light.';
  } else if (usableSeconds < requiredSeconds) {
    const shownSec = Math.min(Math.floor(usableSeconds), requiredSeconds - 1);
    gateReason = `Collecting signal, ${shownSec} of ${requiredSeconds} s`;
  } else if (meanMotion >= HIGH_MOTION_THRESHOLD && (spectrumAnalysis.snrDb === null || spectrumAnalysis.snrDb < snrGateDb)) {
    gateReason = 'Hold still.';
  } else if (meanMotion >= HIGH_MOTION_THRESHOLD) {
    gateReason = 'Hold still.';
  } else if (spectrumAnalysis.snrDb === null || spectrumAnalysis.snrDb < snrGateDb) {
    gateReason = meanMotion >= 0.25 ? 'Too much motion or talking.' : 'Weak signal (below 4 dB gate).';
  } else if (spectrumAnalysis.peakBpm === null || spectrumAnalysis.halfWidthBpm === null) {
    gateReason = 'Weak signal (below 4 dB gate).';
  } else {
    gatePassed = true;
    gateReason = null;
  }

  return {
    captureFps,
    framesLost,
    exposureLocked: latestFrame?.exposureLocked ?? true,
    hasFace,
    meanBrightness,
    usableSeconds,
    rawTimestampsMs,
    rawGreen,
    resampledTimesSec: resampled.timesSec,
    resampledGreen: resampled.g,
    posWave,
    spectrum: spectrumAnalysis.bins,
    peakFreqHz: spectrumAnalysis.peakFreqHz,
    peakBpm: spectrumAnalysis.peakBpm,
    halfWidthBpm: spectrumAnalysis.halfWidthBpm,
    snrDb: spectrumAnalysis.snrDb,
    gatePassed,
    gateReason,
    motionLevel: meanMotion,
  };
}
