export type ScenarioId =
  | 'good-light'
  | 'dim-room'
  | 'talking'
  | 'moving'
  | 'low-fps'
  | 'no-face';

export interface ScenarioDefinition {
  id: ScenarioId;
  label: string;
  shortDescription: string;
  expectedOutcome: string;
}

export interface FrameSample {
  /** Monotonic timestamp in milliseconds */
  timestampMs: number;
  /** Mean RGB values over skin region (0-255), or null if no face detected */
  rgb: [number, number, number] | null;
  /** Measured or nominal scene brightness (0-255) */
  brightness: number;
  /** Estimated motion magnitude (0 = still, higher = more movement) */
  motionLevel: number;
  /** Whether a face skin region was detected for this frame */
  hasFace: boolean;
  /** Simulated Eye Aspect Ratio (~0.4 open, <0.2 blink) */
  eyeAspectRatio: number;
  /** Whether this frame had a valid lockable exposure */
  exposureLocked: boolean;
  /** Whether a frame was dropped right before this sample */
  droppedFramesSincePrev: number;
}

export interface SpectrumBin {
  freqHz: number;
  bpm: number;
  power: number;
  normalizedPower: number;
  inSearchBand: boolean;
}

export interface PipelineStepDiagnostics {
  captureFps: number;
  framesLost: number;
  exposureLocked: boolean;
  hasFace: boolean;
  meanBrightness: number;
  usableSeconds: number;
  rawTimestampsMs: number[];
  rawGreen: number[];
  resampledTimesSec: number[];
  resampledGreen: number[];
  posWave: number[];
  spectrum: SpectrumBin[];
  peakFreqHz: number | null;
  peakBpm: number | null;
  halfWidthBpm: number | null;
  snrDb: number | null;
  gatePassed: boolean;
  gateReason: string | null;
  motionLevel: number;
}

export interface PlannedFeaturePreview {
  enabled: boolean;
  breathingBpm: number | null;
  breathingUncertaintyBpm: number | null;
  breathingStatus: string;
  breathingSecondsCollected: number;
  breathingRequiredSeconds: number;
  breathingWave: number[];
  blinksPerMin: number | null;
  eyeAspectRatio: number;
  earTrace: number[];
  totalBlinks: number;
  blinksStatus: string;
}

export interface ReadingSnapshot {
  /** True when the camera pulse estimate passes every quality gate */
  hasReading: boolean;
  /** POS-derived camera pulse estimate (BPM), null when NO READING */
  cameraBpm: number | null;
  /** Uncertainty half-width (± BPM) derived from FFT peak width, null when NO READING */
  uncertaintyBpm: number | null;
  /** Clear human-readable reason when NO READING */
  noReadingReason: string | null;
  /** Warmup progress line e.g. "Collecting signal, 5 of 9 s" */
  collectingSeconds: number;
  requiredSeconds: number;
  /** Simulated ME-rPPG model output (derived from POS + small seeded offset) */
  meRppgBpm: number | null;
  meRppgAgrees: boolean | null;
  agreementThresholdBpm: number;
  /** Simulated finger reference sensor (MAX30102 on ESP32) */
  fingerBpm: number;
  /** Absolute difference between camera estimate and finger reference */
  differenceBpm: number | null;
  /** ANSI/AAMI EC13 allowed error: max(5 BPM, 10% of finger reading) */
  allowedErrorBpm: number;
  withinAllowedError: boolean | null;
  /** Measured SNR in dB within the 0.7-3.0 Hz search band */
  snrDb: number | null;
  /** Fixed 4 dB quality gate threshold */
  snrGateDb: number;
  /** Frame timing & health stats */
  fps: number;
  framesLost: number;
  offline: boolean;
  /** Hidden true pulse used by simulator (only shown in presenter panel) */
  truePulseBpm: number;
  /** Current active scenario */
  scenario: ScenarioId;
  /** Scenario flag used by planned breathing preview */
  isTalking: boolean;
  /** Live pipeline diagnostics for charts and How it works screen */
  diagnostics: PipelineStepDiagnostics;
  /** Planned features preview state (Breathing & Blinks, tagged "Preview, simulated") */
  planned: PlannedFeaturePreview;
  /** Simulation timestamp in seconds */
  elapsedSec: number;
  /** Seed currently in use for deterministic replay */
  seed: number;
  /** Latest frame's face metadata */
  latestFrame: FrameSample | null;
}

export interface SignalSourceConfig {
  truePulseBpm: number;
  scenario: ScenarioId;
  agreementThresholdBpm: number;
  previewPlannedFeatures: boolean;
  seed: number;
}

export type SignalListener = (snapshot: ReadingSnapshot) => void;

/**
 * Core abstraction separating data generation/acquisition from the UI.
 * A future Python FastAPI WebSocket backend can implement this exact interface
 * and drop straight into the React UI without changing UI components.
 */
export interface SignalSource {
  start(): void;
  stop(): void;
  reset(seed?: number): void;
  configure(partial: Partial<SignalSourceConfig>): void;
  getConfig(): SignalSourceConfig;
  getSnapshot(): ReadingSnapshot;
  subscribe(listener: SignalListener): () => void;
}
