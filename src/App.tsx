import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FooterBar } from './components/FooterBar';
import { HowItWorksScreen } from './components/HowItWorksScreen';
import { LiveScreen } from './components/LiveScreen';
import { PresenterPanel } from './components/PresenterPanel';
import { StartScreen } from './components/StartScreen';
import { TopBar, type AppScreen } from './components/TopBar';
import { useCameraFace } from './hooks/useCameraFace';
import { useSignalSource } from './hooks/useSignalSource';
import { evaluateCameraState } from './live/cameraState';
import { DEFAULT_SEED, SimulatedSignalSource } from './simulator/simulatedSource';
import type { SignalSource, SignalSourceConfig } from './types/signal';

export function App() {
  const source: SignalSource = useMemo(() => new SimulatedSignalSource(), []);
  const [screen, setScreen] = useState<AppScreen>('start');
  const [presenterOpen, setPresenterOpen] = useState(false);
  const [config, setConfig] = useState<SignalSourceConfig>(() => source.getConfig());
  const [hadFaceSession, setHadFaceSession] = useState(false);
  const prevShouldClearRef = useRef<boolean>(false);
  const prevFaceDetectedRef = useRef<boolean>(false);

  const camera = useCameraFace(screen === 'live');

  // Evaluate pure camera/face state machine
  const rawSnapshot = source.getSnapshot();
  const evaluated = evaluateCameraState({
    cameraActive: camera.cameraActive,
    requesting: camera.requesting,
    error: camera.error,
    wasStoppedByUser: camera.wasStoppedByUser,
    faceDetected: camera.faceMetrics.detected,
    faceMissingMs: camera.faceMissingMs,
    signalReady: rawSnapshot.hasReading,
    hadFaceSession,
  });

  // Subscribe to SignalSource strictly ONLY when camera is on AND a face is visible
  const snapshot = useSignalSource(source, screen === 'live' && evaluated.runSimulator);

  // Re-evaluate step/state with live reactive snapshot
  const liveState = evaluateCameraState({
    cameraActive: camera.cameraActive,
    requesting: camera.requesting,
    error: camera.error,
    wasStoppedByUser: camera.wasStoppedByUser,
    faceDetected: camera.faceMetrics.detected,
    faceMissingMs: camera.faceMissingMs,
    signalReady: snapshot.hasReading,
    hadFaceSession,
  });

  // Track active face session & clear buffers immediately when lost > 0.5 s or stopped
  useEffect(() => {
    if (liveState.shouldClearResults) {
      if (!prevShouldClearRef.current) {
        source.reset(config.seed);
      }
      if (hadFaceSession) {
        setHadFaceSession(false);
      }
    } else if (camera.faceMetrics.detected && !hadFaceSession) {
      // Face returned after being absent: guarantee collection starts fresh from zero
      source.reset(config.seed);
      setHadFaceSession(true);
    }

    // If face returns right after being briefly missing and session was cleared, reset
    if (camera.faceMetrics.detected && !prevFaceDetectedRef.current && prevShouldClearRef.current) {
      source.reset(config.seed);
    }

    prevShouldClearRef.current = liveState.shouldClearResults;
    prevFaceDetectedRef.current = camera.faceMetrics.detected;
  }, [
    liveState.shouldClearResults,
    camera.faceMetrics.detected,
    hadFaceSession,
    source,
    config.seed,
  ]);

  const handleChangeConfig = useCallback(
    (partial: Partial<SignalSourceConfig>) => {
      source.configure(partial);
      setConfig(source.getConfig());
    },
    [source]
  );

  const handleResetDemo = useCallback(() => {
    source.reset(DEFAULT_SEED);
    setConfig(source.getConfig());
  }, [source]);

  // Keyboard shortcuts: D toggles presenter panel, Escape closes it
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (e.key === 'Escape' && presenterOpen) {
        setPresenterOpen(false);
        return;
      }
      if (!isTyping && (e.key === 'd' || e.key === 'D') && screen !== 'start') {
        e.preventDefault();
        setPresenterOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [presenterOpen, screen]);

  // Start Analysis opens Live screen and asks for camera permission immediately
  const handleStartAnalysis = useCallback(() => {
    source.reset(DEFAULT_SEED);
    setConfig(source.getConfig());
    setHadFaceSession(false);
    setScreen('live');
    setPresenterOpen(false);
    void camera.startCamera();
  }, [source, camera]);

  const handleNavigate = useCallback(
    (next: AppScreen) => {
      if (next !== 'live' && camera.cameraActive) {
        camera.stopCamera();
        source.reset(config.seed);
        setHadFaceSession(false);
      }
      if (next === 'start') {
        setPresenterOpen(false);
      }
      setScreen(next);
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [camera, source, config.seed]
  );

  return (
    <div className="flex min-h-screen w-full flex-col bg-[#F7F8FC] text-[#14203A]">
      <TopBar
        screen={screen}
        onNavigate={handleNavigate}
        onStartAnalysis={handleStartAnalysis}
        onTogglePresenter={() => setPresenterOpen((prev) => !prev)}
        presenterOpen={presenterOpen}
      />

      {screen === 'start' && (
        <StartScreen
          onStart={handleStartAnalysis}
          onHowItWorks={() => handleNavigate('how')}
        />
      )}

      {screen === 'live' && (
        <LiveScreen
          snapshot={snapshot}
          sessionState={liveState.state}
          activeStep={liveState.activeStep}
          runSimulator={liveState.runSimulator}
          faceMetrics={camera.faceMetrics}
          cameraActive={camera.cameraActive}
          requesting={camera.requesting}
          modelLoading={camera.modelLoading}
          modelError={camera.modelError}
          errorMessage={camera.error?.message ?? null}
          videoRef={camera.videoRef}
          onStartCamera={() => void camera.startCamera()}
          onStopCamera={() => {
            camera.stopCamera();
            source.reset(config.seed);
            setHadFaceSession(false);
          }}
        />
      )}

      {screen === 'how' && (
        <HowItWorksScreen
          snapshot={snapshot}
          isLiveRunning={liveState.runSimulator && camera.cameraActive}
          onStartAnalysis={handleStartAnalysis}
        />
      )}

      <PresenterPanel
        open={presenterOpen && screen !== 'start'}
        onClose={() => setPresenterOpen(false)}
        config={config}
        onChangeConfig={handleChangeConfig}
        onResetDemo={handleResetDemo}
      />

      {screen !== 'start' && (
        <FooterBar snapshot={snapshot} cameraActive={camera.cameraActive} />
      )}
    </div>
  );
}

export default App;
