import type { SpectrumBin } from '../types/signal';

export const MIN_BAND_HZ = 0.7; // 42 BPM
export const MAX_BAND_HZ = 3.0; // 180 BPM
export const PEAK_HALF_BAND_HZ = 0.1; // ±0.1 Hz around peak for SNR signal power

/**
 * In-place iterative Cooley-Tukey radix-2 FFT.
 * Length must be a power of 2.
 */
function fftRadix2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  // Bit-reversal permutation
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = re[i];
      const ti = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = tr;
      im[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  // Butterfly stages
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const angleStep = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const angle = angleStep * k;
        const wr = Math.cos(angle);
        const wi = Math.sin(angle);

        const evenIdx = start + k;
        const oddIdx = evenIdx + half;

        const tr = wr * re[oddIdx] - wi * im[oddIdx];
        const ti = wr * im[oddIdx] + wi * re[oddIdx];

        re[oddIdx] = re[evenIdx] - tr;
        im[oddIdx] = im[evenIdx] - ti;
        re[evenIdx] += tr;
        im[evenIdx] += ti;
      }
    }
  }
}

export interface SpectrumAnalysis {
  bins: SpectrumBin[];
  peakFreqHz: number | null;
  peakBpm: number | null;
  peakPower: number;
  halfWidthHz: number | null;
  halfWidthBpm: number | null;
  snrDb: number | null;
  fftSize: number;
}

/**
 * Step 5 & 6: Apply a Hann window, zero-pad to a power-of-2 FFT size,
 * compute the one-sided power spectrum, find the tallest peak in 0.7-3.0 Hz,
 * compute SNR in dB = 10 * log10(power within ±0.1 Hz / remaining power in 0.7-3.0 Hz),
 * and estimate ± uncertainty from the half-width at half maximum (power).
 */
export function analyzeSpectrum(
  signal: number[],
  sampleRateHz: number,
  options?: {
    minHz?: number;
    maxHz?: number;
    peakHalfBandHz?: number;
    minFftSize?: number;
  }
): SpectrumAnalysis {
  const minHz = options?.minHz ?? MIN_BAND_HZ;
  const maxHz = options?.maxHz ?? MAX_BAND_HZ;
  const peakHalfBandHz = options?.peakHalfBandHz ?? PEAK_HALF_BAND_HZ;
  const minFftSize = options?.minFftSize ?? 4096;

  const n = signal.length;
  if (n < 8 || sampleRateHz <= 0) {
    return {
      bins: [],
      peakFreqHz: null,
      peakBpm: null,
      peakPower: 0,
      halfWidthHz: null,
      halfWidthBpm: null,
      snrDb: null,
      fftSize: 0,
    };
  }

  // Zero-pad to next power of 2 >= max(n, minFftSize)
  let fftSize = 1;
  const target = Math.max(n, minFftSize);
  while (fftSize < target) {
    fftSize <<= 1;
  }

  // Subtract signal mean
  let mean = 0;
  for (let i = 0; i < n; i++) {
    mean += signal[i];
  }
  mean /= n;

  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);

  // Hann window
  const denom = n > 1 ? n - 1 : 1;
  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / denom));
    re[i] = (signal[i] - mean) * w;
  }

  fftRadix2(re, im);

  const halfN = fftSize >> 1;
  const df = sampleRateHz / fftSize;

  // Build display bins covering 0.25 - 3.6 Hz (so search band 0.7-3.0 Hz sits cleanly in view)
  const displayMinHz = 0.25;
  const displayMaxHz = 3.6;

  let peakIdx = -1;
  let peakPower = 0;
  let maxBandPower = 0;

  const powers = new Float64Array(halfN + 1);
  for (let k = 0; k <= halfN; k++) {
    const p = re[k] * re[k] + im[k] * im[k];
    powers[k] = p;
    const f = k * df;
    if (f >= minHz && f <= maxHz) {
      if (p > peakPower) {
        peakPower = p;
        peakIdx = k;
      }
      if (p > maxBandPower) {
        maxBandPower = p;
      }
    }
  }

  // Find max power across display range for chart normalization
  let maxDisplayPower = 0;
  for (let k = 0; k <= halfN; k++) {
    const f = k * df;
    if (f >= displayMinHz && f <= displayMaxHz && powers[k] > maxDisplayPower) {
      maxDisplayPower = powers[k];
    }
  }
  const normBase = maxBandPower > 0 ? maxBandPower : maxDisplayPower > 0 ? maxDisplayPower : 1;

  // Downsample display bins gently if huge, keeping full resolution inside search band
  const bins: SpectrumBin[] = [];
  for (let k = 0; k <= halfN; k++) {
    const f = k * df;
    if (f < displayMinHz || f > displayMaxHz) continue;
    bins.push({
      freqHz: f,
      bpm: f * 60,
      power: powers[k],
      normalizedPower: Math.min(1.15, powers[k] / normBase),
      inSearchBand: f >= minHz && f <= maxHz,
    });
  }

  if (peakIdx < 0 || peakPower <= 1e-18) {
    return {
      bins,
      peakFreqHz: null,
      peakBpm: null,
      peakPower: 0,
      halfWidthHz: null,
      halfWidthBpm: null,
      snrDb: -40,
      fftSize,
    };
  }

  // Parabolic interpolation around peak bin for sub-bin frequency accuracy
  let peakFreqHz = peakIdx * df;
  if (peakIdx > 0 && peakIdx < halfN) {
    const pL = powers[peakIdx - 1];
    const pC = powers[peakIdx];
    const pR = powers[peakIdx + 1];
    const denomInterp = pL - 2 * pC + pR;
    if (Math.abs(denomInterp) > 1e-18) {
      const delta = Math.max(-0.5, Math.min(0.5, (0.5 * (pL - pR)) / denomInterp));
      peakFreqHz = (peakIdx + delta) * df;
    }
  }

  // SNR in dB = 10 * log10(power within ±0.1 Hz of peak ÷ remaining power in 0.7-3.0 Hz)
  let signalPower = 0;
  let noisePower = 0;
  for (let k = 0; k <= halfN; k++) {
    const f = k * df;
    if (f < minHz || f > maxHz) continue;
    if (Math.abs(f - peakFreqHz) <= peakHalfBandHz) {
      signalPower += powers[k];
    } else {
      noisePower += powers[k];
    }
  }

  const snrDb =
    noisePower > 1e-24
      ? Math.max(-30, Math.min(40, 10 * Math.log10(signalPower / noisePower)))
      : 40;

  // Peak half-width at half maximum (half-power = 0.5 * peakPower) with linear interpolation
  const halfLevel = 0.5 * peakPower;

  let leftFreq = peakIdx * df;
  for (let k = peakIdx; k > 0; k--) {
    if (powers[k - 1] <= halfLevel) {
      const span = powers[k] - powers[k - 1];
      const frac = span > 1e-18 ? (powers[k] - halfLevel) / span : 0;
      leftFreq = (k - frac) * df;
      break;
    }
    leftFreq = (k - 1) * df;
  }

  let rightFreq = peakIdx * df;
  for (let k = peakIdx; k < halfN; k++) {
    if (powers[k + 1] <= halfLevel) {
      const span = powers[k] - powers[k + 1];
      const frac = span > 1e-18 ? (powers[k] - halfLevel) / span : 0;
      rightFreq = (k + frac) * df;
      break;
    }
    rightFreq = (k + 1) * df;
  }

  const halfWidthHz = Math.max(0.02, (rightFreq - leftFreq) / 2);
  const halfWidthBpm = halfWidthHz * 60;

  return {
    bins,
    peakFreqHz,
    peakBpm: peakFreqHz * 60,
    peakPower,
    halfWidthHz,
    halfWidthBpm,
    snrDb,
    fftSize,
  };
}
