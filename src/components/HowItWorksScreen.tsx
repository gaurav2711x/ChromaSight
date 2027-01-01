import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { ReadingSnapshot, ScenarioId } from '../types/signal';
import { Fallback2DStage } from './howItWorks/Fallback2DStage';
import { SharedHowItWorksPipeline, type SharedPipelineState } from './howItWorks/sharedPipeline';
import { HOW_IT_WORKS_STEPS } from './howItWorks/stepMeta';
import { StepSignalPanel } from './howItWorks/StepSignalPanel';

// Lazy-load Three.js stage ONLY when the "How it works" page is mounted
const Face3DStage = lazy(() => import('./howItWorks/Face3DStage'));

interface HowItWorksScreenProps {
  snapshot: ReadingSnapshot;
  isLiveRunning: boolean;
  onStartAnalysis: () => void;
}

export function HowItWorksScreen({
  snapshot,
  onStartAnalysis,
}: HowItWorksScreenProps) {
  const [step, setStep] = useState<number>(1);
  const [playing, setPlaying] = useState<boolean>(true);
  const [webglFailed, setWebglFailed] = useState<boolean>(false);
  const [qualityOverride, setQualityOverride] = useState<ScenarioId | null>(null);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  // Determine active scenario: Step 6 quick-compare overrides only while viewing Step 6,
  // otherwise always synced directly with Demo controls (D) via snapshot props.
  const effectiveScenario: ScenarioId =
    step === 6 && qualityOverride !== null ? qualityOverride : snapshot.scenario;

  const pipelineInstanceRef = useRef<SharedHowItWorksPipeline | null>(null);
  if (pipelineInstanceRef.current === null) {
    const p = new SharedHowItWorksPipeline({
      scenario: effectiveScenario,
      truePulseBpm: snapshot.truePulseBpm,
      agreementThresholdBpm: snapshot.agreementThresholdBpm,
      seed: snapshot.seed,
    });
    p.prewarm(11.0);
    pipelineInstanceRef.current = p;
  }

  const pipelineStateRef = useRef<SharedPipelineState>(pipelineInstanceRef.current.getState());
  const [uiState, setUiState] = useState<SharedPipelineState>(pipelineStateRef.current);

  // Track reduced-motion preference dynamically
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  // Sync Demo controls (D) changes immediately to the shared single signal stream
  useEffect(() => {
    const p = pipelineInstanceRef.current;
    if (!p) return;
    p.configure({
      scenario: effectiveScenario,
      truePulseBpm: snapshot.truePulseBpm,
      agreementThresholdBpm: snapshot.agreementThresholdBpm,
      seed: snapshot.seed,
    });
    const next = p.getState();
    pipelineStateRef.current = next;
    setUiState(next);
  }, [
    effectiveScenario,
    snapshot.truePulseBpm,
    snapshot.agreementThresholdBpm,
    snapshot.seed,
  ]);

  // Advance the shared pipeline smoothly while playing (keeps 3D stage at 60 fps and UI charts calm)
  useEffect(() => {
    const p = pipelineInstanceRef.current;
    if (!p) return;
    let tick = 0;
    const id = window.setInterval(() => {
      if (!playing) return;
      p.advance(50);
      const next = p.getState();
      pipelineStateRef.current = next;
      tick += 1;
      if (tick % 2 === 0) {
        setUiState(next);
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [playing]);

  // Reset Step 6 quick-compare override when Demo controls change scenario
  useEffect(() => {
    setQualityOverride(null);
  }, [snapshot.scenario]);

  // Clear local override if leaving Step 6
  const selectStep = useCallback((nextStep: number) => {
    setStep(Math.max(1, Math.min(7, nextStep)));
  }, []);

  const handleWebGLUnavailable = useCallback(() => {
    setWebglFailed(true);
  }, []);

  const activeMeta = HOW_IT_WORKS_STEPS[step - 1];

  // Keyboard support on step tab bar
  const onTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      selectStep(step < 7 ? step + 1 : 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      selectStep(step > 1 ? step - 1 : 7);
    }
  };

  return (
    <main className="cs-enter mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-4 px-4 py-4 sm:px-6 lg:px-8">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#14203A] sm:text-3xl">
            How it works
          </h1>
          <p className="text-xs text-[#56627A] sm:text-sm">
            Interactive 3D walk-through of Mode 1’s 7 pipeline steps driven by one shared simulated signal.
          </p>
        </div>

        <button
          type="button"
          onClick={onStartAnalysis}
          className="rounded-lg bg-[#3B3FD8] px-4 py-2 text-sm font-semibold text-[#FFFFFF] transition-colors duration-200 hover:bg-[#2F33B5]"
        >
          Start Analysis
        </button>
      </div>

      {/* 7 Clickable Step Tabs */}
      <div
        role="tablist"
        aria-label="Pipeline steps"
        onKeyDown={onTabKeyDown}
        className="flex gap-1.5 overflow-x-auto rounded-xl border border-[#E2E6F0] bg-[#FFFFFF] p-1.5"
      >
        {HOW_IT_WORKS_STEPS.map((s) => {
          const active = s.num === step;
          return (
            <button
              key={s.num}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectStep(s.num)}
              className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold transition-colors duration-200 sm:text-sm ${
                active
                  ? 'bg-[#3B3FD8] text-[#FFFFFF]'
                  : 'text-[#56627A] hover:bg-[#F7F8FC] hover:text-[#14203A]'
              }`}
            >
              <span className="tabular-nums">{s.num}.</span> {s.shortTitle}
            </button>
          );
        })}
      </div>

      {/* Main Stage Grid: Large 3D Face Stage + Side Signal Panel */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Interactive 3D Face Stage */}
        <section className="flex flex-col overflow-hidden rounded-xl border border-[#E2E6F0] bg-[#FFFFFF] lg:col-span-8">
          <div className="relative h-[380px] w-full bg-[#F2F4FA] sm:h-[460px] lg:h-[500px]">
            {webglFailed ? (
              <Fallback2DStage step={step} state={uiState} />
            ) : (
              <Suspense
                fallback={
                  <div className="flex h-full w-full items-center justify-center text-sm font-medium text-[#56627A]">
                    Loading 3D face stage…
                  </div>
                }
              >
                <Face3DStage
                  step={step}
                  pipelineRef={pipelineStateRef}
                  playing={playing}
                  reducedMotion={reducedMotion}
                  onWebGLUnavailable={handleWebGLUnavailable}
                />
              </Suspense>
            )}

            {/* Top-left subtle instrumentation tag */}
            <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-[#FFFFFF]/90 px-2.5 py-1 text-[11px] font-semibold text-[#14203A] shadow-sm backdrop-blur-sm">
                {activeMeta.dataTag}
              </span>
              {step === 4 && (
                <span className="rounded-md bg-[#FDECEF]/95 px-2.5 py-1 text-[11px] font-semibold text-[#E5486A] shadow-sm">
                  Exaggerated for visibility
                </span>
              )}
            </div>

            {/* Bottom-right rotate hint */}
            {!webglFailed && (
              <div className="pointer-events-none absolute right-3 bottom-3 rounded-md bg-[#FFFFFF]/85 px-2.5 py-1 text-[11px] font-medium text-[#56627A] backdrop-blur-sm">
                Drag to rotate · Scroll to zoom
              </div>
            )}
          </div>

          {/* Caption (max 2 short sentences) + Playback Controls */}
          <div className="flex flex-col gap-3 border-t border-[#E2E6F0] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="max-w-2xl">
              <h2 className="text-base font-bold text-[#14203A]">{activeMeta.title}</h2>
              <p className="mt-1 text-sm leading-relaxed text-[#56627A]">
                {activeMeta.caption}
              </p>
              <p className="mt-1 text-[11px] text-[#56627A] tabular-nums">
                Source: <code className="rounded bg-[#F7F8FC] px-1 text-[#14203A]">{activeMeta.sourceRef}</code>
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => selectStep(step > 1 ? step - 1 : 7)}
                className="rounded-lg border border-[#E2E6F0] bg-[#FFFFFF] px-3 py-2 text-xs font-semibold text-[#14203A] transition-colors hover:border-[#3B3FD8]"
                aria-label="Previous step"
              >
                Prev
              </button>
              <button
                type="button"
                onClick={() => setPlaying((prev) => !prev)}
                className="rounded-lg bg-[#EEF0FF] px-3.5 py-2 text-xs font-semibold text-[#3B3FD8] transition-colors hover:bg-[#3B3FD8] hover:text-[#FFFFFF]"
                aria-pressed={playing}
              >
                {playing ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                onClick={() => selectStep(step < 7 ? step + 1 : 1)}
                className="rounded-lg border border-[#E2E6F0] bg-[#FFFFFF] px-3 py-2 text-xs font-semibold text-[#14203A] transition-colors hover:border-[#3B3FD8]"
                aria-label="Next step"
              >
                Next
              </button>
            </div>
          </div>
        </section>

        {/* Right: Side Panel with live signal for current step */}
        <div className="lg:col-span-4">
          <StepSignalPanel
            step={step}
            state={uiState}
            qualityCompareScenario={effectiveScenario}
            onSelectQualityCompare={(sc) => setQualityOverride(sc)}
          />
        </div>
      </div>
    </main>
  );
}
