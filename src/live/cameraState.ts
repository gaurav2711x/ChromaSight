export type CameraSessionState =
  | 'camera-off'
  | 'requesting'
  | 'permission-denied'
  | 'no-camera'
  | 'no-face'
  | 'collecting'
  | 'ready'
  | 'face-lost'
  | 'camera-stopped';

export interface CameraErrorInfo {
  kind: 'permission-denied' | 'no-camera';
  message: string;
}

export interface FaceBox {
  /** Normalized 0..1 coordinates in video frame space */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FacePatch {
  label: 'forehead' | 'left-cheek' | 'right-cheek';
  /** Normalized 0..1 coordinates in video frame space */
  x: number;
  y: number;
  width: number;
  height: number;
  rgb?: [number, number, number];
}

export interface LiveFaceMetrics {
  detected: boolean;
  faceCount: number;
  usingLargest: boolean;
  box: FaceBox | null;
  patches: FacePatch[];
  positionLabel: 'Centred' | 'Move left' | 'Move right' | 'Move up' | 'Move down' | '—';
  isCentred: boolean;
  distanceLabel: 'Good distance' | 'Move closer' | 'Move farther' | '—';
  lightingLabel: 'Good light' | 'Low light' | 'Very bright' | '—';
  meanBrightness: number | null;
  movementLabel: 'Still' | 'Slight movement' | 'High movement' | '—';
  movementScore: number;
  foreheadRgb: [number, number, number] | null;
  cheekRgb: [number, number, number] | null;
}

export interface CameraStateInput {
  cameraActive: boolean;
  requesting: boolean;
  error: CameraErrorInfo | null;
  wasStoppedByUser: boolean;
  faceDetected: boolean;
  /** Milliseconds elapsed since face was last detected (0 while visible) */
  faceMissingMs: number;
  /** Whether the signal pipeline currently has a valid pulse reading */
  signalReady: boolean;
  /** Whether collecting/ready was active before the face disappeared */
  hadFaceSession: boolean;
}

export interface CameraStateResult {
  state: CameraSessionState;
  /** True only when the simulator is allowed to run and accumulate signal */
  runSimulator: boolean;
  /** True when all prior readings/buffers MUST be cleared immediately */
  shouldClearResults: boolean;
  /** Progress step (1 = Camera, 2 = Face, 3 = Reading) */
  activeStep: 1 | 2 | 3;
  /** Optional status banner message */
  message: string | null;
}

export const FACE_LOST_GRACE_MS = 500;

/**
 * Pure state machine governing camera and face detection lifecycle.
 * Strictly enforces:
 * - No values when camera is off or stopped
 * - Simulator runs ONLY while a face is visible
 * - Face lost > 0.5 s clears all results and resets collection from zero
 * - When face returns after being lost, collection restarts from zero
 */
export function evaluateCameraState(input: CameraStateInput): CameraStateResult {
  if (input.requesting) {
    return {
      state: 'requesting',
      runSimulator: false,
      shouldClearResults: true,
      activeStep: 1,
      message: 'Waiting for camera permission…',
    };
  }

  if (input.error) {
    return {
      state: input.error.kind,
      runSimulator: false,
      shouldClearResults: true,
      activeStep: 1,
      message: input.error.message,
    };
  }

  if (!input.cameraActive) {
    return {
      state: input.wasStoppedByUser ? 'camera-stopped' : 'camera-off',
      runSimulator: false,
      shouldClearResults: true,
      activeStep: 1,
      message: input.wasStoppedByUser ? 'Camera stopped. All buffers cleared.' : null,
    };
  }

  if (!input.faceDetected) {
    if (input.hadFaceSession && input.faceMissingMs > FACE_LOST_GRACE_MS) {
      return {
        state: 'face-lost',
        runSimulator: false,
        shouldClearResults: true,
        activeStep: 2,
        message: 'Face the camera.',
      };
    }

    if (input.hadFaceSession && input.faceMissingMs <= FACE_LOST_GRACE_MS) {
      // Short occlusion grace period (<= 0.5 s): pause simulator without clearing buffers yet
      return {
        state: input.signalReady ? 'ready' : 'collecting',
        runSimulator: false,
        shouldClearResults: false,
        activeStep: input.signalReady ? 3 : 2,
        message: null,
      };
    }

    return {
      state: 'no-face',
      runSimulator: false,
      shouldClearResults: true,
      activeStep: 2,
      message: 'Face the camera.',
    };
  }

  if (input.signalReady) {
    return {
      state: 'ready',
      runSimulator: true,
      shouldClearResults: false,
      activeStep: 3,
      message: null,
    };
  }

  return {
    state: 'collecting',
    runSimulator: true,
    shouldClearResults: false,
    activeStep: 2,
    message: null,
  };
}
