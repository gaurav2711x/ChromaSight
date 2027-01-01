import type { ScenarioId } from '../../types/signal';

export interface HowItWorksStepMeta {
  num: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  shortTitle: string;
  title: string;
  /** Strictly max 2 short sentences */
  caption: string;
  sourceRef: string;
  dataTag: string;
  cameraPreset: {
    /** Azimuth angle in radians (0 = front) */
    azimuth: number;
    /** Polar angle in radians from +Y (Math.PI / 2 = horizon) */
    polar: number;
    distance: number;
    targetY: number;
    targetX?: number;
  };
}

export const HOW_IT_WORKS_STEPS: HowItWorksStepMeta[] = [
  {
    num: 1,
    shortTitle: 'Capture',
    title: '1. Capture',
    caption:
      'A webcam records frames with timestamps at a target 640×480, 30 fps stream. This demo feeds simulated frames with jitter so timing effects stay visible.',
    sourceRef: 'useCameraFace.ts · startCamera() | simulatedSource.ts · advance()',
    dataTag: 'Simulated frames',
    cameraPreset: {
      azimuth: 0.42,
      polar: 1.44,
      distance: 4.35,
      targetY: 0.05,
      targetX: 0.25,
    },
  },
  {
    num: 2,
    shortTitle: 'Find the skin',
    title: '2. Find the skin',
    caption:
      'MediaPipe Face Landmarker anchors forehead and cheek patches onto the largest detected face. Averaging many skin pixels reduces random camera noise.',
    sourceRef: 'faceGeometry.ts · selectLargestFace(), computeFacePatches()',
    dataTag: 'Patch definition · Simulated RGB',
    cameraPreset: {
      azimuth: 0.14,
      polar: 1.48,
      distance: 2.55,
      targetY: 0.22,
    },
  },
  {
    num: 3,
    shortTitle: 'Even timing',
    title: '3. Even timing',
    caption:
      'Real frames never arrive perfectly evenly, which distorts frequency analysis. Linear interpolation resamples each RGB channel onto an even 30 Hz grid.',
    sourceRef: 'dsp/resample.ts · resampleEvenGrid()',
    dataTag: 'Real DSP math',
    cameraPreset: {
      azimuth: -0.34,
      polar: 1.42,
      distance: 3.45,
      targetY: 0.08,
      targetX: -0.18,
    },
  },
  {
    num: 4,
    shortTitle: 'Clean signal',
    title: '4. Clean the signal (POS)',
    caption:
      'Over 1.6 s sub-windows, POS normalizes RGB and removes shared brightness and glare. The arterial pulse cutaway is exaggerated for visibility.',
    sourceRef: 'dsp/pos.ts · computePos()',
    dataTag: 'Real POS · Visual exaggerated',
    cameraPreset: {
      azimuth: -0.52,
      polar: 1.46,
      distance: 2.48,
      targetY: 0.16,
    },
  },
  {
    num: 5,
    shortTitle: 'Find rhythm',
    title: '5. Find the rhythm (FFT)',
    caption:
      'A Hann-windowed, 4096-point zero-padded FFT turns the last 10 s into a frequency spectrum. The tallest peak between 42 and 180 BPM sets the pulse.',
    sourceRef: 'dsp/fft.ts · analyzeSpectrum()',
    dataTag: 'Real FFT math',
    cameraPreset: {
      azimuth: 0.36,
      polar: 1.38,
      distance: 3.45,
      targetY: 0.08,
      targetX: 0.18,
    },
  },
  {
    num: 6,
    shortTitle: 'Check quality',
    title: '6. Check the quality',
    caption:
      'Ordered checks verify face presence, fps, brightness, usable time, motion, and 4 dB SNR. Failing any gate outputs NO READING instead of guessing.',
    sourceRef: 'dsp/pipeline.ts · runPipeline()',
    dataTag: 'Real quality gates',
    cameraPreset: {
      azimuth: 0.0,
      polar: 1.46,
      distance: 2.95,
      targetY: 0.12,
    },
  },
  {
    num: 7,
    shortTitle: 'Show result',
    title: '7. Show the result',
    caption:
      'Valid estimates show the peak BPM ± half-width alongside simulated ME-rPPG and finger comparisons. Allowed error uses max(5 BPM, 10% of finger reading).',
    sourceRef: 'simulatedSource.ts · updateSnapshot() | pipeline.ts · computeAllowedErrorBpm()',
    dataTag: 'POS real · ME-rPPG & finger simulated',
    cameraPreset: {
      azimuth: -0.18,
      polar: 1.48,
      distance: 2.7,
      targetY: 0.14,
    },
  },
];

export const LANDMARK_INDICES = {
  forehead: '[10, 151, 9, 67, 297]',
  leftCheek: '[117, 118, 123, 50, 205]',
  rightCheek: '[346, 347, 352, 280, 425]',
} as const;

export const FAIL_COMPARE_SCENARIOS: { id: ScenarioId; label: string }[] = [
  { id: 'dim-room', label: 'Dim room' },
  { id: 'moving', label: 'Moving' },
  { id: 'talking', label: 'Talking' },
  { id: 'low-fps', label: 'Low fps' },
  { id: 'no-face', label: 'No face' },
];
