import { useEffect, useRef } from 'react';
import type { CameraSessionState, LiveFaceMetrics } from '../live/cameraState';

interface FaceViewCanvasProps {
  sessionState: CameraSessionState;
  faceMetrics: LiveFaceMetrics;
  videoRef: React.RefObject<HTMLVideoElement>;
  cameraActive: boolean;
  requesting: boolean;
  modelLoading: boolean;
  modelError: string | null;
  errorMessage: string | null;
  onStartCamera: () => void;
  onStopCamera: () => void;
}

/**
 * Live camera view with locally-served MediaPipe Face Landmarker overlay.
 * Draws the moving face box and forehead/cheek patches anchored to the real face,
 * displays a soft scan line while collecting signal, and shows live face details.
 */
export function FaceViewCanvas({
  sessionState,
  faceMetrics,
  videoRef,
  cameraActive,
  requesting,
  modelLoading,
  modelError,
  errorMessage,
  onStartCamera,
  onStopCamera,
}: FaceViewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const rect = container.getBoundingClientRect();
    const width = Math.max(200, Math.round(rect.width));
    const height = Math.max(180, Math.round(rect.height));

    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    if (!cameraActive || !faceMetrics.detected || !faceMetrics.box) {
      return;
    }

    // Mirror X coordinate to match mirrored self-view video (scaleX(-1))
    const videoEl = videoRef.current;
    const vw = videoEl?.videoWidth || 640;
    const vh = videoEl?.videoHeight || 480;
    // Match object-cover mapping
    const containerAspect = width / height;
    const videoAspect = vw / vh;
    let drawW = width;
    let drawH = height;
    let offsetX = 0;
    let offsetY = 0;
    if (videoAspect > containerAspect) {
      drawH = height;
      drawW = height * videoAspect;
      offsetX = (width - drawW) / 2;
    } else {
      drawW = width;
      drawH = width / videoAspect;
      offsetY = (height - drawH) / 2;
    }

    const mapRect = (nx: number, ny: number, nw: number, nh: number) => {
      const mirroredX = 1 - (nx + nw);
      return {
        x: offsetX + mirroredX * drawW,
        y: offsetY + ny * drawH,
        w: nw * drawW,
        h: nh * drawH,
      };
    };

    const box = mapRect(
      faceMetrics.box.x,
      faceMetrics.box.y,
      faceMetrics.box.width,
      faceMetrics.box.height
    );

    const boxColor = sessionState === 'ready' ? '#0B7F62' : '#3B3FD8';

    // Moving face bounding box
    ctx.strokeStyle = boxColor;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, 10);
    ctx.stroke();

    // Forehead and cheek patches moving with the real face
    for (const p of faceMetrics.patches) {
      const pr = mapRect(p.x, p.y, p.width, p.height);
      ctx.fillStyle = 'rgba(229, 72, 106, 0.22)';
      ctx.strokeStyle = '#E5486A';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(pr.x, pr.y, pr.w, pr.h, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 10px "IBM Plex Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = p.label === 'forehead' ? 'Forehead' : p.label === 'left-cheek' ? 'Cheek' : 'Cheek';
      ctx.fillText(label, pr.x + pr.w / 2, pr.y + pr.h / 2);
    }
  }, [cameraActive, faceMetrics, sessionState, videoRef]);

  const showScanLine = cameraActive && sessionState === 'collecting' && faceMetrics.detected;

  return (
    <section className="flex h-full flex-col rounded-xl border border-[#E2E6F0] bg-[#FFFFFF] p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-[#14203A]">Camera view</h2>
          <p className="text-xs text-[#56627A]">
            Local MediaPipe Face Landmarker · video never leaves this laptop
          </p>
        </div>

        {cameraActive && (
          <button
            type="button"
            onClick={onStopCamera}
            className="rounded-lg border border-[#E2E6F0] bg-[#F7F8FC] px-3 py-1.5 text-xs font-semibold text-[#14203A] transition-colors duration-200 hover:border-[#B5192F] hover:text-[#B5192F]"
          >
            Stop camera
          </button>
        )}
      </div>

      {/* Video + landmark overlay frame */}
      <div
        ref={containerRef}
        className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-[#EEF1F7]"
      >
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-250 ${
            cameraActive ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
          style={{ transform: 'scaleX(-1)' }}
        />

        <canvas
          ref={canvasRef}
          className="pointer-events-none absolute inset-0 z-10 h-full w-full"
          aria-label="Live camera feed with face box and skin patches"
        />

        {/* Soft scan line while collecting signal */}
        {showScanLine && (
          <div
            aria-hidden="true"
            className="cs-scanline pointer-events-none absolute right-6 left-6 z-20 h-0.5 rounded-full bg-[#3B3FD8]"
          />
        )}

        {/* Camera off / stopped state */}
        {!cameraActive && !requesting && (sessionState === 'camera-off' || sessionState === 'camera-stopped') && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#FFFFFF] text-[#3B3FD8] shadow-sm">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M23 7l-7 5 7 5V7zM14 5H3a2 2 0 00-2 2v10a2 2 0 002 2h11a2 2 0 002-2V7a2 2 0 00-2-2z"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <p className="text-sm font-semibold text-[#14203A]">
              {sessionState === 'camera-stopped' ? 'Camera stopped' : 'Camera is off'}
            </p>
            <p className="mt-1 max-w-xs text-xs text-[#56627A]">
              {sessionState === 'camera-stopped'
                ? 'Camera light is off and all results and buffers have been cleared.'
                : 'Start your webcam to locate your face locally. All vital signs remain simulated.'}
            </p>
            <button
              type="button"
              onClick={onStartCamera}
              className="mt-4 rounded-lg bg-[#3B3FD8] px-5 py-2.5 text-sm font-semibold text-[#FFFFFF] transition-colors duration-200 hover:bg-[#2F33B5]"
            >
              Start camera
            </button>
          </div>
        )}

        {/* Requesting permission */}
        {requesting && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#EEF1F7] p-6 text-center">
            <p className="text-sm font-semibold text-[#14203A]">Waiting for camera permission…</p>
            <p className="mt-1 text-xs text-[#56627A]">Approve access in your browser bar.</p>
          </div>
        )}

        {/* Permission denied or no camera */}
        {(sessionState === 'permission-denied' || sessionState === 'no-camera') && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#FEF3E6] p-6 text-center">
            <p className="text-sm font-bold text-[#9A5300]">
              ▲ {sessionState === 'permission-denied' ? 'Permission denied' : 'No camera available'}
            </p>
            <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#14203A]">
              {errorMessage ?? 'Could not access a camera on this device.'}
            </p>
            <button
              type="button"
              onClick={onStartCamera}
              className="mt-4 rounded-lg bg-[#3B3FD8] px-5 py-2.5 text-sm font-semibold text-[#FFFFFF] transition-colors duration-200 hover:bg-[#2F33B5]"
            >
              Try again
            </button>
          </div>
        )}

        {/* Multiple faces notice */}
        {cameraActive && faceMetrics.usingLargest && (
          <div className="absolute top-3 left-3 z-20 rounded-md bg-[#14203A]/85 px-2.5 py-1 text-xs font-medium text-[#FFFFFF]">
            {faceMetrics.faceCount} faces detected — using the largest face
          </div>
        )}

        {/* Camera on, no face */}
        {cameraActive && !faceMetrics.detected && !modelLoading && (
          <div className="pointer-events-none absolute right-3 bottom-3 left-3 z-20 rounded-lg bg-[#14203A]/85 px-3 py-2 text-center text-xs font-semibold text-[#FFFFFF]">
            ▲ No face detected — face the camera.
          </div>
        )}

        {modelLoading && (
          <div className="absolute right-3 bottom-3 left-3 z-20 rounded-lg bg-[#14203A]/85 px-3 py-2 text-center text-xs font-medium text-[#FFFFFF]">
            Loading local face detector…
          </div>
        )}

        {modelError && (
          <div className="absolute right-3 bottom-3 left-3 z-20 rounded-lg bg-[#B5192F] px-3 py-2 text-center text-xs font-medium text-[#FFFFFF]">
            Face detector error: {modelError}
          </div>
        )}
      </div>

      {/* Live face details grid (real detection & position from camera) */}
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <DetailCell
          label="Face detected"
          value={cameraActive ? (faceMetrics.detected ? 'Yes' : 'No') : '—'}
          tone={cameraActive ? (faceMetrics.detected ? 'ok' : 'warn') : 'muted'}
        />
        <DetailCell
          label="Position"
          value={cameraActive && faceMetrics.detected ? faceMetrics.positionLabel : '—'}
          tone={
            cameraActive && faceMetrics.detected
              ? faceMetrics.isCentred
                ? 'ok'
                : 'warn'
              : 'muted'
          }
        />
        <DetailCell
          label="Distance"
          value={cameraActive && faceMetrics.detected ? faceMetrics.distanceLabel : '—'}
          tone={
            cameraActive && faceMetrics.detected
              ? faceMetrics.distanceLabel === 'Good distance'
                ? 'ok'
                : 'warn'
              : 'muted'
          }
        />
        <DetailCell
          label="Lighting"
          value={
            cameraActive && faceMetrics.detected && faceMetrics.meanBrightness !== null
              ? `${faceMetrics.lightingLabel} (${Math.round(faceMetrics.meanBrightness)})`
              : '—'
          }
          tone={
            cameraActive && faceMetrics.detected
              ? faceMetrics.lightingLabel === 'Good light'
                ? 'ok'
                : 'warn'
              : 'muted'
          }
        />
        <DetailCell
          label="Movement"
          value={cameraActive && faceMetrics.detected ? faceMetrics.movementLabel : '—'}
          tone={
            cameraActive && faceMetrics.detected
              ? faceMetrics.movementLabel === 'Still'
                ? 'ok'
                : 'warn'
              : 'muted'
          }
        />
        <DetailCell
          label="Patch RGB (camera)"
          value={
            cameraActive && faceMetrics.detected && faceMetrics.foreheadRgb
              ? `${faceMetrics.foreheadRgb[0]}, ${faceMetrics.foreheadRgb[1]}, ${faceMetrics.foreheadRgb[2]}`
              : '—'
          }
          tone="muted"
        />
      </div>
    </section>
  );
}

function DetailCell({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: 'ok' | 'warn' | 'muted';
}) {
  const toneClass =
    tone === 'ok'
      ? 'text-[#0B7F62]'
      : tone === 'warn'
        ? 'text-[#9A5300]'
        : 'text-[#14203A]';
  return (
    <div className="rounded-lg bg-[#F7F8FC] px-2.5 py-2">
      <div className="text-[11px] text-[#56627A]">{label}</div>
      <div className={`mt-0.5 truncate text-xs font-semibold tabular-nums ${toneClass}`}>
        {value}
      </div>
    </div>
  );
}
