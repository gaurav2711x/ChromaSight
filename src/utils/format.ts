export function formatBpm(value: number | null, decimals = 1): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return decimals === 0 ? `${Math.round(value)}` : value.toFixed(decimals);
}

export function formatDb(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(1)} dB`;
}

export function formatFps(fps: number): string {
  if (!Number.isFinite(fps) || fps <= 0) return '0 fps';
  return `${Math.round(fps)} fps`;
}

export function formatElapsed(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return mins > 0 ? `${mins}:${String(rem).padStart(2, '0')}` : `${rem} s`;
}
