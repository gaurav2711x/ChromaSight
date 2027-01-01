/**
 * Step 4: Plane-Orthogonal-to-Skin (POS) algorithm (Wang et al., 2017)
 * matching the exact specification equations:
 *
 * For each 1.6 s sub-window:
 *   1. Divide each channel (R, G, B) by its window mean
 *   2. S1 = G - B
 *   3. S2 = G + B - 2R
 *   4. h = S1 + (std(S1) / std(S2)) * S2
 *   5. Subtract the mean of h and overlap-add
 */

function meanSlice(arr: number[], start: number, len: number): number {
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += arr[start + i];
  }
  return sum / len;
}

function stdArray(arr: number[], mean: number): number {
  let sumSq = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - mean;
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / arr.length);
}

export function computePos(
  r: number[],
  g: number[],
  b: number[],
  sampleRateHz: number,
  windowSec = 1.6
): number[] {
  const n = Math.min(r.length, g.length, b.length);
  if (n === 0) return [];

  const winLen = Math.max(4, Math.round(windowSec * sampleRateHz));
  if (n < winLen) {
    return new Array(n).fill(0);
  }

  const output = new Array<number>(n).fill(0);
  const weights = new Array<number>(n).fill(0);
  const s1 = new Array<number>(winLen);
  const s2 = new Array<number>(winLen);
  const h = new Array<number>(winLen);

  for (let start = 0; start <= n - winLen; start++) {
    const meanR = meanSlice(r, start, winLen);
    const meanG = meanSlice(g, start, winLen);
    const meanB = meanSlice(b, start, winLen);

    const invR = Math.abs(meanR) > 1e-9 ? 1 / meanR : 0;
    const invG = Math.abs(meanG) > 1e-9 ? 1 / meanG : 0;
    const invB = Math.abs(meanB) > 1e-9 ? 1 / meanB : 0;

    let s1Sum = 0;
    let s2Sum = 0;

    for (let i = 0; i < winLen; i++) {
      const rn = r[start + i] * invR;
      const gn = g[start + i] * invG;
      const bn = b[start + i] * invB;

      const v1 = gn - bn;
      const v2 = gn + bn - 2 * rn;
      s1[i] = v1;
      s2[i] = v2;
      s1Sum += v1;
      s2Sum += v2;
    }

    const s1Mean = s1Sum / winLen;
    const s2Mean = s2Sum / winLen;
    const stdS1 = stdArray(s1, s1Mean);
    const stdS2 = stdArray(s2, s2Mean);
    const alpha = stdS2 > 1e-12 ? stdS1 / stdS2 : 0;

    let hSum = 0;
    for (let i = 0; i < winLen; i++) {
      const val = s1[i] + alpha * s2[i];
      h[i] = val;
      hSum += val;
    }

    const hMean = hSum / winLen;
    for (let i = 0; i < winLen; i++) {
      output[start + i] += h[i] - hMean;
      weights[start + i] += 1;
    }
  }

  // Normalize overlap-add weights so window boundaries do not artificially taper
  for (let i = 0; i < n; i++) {
    if (weights[i] > 0) {
      output[i] /= weights[i];
    }
  }

  return output;
}
