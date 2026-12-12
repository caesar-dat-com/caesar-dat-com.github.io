export function loadingHaptic(progress: number) {
  const p = Math.max(0, Math.min(1, progress))
  return { duration: Math.round(4 + 28 * p * p), interval: Math.round(780 - 610 * Math.pow(p, 1.4)) }
}
