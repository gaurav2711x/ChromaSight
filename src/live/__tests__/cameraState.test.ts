import { describe, expect, it } from 'vitest';
import { evaluateCameraState, FACE_LOST_GRACE_MS } from '../cameraState';
import {
  describeDistance,
  describeLighting,
  describeMovement,
  describePosition,
  selectLargestFace,
} from '../faceGeometry';
import { SimulatedSignalSource } from '../../simulator/simulatedSource';

describe('Camera & face state machine', () => {
  it('shows no values and step 1 when camera is off', () => {
    const res = evaluateCameraState({
      cameraActive: false,
      requesting: false,
      error: null,
      wasStoppedByUser: false,
      faceDetected: false,
      faceMissingMs: 0,
      signalReady: false,
      hadFaceSession: false,
    });
    expect(res.state).toBe('camera-off');
    expect(res.runSimulator).toBe(false);
    expect(res.shouldClearResults).toBe(true);
    expect(res.activeStep).toBe(1);
  });

  it('handles permission denied and no camera cleanly', () => {
    const denied = evaluateCameraState({
      cameraActive: false,
      requesting: false,
      error: { kind: 'permission-denied', message: 'Permission denied' },
      wasStoppedByUser: false,
      faceDetected: false,
      faceMissingMs: 0,
      signalReady: false,
      hadFaceSession: false,
    });
    expect(denied.state).toBe('permission-denied');
    expect(denied.runSimulator).toBe(false);
    expect(denied.shouldClearResults).toBe(true);

    const missing = evaluateCameraState({
      cameraActive: false,
      requesting: false,
      error: { kind: 'no-camera', message: 'No webcam found' },
      wasStoppedByUser: false,
      faceDetected: false,
      faceMissingMs: 0,
      signalReady: false,
      hadFaceSession: false,
    });
    expect(missing.state).toBe('no-camera');
    expect(missing.runSimulator).toBe(false);
  });

  it('shows NO READING: "Face the camera." when camera is on with no face', () => {
    const res = evaluateCameraState({
      cameraActive: true,
      requesting: false,
      error: null,
      wasStoppedByUser: false,
      faceDetected: false,
      faceMissingMs: 1000,
      signalReady: false,
      hadFaceSession: false,
    });
    expect(res.state).toBe('no-face');
    expect(res.runSimulator).toBe(false);
    expect(res.shouldClearResults).toBe(true);
    expect(res.message).toBe('Face the camera.');
    expect(res.activeStep).toBe(2);
  });

  it('runs simulator only while a face is visible (collecting -> ready)', () => {
    const collecting = evaluateCameraState({
      cameraActive: true,
      requesting: false,
      error: null,
      wasStoppedByUser: false,
      faceDetected: true,
      faceMissingMs: 0,
      signalReady: false,
      hadFaceSession: true,
    });
    expect(collecting.state).toBe('collecting');
    expect(collecting.runSimulator).toBe(true);
    expect(collecting.shouldClearResults).toBe(false);
    expect(collecting.activeStep).toBe(2);

    const ready = evaluateCameraState({
      cameraActive: true,
      requesting: false,
      error: null,
      wasStoppedByUser: false,
      faceDetected: true,
      faceMissingMs: 0,
      signalReady: true,
      hadFaceSession: true,
    });
    expect(ready.state).toBe('ready');
    expect(ready.runSimulator).toBe(true);
    expect(ready.activeStep).toBe(3);
  });

  it('holds briefly for <=0.5 s occlusion and clears everything after >0.5 s', () => {
    const brief = evaluateCameraState({
      cameraActive: true,
      requesting: false,
      error: null,
      wasStoppedByUser: false,
      faceDetected: false,
      faceMissingMs: FACE_LOST_GRACE_MS - 100,
      signalReady: true,
      hadFaceSession: true,
    });
    expect(brief.runSimulator).toBe(false);
    expect(brief.shouldClearResults).toBe(false);

    const lost = evaluateCameraState({
      cameraActive: true,
      requesting: false,
      error: null,
      wasStoppedByUser: false,
      faceDetected: false,
      faceMissingMs: FACE_LOST_GRACE_MS + 10,
      signalReady: true,
      hadFaceSession: true,
    });
    expect(lost.state).toBe('face-lost');
    expect(lost.runSimulator).toBe(false);
    expect(lost.shouldClearResults).toBe(true);
    expect(lost.message).toBe('Face the camera.');
  });

  it('clears results and buffers when camera is stopped by user', () => {
    const stopped = evaluateCameraState({
      cameraActive: false,
      requesting: false,
      error: null,
      wasStoppedByUser: true,
      faceDetected: false,
      faceMissingMs: 0,
      signalReady: false,
      hadFaceSession: false,
    });
    expect(stopped.state).toBe('camera-stopped');
    expect(stopped.runSimulator).toBe(false);
    expect(stopped.shouldClearResults).toBe(true);
  });
});

describe('Face geometry helpers', () => {
  it('selects the largest face when multiple faces are present', () => {
    const small = [
      { x: 0.1, y: 0.1 },
      { x: 0.2, y: 0.2 },
    ];
    const large = [
      { x: 0.3, y: 0.2 },
      { x: 0.7, y: 0.7 },
    ];
    const picked = selectLargestFace([small, large]);
    expect(picked).not.toBeNull();
    expect(picked!.index).toBe(1);
    expect(picked!.faceCount).toBe(2);
    expect(picked!.usingLargest).toBe(true);
  });

  it('describes position, distance, lighting, and movement accurately', () => {
    expect(describePosition({ x: 0.35, y: 0.3, width: 0.3, height: 0.4 }).isCentred).toBe(true);
    expect(describeDistance({ x: 0.4, y: 0.4, width: 0.15, height: 0.18 })).toBe('Move closer');
    expect(describeDistance({ x: 0.1, y: 0.05, width: 0.7, height: 0.85 })).toBe('Move farther');
    expect(describeLighting(44)).toBe('Low light');
    expect(describeLighting(150)).toBe('Good light');
    expect(describeMovement(0.005)).toBe('Still');
    expect(describeMovement(0.06)).toBe('High movement');
  });
});

describe('Breathing & blinks preview cards', () => {
  it('shows breathing value in 12–18/min with ± range after 15 s of quiet face time', () => {
    const source = new SimulatedSignalSource({ scenario: 'good-light', truePulseBpm: 72 });
    for (let i = 0; i < 160; i++) source.advance(100); // 16 s
    const snap = source.getSnapshot();
    expect(snap.planned.breathingBpm).not.toBeNull();
    expect(snap.planned.breathingBpm!).toBeGreaterThanOrEqual(12);
    expect(snap.planned.breathingBpm!).toBeLessThanOrEqual(18);
    expect(snap.planned.breathingUncertaintyBpm).toBe(1);
    expect(snap.planned.breathingWave.length).toBeGreaterThan(20);
  });

  it('shows NO READING for breathing in Talking and Moving scenarios', () => {
    const talking = new SimulatedSignalSource({ scenario: 'talking', truePulseBpm: 72 });
    const moving = new SimulatedSignalSource({ scenario: 'moving', truePulseBpm: 72 });
    for (let i = 0; i < 180; i++) {
      talking.advance(100);
      moving.advance(100);
    }
    expect(talking.getSnapshot().planned.breathingBpm).toBeNull();
    expect(moving.getSnapshot().planned.breathingBpm).toBeNull();
  });

  it('tracks simulated blinks and EAR trace dips below 0.2', () => {
    const source = new SimulatedSignalSource({ scenario: 'good-light', truePulseBpm: 72 });
    for (let i = 0; i < 200; i++) source.advance(100); // 20 s
    const snap = source.getSnapshot();
    expect(snap.planned.blinksPerMin).not.toBeNull();
    expect(snap.planned.totalBlinks).toBeGreaterThan(0);
    expect(snap.planned.earTrace.some((v) => v < 0.2)).toBe(true);
  });
});
