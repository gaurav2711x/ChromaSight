import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CameraErrorInfo, LiveFaceMetrics } from '../live/cameraState';
import {
  computeFacePatches,
  describeDistance,
  describeLighting,
  describeMovement,
  describePosition,
  emptyFaceMetrics,
  selectLargestFace,
  type NormalizedLandmark,
} from '../live/faceGeometry';

export interface CameraFaceHookState {
  cameraActive: boolean;
  requesting: boolean;
  modelLoading: boolean;
  modelError: string | null;
  error: CameraErrorInfo | null;
  wasStoppedByUser: boolean;
  faceMetrics: LiveFaceMetrics;
  faceMissingMs: number;
  videoRef: React.RefObject<HTMLVideoElement>;
  startCamera: () => Promise<void>;
  stopCamera: () => void;
}

/**
 * Sample average RGB over a normalized rectangular patch from an offscreen canvas.
 * Runs 100% locally in memory; no pixels are ever saved or transmitted.
 */
function samplePatchRgb(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  x: number,
  y: number,
  pw: number,
  ph: number
): [number, number, number] {
  const sx = Math.max(0, Math.min(w - 1, Math.floor(x * w)));
  const sy = Math.max(0, Math.min(h - 1, Math.floor(y * h)));
  const sw = Math.max(1, Math.min(w - sx, Math.floor(pw * w)));
  const sh = Math.max(1, Math.min(h - sy, Math.floor(ph * h)));
  const data = ctx.getImageData(sx, sy, sw, sh).data;
  let r = 0;
  let g = 0;
  let b = 0;
  const count = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
  }
  if (count <= 0) return [0, 0, 0];
  return [Math.round(r / count), Math.round(g / count), Math.round(b / count)];
}

/**
 * Manages local webcam permission, MediaPipe Face Landmarker (locally served
 * model & WASM files), real-time face localization, and cleanup on exit / tab hide.
 */
export function useCameraFace(enabledOnScreen: boolean): CameraFaceHookState {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const rafRef = useRef<number | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const lastVideoTimeRef = useRef<number>(-1);
  const lastFaceSeenMsRef = useRef<number | null>(null);
  const prevNoseRef = useRef<{ x: number; y: number } | null>(null);
  const smoothedMoveRef = useRef<number>(0);

  const [cameraActive, setCameraActive] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [modelLoading, setModelLoading] = useState(false);
  const [modelError, setModelError] = useState<string | null>(null);
  const [error, setError] = useState<CameraErrorInfo | null>(null);
  const [wasStoppedByUser, setWasStoppedByUser] = useState(false);
  const [faceMetrics, setFaceMetrics] = useState<LiveFaceMetrics>(emptyFaceMetrics);
  const [faceMissingMs, setFaceMissingMs] = useState(0);

  const cancelLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const stopCameraInternal = useCallback(
    (byUser: boolean) => {
      cancelLoop();
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      lastVideoTimeRef.current = -1;
      lastFaceSeenMsRef.current = null;
      prevNoseRef.current = null;
      smoothedMoveRef.current = 0;
      setCameraActive(false);
      setRequesting(false);
      setFaceMissingMs(0);
      setFaceMetrics(emptyFaceMetrics());
      if (byUser) {
        setWasStoppedByUser(true);
        setError(null);
      }
    },
    [cancelLoop]
  );

  const ensureLandmarker = useCallback(async (): Promise<FaceLandmarker | null> => {
    if (landmarkerRef.current) return landmarkerRef.current;
    setModelLoading(true);
    setModelError(null);
    try {
      const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
      const landmarker = await FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: '/mediapipe/face_landmarker.task',
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numFaces: 4,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      landmarkerRef.current = landmarker;
      return landmarker;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load local face detector.';
      setModelError(msg);
      return null;
    } finally {
      setModelLoading(false);
    }
  }, []);

  const runDetectionLoop = useCallback(() => {
    const tick = () => {
      const video = videoRef.current;
      const landmarker = landmarkerRef.current;
      const nowMs = performance.now();

      if (video && landmarker && video.readyState >= 2 && video.videoWidth > 0) {
        if (video.currentTime !== lastVideoTimeRef.current) {
          lastVideoTimeRef.current = video.currentTime;
          try {
            const result = landmarker.detectForVideo(video, nowMs);
            const selected = selectLargestFace(result.faceLandmarks as NormalizedLandmark[][]);

            if (selected) {
              lastFaceSeenMsRef.current = nowMs;
              setFaceMissingMs(0);

              // Anchor forehead & cheek patches to real face landmarks
              const patches = computeFacePatches(selected.box, selected.landmarks);

              // Compute local patch RGB and brightness on a tiny offscreen canvas
              if (!offscreenRef.current) {
                offscreenRef.current = document.createElement('canvas');
              }
              const off = offscreenRef.current;
              const sw = 160;
              const sh = 120;
              if (off.width !== sw || off.height !== sh) {
                off.width = sw;
                off.height = sh;
              }
              const octx = off.getContext('2d', { willReadFrequently: true });
              let meanBrightness: number | null = null;
              let foreheadRgb: [number, number, number] | null = null;
              let cheekRgb: [number, number, number] | null = null;

              if (octx) {
                octx.drawImage(video, 0, 0, sw, sh);
                for (const p of patches) {
                  p.rgb = samplePatchRgb(octx, sw, sh, p.x, p.y, p.width, p.height);
                }
                const fPatch = patches.find((p) => p.label === 'forehead');
                const lPatch = patches.find((p) => p.label === 'left-cheek');
                const rPatch = patches.find((p) => p.label === 'right-cheek');
                foreheadRgb = fPatch?.rgb ?? null;
                if (lPatch?.rgb && rPatch?.rgb) {
                  cheekRgb = [
                    Math.round((lPatch.rgb[0] + rPatch.rgb[0]) / 2),
                    Math.round((lPatch.rgb[1] + rPatch.rgb[1]) / 2),
                    Math.round((lPatch.rgb[2] + rPatch.rgb[2]) / 2),
                  ];
                } else {
                  cheekRgb = lPatch?.rgb ?? rPatch?.rgb ?? null;
                }
                const boxRgb = samplePatchRgb(
                  octx,
                  sw,
                  sh,
                  selected.box.x,
                  selected.box.y,
                  selected.box.width,
                  selected.box.height
                );
                meanBrightness = (boxRgb[0] + boxRgb[1] + boxRgb[2]) / 3;
              }

              // Track head movement from nose tip / box center delta
              const nose = selected.landmarks[1] ?? {
                x: selected.box.x + selected.box.width / 2,
                y: selected.box.y + selected.box.height / 2,
              };
              let instantMove = 0;
              if (prevNoseRef.current) {
                const dx = nose.x - prevNoseRef.current.x;
                const dy = nose.y - prevNoseRef.current.y;
                instantMove = Math.hypot(dx, dy);
              }
              prevNoseRef.current = { x: nose.x, y: nose.y };
              smoothedMoveRef.current = smoothedMoveRef.current * 0.72 + instantMove * 0.28;

              const pos = describePosition(selected.box, true);
              setFaceMetrics({
                detected: true,
                faceCount: selected.faceCount,
                usingLargest: selected.usingLargest,
                box: selected.box,
                patches,
                positionLabel: pos.positionLabel,
                isCentred: pos.isCentred,
                distanceLabel: describeDistance(selected.box),
                lightingLabel: describeLighting(meanBrightness),
                meanBrightness,
                movementLabel: describeMovement(smoothedMoveRef.current),
                movementScore: smoothedMoveRef.current,
                foreheadRgb,
                cheekRgb,
              });
            } else {
              const missing = lastFaceSeenMsRef.current !== null ? nowMs - lastFaceSeenMsRef.current : 9999;
              setFaceMissingMs(missing);
              prevNoseRef.current = null;
              setFaceMetrics(emptyFaceMetrics());
            }
          } catch {
            // Transient frame decode issue — keep loop alive
          }
        } else if (lastFaceSeenMsRef.current !== null) {
          // Update missing timer even if video paused slightly
          const missing = nowMs - lastFaceSeenMsRef.current;
          if (missing > 250) {
            setFaceMissingMs(missing);
          }
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const startCamera = useCallback(async () => {
    setError(null);
    setWasStoppedByUser(false);
    setRequesting(true);

    if (!navigator.mediaDevices?.getUserMedia) {
      setRequesting(false);
      setError({
        kind: 'no-camera',
        message:
          'No camera API available. Camera access requires localhost or HTTPS in a supported browser.',
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      setCameraActive(true);
      setRequesting(false);

      // Load local MediaPipe Face Landmarker model
      const lm = await ensureLandmarker();
      if (lm && streamRef.current) {
        runDetectionLoop();
      }
    } catch (err) {
      setRequesting(false);
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setError({
          kind: 'no-camera',
          message: 'No webcam was found on this device. Connect a camera and try again.',
        });
      } else if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setError({
          kind: 'permission-denied',
          message: 'Camera permission was denied. Allow camera access in your browser and try again.',
        });
      } else {
        setError({
          kind: 'no-camera',
          message:
            err instanceof Error
              ? err.message
              : 'Could not open the camera. Close other apps using it and try again.',
        });
      }
    }
  }, [ensureLandmarker, runDetectionLoop]);

  const stopCamera = useCallback(() => {
    stopCameraInternal(true);
  }, [stopCameraInternal]);

  // Attach stream if video element mounts after stream starts
  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [cameraActive, enabledOnScreen]);

  // Stop camera automatically when leaving the live screen
  useEffect(() => {
    if (!enabledOnScreen && (cameraActive || requesting)) {
      stopCameraInternal(true);
    }
  }, [enabledOnScreen, cameraActive, requesting, stopCameraInternal]);

  // Stop camera automatically when the browser tab is hidden
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden && (streamRef.current || requesting)) {
        stopCameraInternal(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [requesting, stopCameraInternal]);

  // Final cleanup on unmount
  useEffect(() => {
    return () => {
      stopCameraInternal(false);
      if (landmarkerRef.current) {
        landmarkerRef.current.close();
        landmarkerRef.current = null;
      }
    };
  }, [stopCameraInternal]);

  return {
    cameraActive,
    requesting,
    modelLoading,
    modelError,
    error,
    wasStoppedByUser,
    faceMetrics,
    faceMissingMs,
    videoRef,
    startCamera,
    stopCamera,
  };
}
