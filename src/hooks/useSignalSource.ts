import { useEffect, useState } from 'react';
import type { ReadingSnapshot, SignalSource } from '../types/signal';

/**
 * Subscribe a React component tree to any SignalSource implementation.
 * The UI only ever depends on the SignalSource interface, so swapping in a
 * Python FastAPI WebSocket backend requires zero UI component changes.
 */
export function useSignalSource(source: SignalSource, active: boolean): ReadingSnapshot {
  const [snapshot, setSnapshot] = useState<ReadingSnapshot>(() => source.getSnapshot());

  useEffect(() => {
    const unsubscribe = source.subscribe((next) => {
      setSnapshot(next);
    });
    if (active) {
      source.start();
    } else {
      source.stop();
    }
    return () => {
      unsubscribe();
      source.stop();
    };
  }, [source, active]);

  return snapshot;
}
