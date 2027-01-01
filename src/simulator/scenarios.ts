import type { ScenarioDefinition, ScenarioId } from '../types/signal';

export interface ScenarioParams {
  /** Target capture frame rate in fps */
  fps: number;
  /** Baseline skin colour [R, G, B] (0-255) */
  baseRgb: [number, number, number];
  /** Pulse modulation depth in green (default ~0.01 = 1%) */
  greenPulseDepth: number;
  /** Amplitude of slow baseline drift (fraction of channel) */
  driftAmp: number;
  /** Amplitude of shared brightness variation (fraction of channel) */
  sharedBrightnessAmp: number;
  /** Standard deviation of independent per-channel noise (RGB counts) */
  independentNoiseStd: number;
  /** Motion burst amplitude (multiplies non-stationary RGB distortion) */
  motionArtifactAmp: number;
  /** Reported scene motion level (0 = still, 1 = walking) */
  motionLevel: number;
  /** Timestamp jitter standard deviation in ms */
  timestampJitterMs: number;
  /** Probability of dropping a frame (0-1) */
  dropProb: number;
  /** Whether a face is present in frame */
  hasFace: boolean;
  /** Whether camera exposure can be locked */
  exposureLocked: boolean;
  /** Whether person is talking (blocks planned breathing preview) */
  isTalking: boolean;
  /** Offset scale applied to simulated ME-rPPG relative to POS */
  meRppgOffsetRange: number;
}

export const SCENARIOS: ScenarioDefinition[] = [
  {
    id: 'good-light',
    label: 'Good light, sitting still',
    shortDescription: 'Low noise',
    expectedOutcome: 'Pulse ± range',
  },
  {
    id: 'dim-room',
    label: 'Dim room',
    shortDescription: 'Brightness ~44 of 255, much more noise',
    expectedOutcome: 'NO READING: "Too dark. Turn on the ring light."',
  },
  {
    id: 'talking',
    label: 'Talking',
    shortDescription: 'More noise and motion',
    expectedOutcome: 'Weaker SNR; pulse may drop to NO READING',
  },
  {
    id: 'moving',
    label: 'Moving or walking',
    shortDescription: 'Large motion noise',
    expectedOutcome: 'NO READING: "Hold still."',
  },
  {
    id: 'low-fps',
    label: 'Low frame rate',
    shortDescription: 'Below 10 fps',
    expectedOutcome: 'NO READING: "Camera is too slow."',
  },
  {
    id: 'no-face',
    label: 'No face',
    shortDescription: 'Skin area missing',
    expectedOutcome: 'NO READING: "Face the camera."',
  },
];

export const SCENARIO_PARAMS: Record<ScenarioId, ScenarioParams> = {
  'good-light': {
    fps: 30,
    baseRgb: [190, 150, 130],
    greenPulseDepth: 0.01,
    driftAmp: 0.018,
    sharedBrightnessAmp: 0.02,
    independentNoiseStd: 0.12,
    motionArtifactAmp: 0.0,
    motionLevel: 0.05,
    timestampJitterMs: 2.2,
    dropProb: 0,
    hasFace: true,
    exposureLocked: true,
    isTalking: false,
    meRppgOffsetRange: 2.2,
  },
  'dim-room': {
    fps: 30,
    // Mean brightness ≈ (53 + 44 + 35) / 3 = 44.0 of 255
    baseRgb: [53, 44, 35],
    greenPulseDepth: 0.01,
    driftAmp: 0.03,
    sharedBrightnessAmp: 0.04,
    independentNoiseStd: 2.4,
    motionArtifactAmp: 0.02,
    motionLevel: 0.08,
    timestampJitterMs: 3.0,
    dropProb: 0,
    hasFace: true,
    exposureLocked: false,
    isTalking: false,
    meRppgOffsetRange: 6.5,
  },
  talking: {
    fps: 30,
    baseRgb: [190, 150, 130],
    greenPulseDepth: 0.01,
    driftAmp: 0.028,
    sharedBrightnessAmp: 0.05,
    independentNoiseStd: 0.85,
    motionArtifactAmp: 0.018,
    motionLevel: 0.35,
    timestampJitterMs: 3.2,
    dropProb: 0.01,
    hasFace: true,
    exposureLocked: true,
    isTalking: true,
    meRppgOffsetRange: 5.5,
  },
  moving: {
    fps: 30,
    baseRgb: [190, 150, 130],
    greenPulseDepth: 0.01,
    driftAmp: 0.06,
    sharedBrightnessAmp: 0.14,
    independentNoiseStd: 3.5,
    motionArtifactAmp: 0.09,
    motionLevel: 0.88,
    timestampJitterMs: 4.5,
    dropProb: 0.03,
    hasFace: true,
    exposureLocked: false,
    isTalking: false,
    meRppgOffsetRange: 9.0,
  },
  'low-fps': {
    fps: 7,
    baseRgb: [190, 150, 130],
    greenPulseDepth: 0.01,
    driftAmp: 0.018,
    sharedBrightnessAmp: 0.02,
    independentNoiseStd: 0.35,
    motionArtifactAmp: 0.0,
    motionLevel: 0.06,
    timestampJitterMs: 12.0,
    dropProb: 0.08,
    hasFace: true,
    exposureLocked: true,
    isTalking: false,
    meRppgOffsetRange: 4.0,
  },
  'no-face': {
    fps: 30,
    baseRgb: [190, 150, 130],
    greenPulseDepth: 0,
    driftAmp: 0,
    sharedBrightnessAmp: 0,
    independentNoiseStd: 0,
    motionArtifactAmp: 0,
    motionLevel: 0,
    timestampJitterMs: 1.5,
    dropProb: 0,
    hasFace: false,
    exposureLocked: true,
    isTalking: false,
    meRppgOffsetRange: 0,
  },
};
