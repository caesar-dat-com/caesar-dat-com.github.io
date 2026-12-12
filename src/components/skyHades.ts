import danceUrl from '../assets/hades/hades-07-sky.webp'
import dance from '../assets/hades/hades-07-sky'
import fingersUrl from '../assets/hades/hades-16-sky.webp'
import fingers from '../assets/hades/hades-16-sky'
import { drawingBlendAt, type HadesAnimation } from './hadesWave'

type Gif = { animation: HadesAnimation; frames: Float32Array[] }
export function createSkyHades(onReady: () => void) {
  const gifs: Gif[] = [], images: HTMLImageElement[] = []
  let disposed = false
  for (const [url, animation] of [[danceUrl, dance], [fingersUrl, fingers]] as const) {
    const image = new Image(); images.push(image)
    image.onload = () => {
      if (disposed) return
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64
      const ctx = canvas.getContext('2d', { willReadFrequently: true }); if (!ctx) return
      const frames: Float32Array[] = []
      for (let index = 0; index < animation.drawings; index++) {
        ctx.clearRect(0, 0, 64, 64)
        ctx.drawImage(image, index % animation.columns * animation.width, Math.floor(index / animation.columns) * animation.height,
          animation.width, animation.height, 0, 0, 64, 64)
        const pixels = ctx.getImageData(0, 0, 64, 64).data, frame = new Float32Array(64 * 64)
        for (let i = 0; i < frame.length; i++) frame[i] = (pixels[i * 4] * .23 + pixels[i * 4 + 1] * .59 + pixels[i * 4 + 2] * .18) / 255 * pixels[i * 4 + 3] / 255
        frames.push(frame)
      }
      gifs.push({ animation, frames }); onReady()
    }
    image.src = url
  }
  return {
    get ready() { return gifs.length > 0 },
    sample(x: number, y: number, time: number, variant: number) {
      if (!gifs.length) return 0
      const gif = gifs[Math.abs(variant) % gifs.length], turn = Math.sin(time * .18) * .045
      const u = (x * Math.cos(turn) - y * Math.sin(turn)) / 1.7 + .5
      const v = (x * Math.sin(turn) + y * Math.cos(turn)) / 1.7 + .5
      if (u < 0 || v < 0 || u >= 1 || v >= 1) return 0
      const blend = drawingBlendAt(gif.animation, time * 1000 * .48)
      const i = Math.min(63, Math.floor(v * 64)) * 64 + Math.min(63, Math.floor(u * 64))
      return gif.frames[blend.previous][i] * (1 - blend.mix) + gif.frames[blend.current][i] * blend.mix
    },
    destroy() { disposed = true; images.forEach(image => { image.onload = null; image.onerror = null }); gifs.length = 0 },
  }
}
