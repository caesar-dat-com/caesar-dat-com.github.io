export type CodeTarget = { left: number; top: number; width: number; height: number; delay: number }
export const BUILD_DURATION = 4600
export const clamp01 = (n: number) => Math.max(0, Math.min(1, n))
const hash = (n: number) => { const value = Math.sin(n * 127.1) * 43758.5453; return value - Math.floor(value) }
const ease = (t: number) => 1 - (1 - clamp01(t)) ** 3

/** Source glyphs fly apart, then curve into the actual navigation/content bounds. */
export function createCodeBurst(canvas: HTMLCanvasElement, width: number, height: number, targets: CodeTarget[]) {
  const snapshot = document.createElement('canvas')
  snapshot.width = canvas.width; snapshot.height = canvas.height
  snapshot.getContext('2d')!.drawImage(canvas, 0, 0)
  const sample = document.createElement('canvas')
  sample.width = Math.ceil(width / 6); sample.height = Math.ceil(height / 7)
  const painter = sample.getContext('2d', { willReadFrequently: true })!
  painter.drawImage(canvas, 0, 0, sample.width, sample.height)
  const pixels = painter.getImageData(0, 0, sample.width, sample.height).data
  const points: { x: number; y: number; color: string }[] = []
  for (let y = 0; y < sample.height; y++) for (let x = 0; x < sample.width; x++) {
    const i = (y * sample.width + x) * 4
    if (pixels[i] + pixels[i + 1] + pixels[i + 2] < 70) continue
    points.push({ x: x / sample.width, y: y / sample.height,
      color: pixels[i + 1] > pixels[i] * 1.1 ? '#87eee0' : pixels[i] > 65 ? '#e0b5ed' : '#ec79c5' })
  }
  const fallback: CodeTarget = { left: width * .2, top: height * .25, width: width * .6, height: height * .5, delay: 800 }
  const areas = targets.length ? targets : [fallback]
  const count = Math.min(points.length, width < 600 ? 650 : 1200)
  const particles = Array.from({ length: count }, (_, i) => {
    const source = points[Math.floor(i * points.length / count)]
    const target = areas[i % areas.length]
    const edge = hash(i + 2)
    const tx = (target.left + target.width * (.04 + hash(i + 9) * .92)) / width
    const ty = (target.top + Math.min(target.height, Math.max(14, Math.floor(hash(i + 19) * target.height / 14) * 14))) / height
    return { ...source, tx, ty,
      bx: source.x + (hash(i + 12) - .5) * .4,
      by: source.y - .08 - hash(i + 1) * .22,
      cx: (source.x + tx) * .5 + (edge - .5) * .5,
      cy: Math.min(source.y, ty) - .15 - hash(i + 5) * .2,
      delay: hash(i + 8) * 300,
      travelDelay: target.delay * .18,
      glyph: '01{}[]<>/\\:=+*#@'[Math.floor(hash(i + 3) * 16)] }
  })
  return {
    render(ctx: CanvasRenderingContext2D, time: number, w: number, h: number) {
      ctx.clearRect(0, 0, w, h)
      ctx.globalAlpha = 1 - clamp01((time - 600) / 2000)
      ctx.fillStyle = '#05070d'; ctx.fillRect(0, 0, w, h)
      ctx.globalAlpha = 1 - clamp01(time / 1400)
      ctx.drawImage(snapshot, 0, 0, w, h)
      ctx.font = `${w < 600 ? 9 : 11}px ui-monospace, monospace`; ctx.textBaseline = 'middle'
      for (const p of particles) {
        const burst = ease((time - p.delay) / 1100)
        const travel = ease((time - 1100 - p.travelDelay) / 2300)
        const bx = p.x + (p.bx - p.x) * burst, by = p.y + (p.by - p.y) * burst
        const x = (1 - travel) ** 2 * bx + 2 * (1 - travel) * travel * p.cx + travel ** 2 * p.tx
        const y = (1 - travel) ** 2 * by + 2 * (1 - travel) * travel * p.cy + travel ** 2 * p.ty
        ctx.globalAlpha = clamp01((time - p.delay) / 400) * (1 - clamp01((time - 3400 - p.travelDelay) / 900))
        ctx.fillStyle = p.color; ctx.fillText(p.glyph, x * w, y * h)
      }
      const outline = Math.sin(clamp01((time - 1250) / 2900) * Math.PI) * .32
      ctx.globalAlpha = outline; ctx.fillStyle = '#8ce8da'
      for (const target of areas) {
        const x = target.left / width * w, y = target.top / height * h
        ctx.fillText('+---', x, y)
        ctx.fillText('</>', Math.min(w - 24, x + target.width / width * w - 28), Math.min(h - 12, y + target.height / height * h))
      }
      ctx.globalAlpha = 1
      return clamp01(time / BUILD_DURATION)
    },
    destroy() { snapshot.width = 0; sample.width = 0; particles.length = 0; points.length = 0 },
  }
}
