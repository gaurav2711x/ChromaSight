import { describe, expect, it } from 'vitest';
import { SimulatedSignalSource } from '../../simulator/simulatedSource';

function runForSeconds(source: SimulatedSignalSource, seconds: number): void {
  const steps = Math.round(seconds * 10);
  for (let i = 0; i < steps; i++) {
    source.advance(100);
  }
}

describe('Simulator & Scenarios', () => {
  it('shows NO READING with progress line during the first 9 seconds', () => {
    const source = new SimulatedSignalSource({ scenario: 'good-light', truePulseBpm: 72 });
    runForSeconds(source, 5);
    const snap = source.getSnapshot();
    expect(snap.hasReading).toBe(false);
    expect(snap.cameraBpm).toBeNull();
    expect(snap.noReadingReason).toContain('Collecting signal');
    expect(snap.noReadingReason).toContain('of 9 s');
  });

  it('reads within 5 BPM of the slider value across 50-150 BPM in good light', () => {
    const bpms = [50, 60, 72, 90, 110, 130, 150];
    for (const target of bpms) {
      const source = new SimulatedSignalSource({
        scenario: 'good-light',
        truePulseBpm: target,
        seed: 202705,
      });
      runForSeconds(source, 11.5);
      const snap = source.getSnapshot();
      expect(snap.hasReading, `expected reading at ${target} BPM (SNR=${snap.snrDb})`).toBe(true);
      expect(snap.cameraBpm).not.toBeNull();
      expect(
        Math.abs(snap.cameraBpm! - target),
        `at ${target} BPM got ${snap.cameraBpm}`
      ).toBeLessThanOrEqual(5);
      expect(snap.uncertaintyBpm).toBeGreaterThan(2);
      expect(snap.withinAllowedError).toBe(true);
    }
  });

  it('dim room gives NO READING with "Too dark. Turn on the ring light."', () => {
    const source = new SimulatedSignalSource({ scenario: 'dim-room', truePulseBpm: 72 });
    runForSeconds(source, 11);
    const snap = source.getSnapshot();
    expect(snap.hasReading).toBe(false);
    expect(snap.cameraBpm).toBeNull();
    expect(snap.noReadingReason).toBe('Too dark. Turn on the ring light.');
    expect(snap.diagnostics.meanBrightness).toBeGreaterThan(35);
    expect(snap.diagnostics.meanBrightness).toBeLessThan(55);
  });

  it('talking weakens SNR compared to good light', () => {
    const good = new SimulatedSignalSource({ scenario: 'good-light', truePulseBpm: 72, seed: 99 });
    const talking = new SimulatedSignalSource({ scenario: 'talking', truePulseBpm: 72, seed: 99 });
    runForSeconds(good, 11.5);
    runForSeconds(talking, 11.5);
    expect(talking.getSnapshot().snrDb!).toBeLessThan(good.getSnapshot().snrDb!);
  });

  it('moving or walking gives NO READING with "Hold still." and weak SNR', () => {
    const source = new SimulatedSignalSource({ scenario: 'moving', truePulseBpm: 72 });
    runForSeconds(source, 11.5);
    const snap = source.getSnapshot();
    expect(snap.hasReading).toBe(false);
    expect(snap.cameraBpm).toBeNull();
    expect(snap.noReadingReason).toBe('Hold still.');
    expect(snap.snrDb!).toBeLessThan(4);
  });

  it('low frame rate gives NO READING with "Camera is too slow."', () => {
    const source = new SimulatedSignalSource({ scenario: 'low-fps', truePulseBpm: 72 });
    runForSeconds(source, 11);
    const snap = source.getSnapshot();
    expect(snap.hasReading).toBe(false);
    expect(snap.cameraBpm).toBeNull();
    expect(snap.fps).toBeLessThan(10);
    expect(snap.noReadingReason).toBe('Camera is too slow.');
  });

  it('no face gives NO READING with "Face the camera."', () => {
    const source = new SimulatedSignalSource({ scenario: 'no-face', truePulseBpm: 72 });
    runForSeconds(source, 11);
    const snap = source.getSnapshot();
    expect(snap.hasReading).toBe(false);
    expect(snap.cameraBpm).toBeNull();
    expect(snap.noReadingReason).toBe('Face the camera.');
  });

  it('is reproducible with the same seed', () => {
    const a = new SimulatedSignalSource({ scenario: 'good-light', truePulseBpm: 78, seed: 12345 });
    const b = new SimulatedSignalSource({ scenario: 'good-light', truePulseBpm: 78, seed: 12345 });
    runForSeconds(a, 11);
    runForSeconds(b, 11);
    expect(a.getSnapshot().cameraBpm).toBe(b.getSnapshot().cameraBpm);
    expect(a.getSnapshot().snrDb).toBe(b.getSnapshot().snrDb);
    expect(a.getSnapshot().fingerBpm).toBe(b.getSnapshot().fingerBpm);
    expect(a.getSnapshot().meRppgBpm).toBe(b.getSnapshot().meRppgBpm);
  });

  it('breathing preview shows NO READING while talking', () => {
    const source = new SimulatedSignalSource({
      scenario: 'talking',
      truePulseBpm: 72,
      previewPlannedFeatures: true,
    });
    runForSeconds(source, 35);
    const snap = source.getSnapshot();
    expect(snap.planned.breathingBpm).toBeNull();
    expect(snap.planned.breathingStatus).toBe('NO READING while talking');
  });
});
