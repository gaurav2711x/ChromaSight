import { useEffect, useRef, useState } from 'react';

/**
 * Eases displayed numbers smoothly toward the target value (240 ms).
 * CRITICAL RULE: If target becomes null, returns null IMMEDIATELY with zero delay
 * so an old reading is NEVER kept visible on screen.
 */
export function useEasedNumber(target: number | null, durationMs = 240): number | null {
  const [displayed, setDisplayed] = useState<number | null>(target);
  const currentRef = useRef<number | null>(target);

  useEffect(() => {
    // Immediate clear when target is null (NO READING / camera off / no face)
    if (target === null || !Number.isFinite(target)) {
      currentRef.current = null;
      setDisplayed(null);
      return;
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || currentRef.current === null) {
      currentRef.current = target;
      setDisplayed(target);
      return;
    }

    const startVal = currentRef.current;
    if (Math.abs(target - startVal) < 0.01) {
      currentRef.current = target;
      setDisplayed(target);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      // Ease-out cubic
      const eased = 1 - Math.pow(1 - t, 3);
      const val = startVal + (target - startVal) * eased;
      currentRef.current = val;
      setDisplayed(val);
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        currentRef.current = target;
        setDisplayed(target);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [target, durationMs]);

  return target === null ? null : displayed;
}
