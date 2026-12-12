import { loadingHaptic } from './hapticScore'
import { createCodeBurst, type CodeTarget } from './codeBurst'

export type HadesAnimation = {
  width: number; height: number; columns: number; drawings: number; duration: number
  timeline: { drawing: number; start: number; duration: number }[]
}

export const WELCOME_DURATION = 7200
export const tileDelay = (column: number, row: number) => column * 97 + row * 61
export function drawingAt(animation: HadesAnimation, time: number): number {
  const phase = ((time % animation.duration) + animation.duration) % animation.duration
  return animation.timeline.find(frame => phase < frame.start + frame.duration)?.drawing ?? 0
}

export function drawingBlendAt(animation: HadesAnimation, time: number) {
  const phase = ((time % animation.duration) + animation.duration) % animation.duration
  const index = Math.max(0, animation.timeline.findIndex(frame => phase < frame.start + frame.duration))
  const current = animation.timeline[index].drawing
  let first = index, last = index
  while (first > 0 && animation.timeline[first - 1].drawing === current) first--
  while (last + 1 < animation.timeline.length && animation.timeline[last + 1].drawing === current) last++
  const start = animation.timeline[first].start
  const end = animation.timeline[last].start + animation.timeline[last].duration
  const value = Math.min(1, (phase - start) / Math.min(160, (end - start) * .72))
  return { current, previous: animation.timeline[(first - 1 + animation.timeline.length) % animation.timeline.length].drawing,
    mix: value * value * (3 - 2 * value) }
}

const clamp = (value: number) => Math.min(1, Math.max(0, value))
const glyphs = '01{}[]<>/\\:=+*#@HADES'
const hash = (value: number) => { const n = Math.sin(value * 127.1) * 43758.5453; return n - Math.floor(n) }

type Options = {
  atlas: HTMLImageElement
  animation: HadesAnimation
  reduced: boolean
  onProgress: (progress: number) => void
  onPulse: (progress: number) => void
  onFinish: () => void
}

/** One shared clock, cached glyph frames, and independently offset tile timelines. */
export function createHadesWave(canvas: HTMLCanvasElement, options: Options) {
  const ctx = canvas.getContext('2d', { alpha: true })
  if (!ctx) throw new Error('Canvas 2D unavailable')
  const { animation: data, atlas } = options
  const asciiFrames: HTMLCanvasElement[] = []
  const width = data.width, height = data.height
  const sample = document.createElement('canvas')
  sample.width = 64; sample.height = 30
  const sampleCtx = sample.getContext('2d', { willReadFrequently: true })!
  for (let frame = 0; frame < data.drawings; frame++) {
    sampleCtx.clearRect(0, 0, 64, 30)
    sampleCtx.drawImage(atlas, frame % data.columns * width, Math.floor(frame / data.columns) * height,
      width, height, 0, 0, 64, 30)
    const pixels = sampleCtx.getImageData(0, 0, 64, 30).data
    const cached = document.createElement('canvas'); cached.width = width; cached.height = height
    const painter = cached.getContext('2d')!
    // Keep an opaque silhouette under the glyphs, so the front row hides the
    // row behind it without ever showing the original raster artwork.
    painter.drawImage(atlas, frame % data.columns * width, Math.floor(frame / data.columns) * height,
      width, height, 0, 0, width, height)
    painter.globalCompositeOperation = 'source-in'
    painter.fillStyle = '#05070d'; painter.fillRect(0, 0, width, height)
    painter.globalCompositeOperation = 'source-over'
    painter.font = '6px ui-monospace, monospace'; painter.textBaseline = 'top'
    for (let y = 0; y < 30; y++) for (let x = 0; x < 64; x++) {
      const p = (y * 64 + x) * 4
      if (pixels[p + 3] < 85) continue
      const luminance = (pixels[p] * .21 + pixels[p + 1] * .72 + pixels[p + 2] * .07) / 255
      painter.fillStyle = pixels[p + 1] > pixels[p] * 1.15 ? '#d2adff' : luminance > .65 ? '#e4cafa' : '#ee68c4'
      painter.globalAlpha = .5 + luminance * .5
      painter.fillText(' .:+*#%@'[Math.min(7, Math.floor(luminance * 8))], x * 5, y * 6)
    }
    asciiFrames.push(cached)
  }

  let viewWidth = 1, viewHeight = 1, raf = 0, alive = true, paused = false
  let elapsed = 0, previous = 0, lastDraw = -Infinity, finished = false, lastProgress = -1, nextPulse = 650
  let transition: { burst: ReturnType<typeof createCodeBurst>; elapsed: number; done: () => void; finished: boolean } | null = null
  const resize = () => {
    viewWidth = Math.max(1, window.innerWidth); viewHeight = Math.max(1, window.innerHeight)
    const dpr = Math.min(1.5, window.devicePixelRatio || 1)
    canvas.width = Math.round(viewWidth * dpr); canvas.height = Math.round(viewHeight * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    lastDraw = -Infinity
    if (options.reduced || paused) render()
  }

  const render = () => {
    if (transition) {
      const progress = transition.burst.render(ctx, transition.elapsed, viewWidth, viewHeight)
      if (progress === 1 && !transition.finished) { transition.finished = true; transition.done() }
      return
    }
    ctx.fillStyle = '#05070d'; ctx.fillRect(0, 0, viewWidth, viewHeight)
    const progress = options.reduced ? 1 : clamp(elapsed / WELCOME_DURATION)
    const tileWidth = viewWidth < 600 ? 268 : 348
    const tileHeight = tileWidth * height / width
    // A tightly packed, staggered crowd. Paint back rows first so every row
    // below occludes the bodies above it, including during the animation wave.
    const stepX = tileWidth * .45, stepY = tileHeight * .56
    const columns = Math.ceil(viewWidth / stepX) + 2, rows = Math.ceil(viewHeight / stepY) + 1
    const arrivalScale = Math.min(1, 1800 / Math.max(1, tileDelay(columns - 1, rows - 1)))
    const revealTime = options.reduced ? 5000 : elapsed

    // Falling ASCII first; each column lands at a different time, forming a diagonal wave.
    if (!options.reduced) {
      ctx.font = '11px ui-monospace, monospace'; ctx.textBaseline = 'top'
      const tick = Math.floor(elapsed / 90)
      for (let col = 0; col < Math.ceil(viewWidth / 18); col++) {
        const speed = 68 + hash(col + 6) * 100
        const head = ((elapsed * speed / 1000 + hash(col + 4) * viewHeight) % (viewHeight + 190)) - 80
        const rainFade = .21 * (1 - clamp((elapsed - 3500) / 3200)) + .035
        for (let trail = 0; trail < 13; trail++) {
          const y = head - trail * 15
          if (y < 0 || y > viewHeight) continue
          ctx.globalAlpha = rainFade * (1 - trail / 13)
          ctx.fillStyle = trail === 0 ? '#f2dfff' : col % 4 === 0 ? '#ea72c6' : '#b68bdf'
          ctx.fillText(glyphs[Math.floor(hash(col * 29 + trail + tick) * glyphs.length)], col * 18, y)
        }
      }
    }

    for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
      const delay = tileDelay(col, row)
      const arrival = delay * arrivalScale
      const formation = clamp((revealTime - 450 - arrival) / 1500)
      if (!formation) continue
      const blend = options.reduced ? { current: 0, previous: 0, mix: 1 } : drawingBlendAt(data, (elapsed - delay) * .7)
      const wave = options.reduced ? 0 : Math.sin(elapsed / 780 - col * .66 - row * .43) * 8
      const x = (col - 1) * stepX + (row % 2) * stepX * .5
      const y = row * stepY - tileHeight * .22 + wave
      const landed = Math.ceil(height * formation)
      ctx.save()
      ctx.beginPath(); ctx.rect(x, y, tileWidth, tileHeight * formation); ctx.clip()
      ctx.globalAlpha = 1 - blend.mix
      ctx.drawImage(asciiFrames[blend.previous], 0, 0, width, height, x, y, tileWidth, tileHeight)
      ctx.globalAlpha = blend.mix
      ctx.drawImage(asciiFrames[blend.current], 0, 0, width, height, x, y, tileWidth, tileHeight)
      ctx.restore()
      if (formation < 1) {
        // The final falling characters mark the active reconstruction line.
        ctx.globalAlpha = .65 * Math.sin(formation * Math.PI)
        ctx.fillStyle = col % 2 ? '#f59adb' : '#dfc1ff'; ctx.font = '10px ui-monospace, monospace'
        ctx.fillText('0x' + Math.floor(hash(col * 12 + row + Math.floor(elapsed / 80)) * 65535).toString(16),
          x + tileWidth * .45, y + landed / height * tileHeight - 10)
      }
    }
    ctx.globalAlpha = 1
    const rounded = Math.floor(progress * 100)
    if (rounded !== lastProgress) { lastProgress = rounded; options.onProgress(progress) }
    // Gradually longer pulses and shorter gaps, without catch-up bursts after a slow frame.
    if (!options.reduced && elapsed < WELCOME_DURATION && elapsed >= nextPulse) {
      options.onPulse(progress); nextPulse = elapsed + loadingHaptic(progress).interval
    }
    if (progress === 1 && !finished) { finished = true; options.onFinish() }
  }

  const tick = (now: number) => {
    if (!alive) return
    if (previous && !paused && !document.hidden) {
      const delta = Math.min(80, now - previous)
      if (transition) transition.elapsed += delta
      else elapsed += delta
    }
    previous = now
    if (!paused && !document.hidden && now - lastDraw >= 1000 / 30) { render(); lastDraw = now }
    if (!options.reduced) raf = requestAnimationFrame(tick)
  }
  window.addEventListener('resize', resize)
  resize()
  if (!options.reduced) raf = requestAnimationFrame(tick)
  return {
    pause(value: boolean) { paused = value; previous = 0 },
    explode(targets: CodeTarget[], done: () => void) {
      if (transition || options.reduced) return false
      transition = { burst: createCodeBurst(canvas, viewWidth, viewHeight, targets), elapsed: 0, done, finished: false }
      paused = false; previous = 0; lastDraw = -Infinity
      return true
    },
    destroy() { alive = false; cancelAnimationFrame(raf); transition?.burst.destroy(); window.removeEventListener('resize', resize); asciiFrames.length = 0 },
  }
}
