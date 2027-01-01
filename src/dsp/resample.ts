export interface TimedRgbSample {
  timestampMs: number;
  rgb: [number, number, number];
}

export interface ResampledSeries {
  timesSec: number[];
  r: number[];
  g: number[];
  b: number[];
  sampleRateHz: number;
}

/**
 * Step 3: Resample irregularly timed RGB samples onto an even time grid
 * using linear interpolation over frame timestamps.
 */
export function resampleEvenGrid(
  samples: TimedRgbSample[],
  sampleRateHz: number,
  windowSeconds: number,
  endTimestampMs?: number
): ResampledSeries {
  if (samples.length < 2) {
    return { timesSec: [], r: [], g: [], b: [], sampleRateHz };
  }

  const lastTs = endTimestampMs ?? samples[samples.length - 1].timestampMs;
  const firstTs = samples[0].timestampMs;
  const startTs = Math.max(firstTs, lastTs - windowSeconds * 1000);
  const dtMs = 1000 / sampleRateHz;
  const spanMs = lastTs - startTs;

  if (spanMs < dtMs) {
    return { timesSec: [], r: [], g: [], b: [], sampleRateHz };
  }

  const count = Math.floor(spanMs / dtMs) + 1;
  const timesSec: number[] = new Array(count);
  const r: number[] = new Array(count);
  const g: number[] = new Array(count);
  const b: number[] = new Array(count);

  let j = 0;
  for (let i = 0; i < count; i++) {
    const tMs = startTs + i * dtMs;
    timesSec[i] = (tMs - startTs) / 1000;

    while (j < samples.length - 2 && samples[j + 1].timestampMs < tMs) {
      j++;
    }

    const s0 = samples[j];
    const s1 = samples[Math.min(j + 1, samples.length - 1)];

    if (tMs <= s0.timestampMs || s1.timestampMs === s0.timestampMs) {
      r[i] = s0.rgb[0];
      g[i] = s0.rgb[1];
      b[i] = s0.rgb[2];
    } else if (tMs >= s1.timestampMs) {
      r[i] = s1.rgb[0];
      g[i] = s1.rgb[1];
      b[i] = s1.rgb[2];
    } else {
      const alpha = (tMs - s0.timestampMs) / (s1.timestampMs - s0.timestampMs);
      r[i] = s0.rgb[0] + (s1.rgb[0] - s0.rgb[0]) * alpha;
      g[i] = s0.rgb[1] + (s1.rgb[1] - s0.rgb[1]) * alpha;
      b[i] = s0.rgb[2] + (s1.rgb[2] - s0.rgb[2]) * alpha;
    }
  }

  return { timesSec, r, g, b, sampleRateHz };
}
