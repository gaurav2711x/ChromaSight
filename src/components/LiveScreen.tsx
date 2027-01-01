import { useEasedNumber } from '../hooks/useEasedNumber';
import type { CameraSessionState, LiveFaceMetrics } from '../live/cameraState';
import type { ReadingSnapshot } from '../types/signal';
import { formatBpm } from '../utils/format';
import { BlinksCard } from './BlinksCard';
import { BreathingCard } from './BreathingCard';
import { FaceViewCanvas } from './FaceViewCanvas';
import { SignalQualityMeter } from './SignalQualityMeter';
import { SpectrumCanvas } from './SpectrumCanvas';
import { WaveformCanvas } from './WaveformCanvas';

interface LiveScreenProps {
  snapshot: ReadingSnapshot;
  sessionState: CameraSessionState;
  activeStep: 1 | 2 | 3;
  runSimulator: boolean;
  faceMetrics: LiveFaceMetrics;
  cameraActive: boolean;
  requesting: boolean;
  modelLoading: boolean;
  modelError: string | null;
  errorMessage: string | null;
  videoRef: React.RefObject<HTMLVideoElement>;
  onStartCamera: () => void;
  onStopCamera: () => void;
}

const PROGRESS_STEPS = [
  { num: 1 as const, label: 'Camera' },
  { num: 2 as const, label: 'Face' },
  { num: 3 as const, label: 'Reading' },
];

export function LiveScreen({
  snapshot,
  sessionState,
  activeStep,
  runSimulator,
  faceMetrics,
  cameraActive,
  requesting,
  modelLoading,
  modelError,
  errorMessage,
  videoRef,
  onStartCamera,
  onStopCamera,
}: LiveScreenProps) {
  const showResultsArea =
    sessionState === 'collecting' ||
    sessionState === 'ready' ||
    sessionState === 'no-face' ||
    sessionState === 'face-lost';

  const hasValidPulse =
    runSimulator &&
    snapshot.hasReading &&
    snapshot.cameraBpm !== null &&
    snapshot.uncertaintyBpm !== null;

  // Ease numbers smoothly without EVER keeping an old value when null
  const easedCameraBpm = useEasedNumber(hasValidPulse ? snapshot.cameraBpm : null, 250);
  const easedUncertainty = useEasedNumber(hasValidPulse ? snapshot.uncertaintyBpm : null, 250);
  const easedFingerBpm = useEasedNumber(
    runSimulator ? snapshot.fingerBpm : null,
    250
  );

  // Beat duration synced to displayed pulse (e.g., 72 BPM -> 0.833 s)
  const beatDurationSec =
    hasValidPulse && snapshot.cameraBpm
      ? Math.max(0.35, Math.min(1.5, 60 / snapshot.cameraBpm))
      : 0;

  const isBlankCameraState =
    sessionState === 'camera-off' ||
    sessionState === 'camera-stopped' ||
    sessionState === 'permission-denied' ||
    sessionState === 'no-camera' ||
    sessionState === 'requesting';

  const emptyChartMessage = isBlankCameraState
    ? 'Start the camera to begin.'
    : sessionState === 'no-face' || sessionState === 'face-lost'
      ? 'NO READING: Face the camera.'
      : undefined;

  return (
    <main className="cs-enter mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-5 px-4 py-5 sm:px-6 lg:px-8">
      {/* Three-step progress indicator: Camera → Face → Reading */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ol
          aria-label="Analysis progress"
          className="flex flex-wrap items-center gap-2 text-sm"
        >
          {PROGRESS_STEPS.map((step, idx) => {
            const done = activeStep > step.num;
            const current = activeStep === step.num;
            return (
              <li key={step.num} className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold transition-colors duration-250 ${
                    current
                      ? 'bg-[#3B3FD8] text-[#FFFFFF]'
                      : done
                        ? 'bg-[#E6F5F0] text-[#0B7F62]'
                        : 'bg-[#FFFFFF] text-[#56627A] border border-[#E2E6F0]'
                  }`}
                >
                  <span>{done ? '✓' : step.num}</span>
                  <span>{step.label}</span>
                </span>
                {idx < PROGRESS_STEPS.length - 1 && (
                  <span aria-hidden="true" className="text-[#9AA5B8]">
                    →
                  </span>
                )}
              </li>
            );
          })}
        </ol>

        {/* Impossible-to-miss transparency notice beside readings */}
        <p className="rounded-lg border border-[#B5192F]/30 bg-[#FDF2F4] px-3 py-1 text-xs font-semibold text-[#B5192F]">
          Simulated values, not measured from you.
        </p>
      </div>

      {/* Top row: Camera view (left) + Pulse & quality panel (right) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <FaceViewCanvas
            sessionState={sessionState}
            faceMetrics={faceMetrics}
            videoRef={videoRef}
            cameraActive={cameraActive}
            requesting={requesting}
            modelLoading={modelLoading}
            modelError={modelError}
            errorMessage={errorMessage}
            onStartCamera={onStartCamera}
            onStopCamera={onStopCamera}
          />
        </div>

        <section className="flex flex-col justify-between gap-4 rounded-xl border border-[#E2E6F0] bg-[#FFFFFF] p-5 lg:col-span-7">
          {isBlankCameraState ? (
            <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
              <p className="text-lg font-semibold text-[#14203A]">
                {sessionState === 'permission-denied'
                  ? 'Camera permission needed'
                  : sessionState === 'no-camera'
                    ? 'No camera detected'
                    : sessionState === 'camera-stopped'
                      ? 'Camera stopped'
                      : 'Start camera to begin analysis'}
              </p>
              <p className="mt-2 max-w-md text-sm text-[#56627A]">
                {errorMessage ??
                  'No readings are shown until the camera is running and a real face is detected locally.'}
              </p>
              {sessionState !== 'requesting' && (
                <button
                  type="button"
                  onClick={onStartCamera}
                  className="mt-5 rounded-lg bg-[#3B3FD8] px-6 py-2.5 text-sm font-semibold text-[#FFFFFF] transition-colors duration-200 hover:bg-[#2F33B5]"
                >
                  {sessionState === 'permission-denied' || sessionState === 'no-camera'
                    ? 'Try again'
                    : 'Start camera'}
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Largest element: Camera pulse (estimate) */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E2E6F0] pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#56627A]">
                    <span>Camera pulse (estimate)</span>
                    <span className="rounded bg-[#FDF2F4] px-1.5 py-0.5 text-[10px] font-bold text-[#B5192F]">
                      simulated
                    </span>
                  </div>

                  {hasValidPulse && easedCameraBpm !== null && easedUncertainty !== null ? (
                    <div className="mt-2 flex flex-wrap items-center gap-3 tabular-nums">
                      {/* Heartbeat icon beating at the displayed pulse */}
                      <span
                        aria-hidden="true"
                        className="cs-heartbeat inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#FDECEF] text-[#E5486A]"
                        style={{ animationDuration: `${beatDurationSec}s` }}
                      >
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                        </svg>
                      </span>
                      <span className="text-5xl font-bold tracking-tight text-[#14203A] sm:text-6xl">
                        {formatBpm(easedCameraBpm, 1)}
                      </span>
                      <span className="text-2xl font-medium text-[#56627A] sm:text-3xl">
                        ± {formatBpm(easedUncertainty, 1)} BPM
                      </span>
                    </div>
                  ) : (
                    <div className="mt-2">
                      <div className="text-4xl font-bold tracking-tight text-[#9A5300] sm:text-5xl">
                        NO READING
                      </div>
                      <p className="mt-1 text-sm font-medium text-[#14203A]">
                        ▲{' '}
                        {sessionState === 'no-face' || sessionState === 'face-lost'
                          ? 'Face the camera.'
                          : snapshot.noReadingReason ?? 'Collecting signal…'}
                      </p>
                    </div>
                  )}
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                    hasValidPulse
                      ? 'bg-[#E6F5F0] text-[#0B7F62]'
                      : 'bg-[#FEF3E6] text-[#9A5300]'
                  }`}
                >
                  <span aria-hidden="true">{hasValidPulse ? '●' : '▲'}</span>
                  {hasValidPulse ? 'Estimate valid (POS)' : 'No guess shown'}
                </span>
              </div>

              {/* Finger sensor & Difference */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg bg-[#F7F8FC] p-3.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#56627A]">
                    <span>Finger sensor (simulated)</span>
                    <span>MAX30102 · ESP32</span>
                  </div>
                  <div className="mt-1 text-2xl font-bold text-[#14203A] tabular-nums">
                    {runSimulator && easedFingerBpm !== null ? (
                      <>
                        {formatBpm(easedFingerBpm, 0)}{' '}
                        <span className="text-sm font-normal text-[#56627A]">BPM</span>
                      </>
                    ) : (
                      <span className="text-base font-medium text-[#56627A]">—</span>
                    )}
                  </div>
                </div>

                <div className="rounded-lg bg-[#F7F8FC] p-3.5">
                  <div className="text-xs text-[#56627A]">
                    Difference (allowed: ±{snapshot.allowedErrorBpm.toFixed(1)} BPM)
                  </div>
                  {hasValidPulse && snapshot.differenceBpm !== null && snapshot.withinAllowedError !== null ? (
                    <div className="mt-1 flex flex-wrap items-baseline gap-2">
                      <span className="text-2xl font-bold text-[#14203A] tabular-nums">
                        {snapshot.differenceBpm.toFixed(1)} BPM
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          snapshot.withinAllowedError ? 'text-[#0B7F62]' : 'text-[#9A5300]'
                        }`}
                      >
                        {snapshot.withinAllowedError ? '✓ within allowed error' : '✗ outside allowed error'}
                      </span>
                    </div>
                  ) : (
                    <div className="mt-1 text-sm font-medium text-[#56627A]">
                      — (waiting for estimate)
                    </div>
                  )}
                  <div className="mt-0.5 text-[11px] text-[#56627A]">
                    ANSI/AAMI EC13: 5 BPM or 10% of finger reading
                  </div>
                </div>
              </div>

              {/* Signal quality meter */}
              <SignalQualityMeter
                snrDb={runSimulator ? snapshot.snrDb : null}
                gateDb={snapshot.snrGateDb}
                gatePassed={runSimulator && snapshot.diagnostics.gatePassed}
              />

              {/* POS & ME-rPPG agreement */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F7F8FC] px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
                  <span>
                    <span className="text-[#56627A]">POS estimate: </span>
                    <span className="font-semibold text-[#14203A]">
                      {hasValidPulse ? `${formatBpm(snapshot.cameraBpm, 1)} BPM` : 'NO READING'}
                    </span>
                  </span>
                  <span>
                    <span className="text-[#56627A]">ME-rPPG (simulated): </span>
                    <span className="font-semibold text-[#14203A]">
                      {hasValidPulse && snapshot.meRppgBpm !== null
                        ? `${formatBpm(snapshot.meRppgBpm, 1)} BPM`
                        : 'NO READING'}
                    </span>
                  </span>
                </div>

                <div className="font-semibold">
                  {hasValidPulse && snapshot.meRppgAgrees !== null ? (
                    <span className={snapshot.meRppgAgrees ? 'text-[#0B7F62]' : 'text-[#9A5300]'}>
                      {snapshot.meRppgAgrees
                        ? `✓ Methods agree (≤ ${snapshot.agreementThresholdBpm} BPM)`
                        : `✗ Methods disagree (> ${snapshot.agreementThresholdBpm} BPM)`}
                    </span>
                  ) : (
                    <span className="text-[#56627A]">Limit: ±{snapshot.agreementThresholdBpm} BPM</span>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Charts below */}
      {showResultsArea && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <WaveformCanvas snapshot={snapshot} emptyMessage={emptyChartMessage} />
          <SpectrumCanvas snapshot={snapshot} emptyMessage={emptyChartMessage} />
        </div>
      )}

      {/* Two full cards: Breathing & Blinks (both tagged "Preview, simulated") */}
      {showResultsArea && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <BreathingCard
            planned={snapshot.planned}
            active={runSimulator}
            emptyText={emptyChartMessage}
          />
          <BlinksCard
            planned={snapshot.planned}
            active={runSimulator}
            emptyText={emptyChartMessage}
          />
        </div>
      )}
    </main>
  );
}
