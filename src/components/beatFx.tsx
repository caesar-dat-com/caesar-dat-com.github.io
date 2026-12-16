/**
 * Golpes visuales de la canción: letras que se rompen, estallidos de fondo y la onda de la luna.
 *
 * La onda lunar sale en TODOS los golpes (ver moonWave.ts); la fractura del título y las esquirlas
 * solo en los fuertes (≥ STRONG_BEAT, calibrado sobre la canción). Todo se anima con `transform`,
 * `translate`, `opacity`, `clip-path`, `text-shadow` y un único canvas fijo; el rojo
 * (`--beat-red` / `--beat-spark`) solo existe durante el golpe.
 */
import { MAX_WAVES, type Wave, drawWave, newWave } from './moonWave'

/** Parte un texto en glifos con el mismo patrón que StaggerText: un span por carácter. */
export function Glyphs({ text }: { text: string }) {
  return <>{[...text].map((char, i) => <span key={i} aria-hidden="true" className="glyph">{char === ' ' ? ' ' : char}</span>)}</>
}

/** Umbral de "golpe fuerte": medido sobre la canción del sitio, 12 de 36 golpes (33 %) en 22 s. */
export const STRONG_BEAT = .33
const rand = (min: number, max: number) => min + Math.random() * (max - min)
const sign = () => (Math.random() < .5 ? -1 : 1)

export function onScreen(element: Element) {
  const rect = element.getBoundingClientRect()
  return rect.width > 0 && rect.bottom > 0 && rect.top < innerHeight
}

/** Fractura un título: cada glifo se desplaza, rota y pierde una cuña diagonal, en onda (12 ms por glifo). */
export function fractureTitle(title: HTMLElement, strength: number) {
  const glyphs = [...title.querySelectorAll<HTMLElement>('.glyph')]
  if (!glyphs.length) return
  const css = getComputedStyle(document.body)
  const red = css.getPropertyValue('--beat-red').trim() || 'currentColor'
  const cold = css.getPropertyValue('--beat-cold').trim() || 'currentColor'
  const reach = 2 + strength * 4 // 2-6 px
  const whole = 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 100%)'
  title.getAnimations({ subtree: true }).forEach(animation => { if (animation.id === 'fracture') animation.cancel() })
  title.classList.add('is-fracturing')
  let pending = glyphs.length
  glyphs.forEach((glyph, i) => {
    const dx = sign() * rand(2, reach), dy = sign() * rand(1, reach * .7), rot = sign() * rand(.6, 3.6)
    const cut = rand(25, 75)
    // Cuña diagonal: unos glifos pierden la esquina superior, otros la inferior.
    const cracked = i % 2
      ? `polygon(0% ${cut * .5}%, 100% 0%, 100% 100%, 0% 100%, 0% ${cut}%)`
      : `polygon(0% 0%, 100% 0%, 100% ${cut}%, ${cut}% 100%, 0% 100%)`
    const animation = glyph.animate([
      { transform: 'none', clipPath: whole, textShadow: 'none', offset: 0 },
      { transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg)`, clipPath: cracked, textShadow: `-1.5px 0 ${red}, 1.5px 0 ${cold}`, offset: .18 },
      { transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg)`, clipPath: cracked, textShadow: 'none', offset: .42 },
      { transform: 'none', clipPath: whole, textShadow: 'none', offset: 1 },
    ], { duration: 260, delay: i * 12, easing: 'cubic-bezier(.2,.9,.25,1)' })
    animation.id = 'fracture'
    const done = () => { if (--pending === 0) title.classList.remove('is-fracturing') }
    animation.onfinish = done; animation.oncancel = done
  })
}

/** Destello rojo efímero (220 ms, animación CSS) sobre el elemento que revienta. */
export function flashHit(element: Element) {
  element.classList.remove('beat-hit')
  void (element as HTMLElement).offsetWidth
  element.classList.add('beat-hit')
  window.setTimeout(() => element.classList.remove('beat-hit'), 240)
}

type Spark = { alive: boolean; x: number; y: number; vx: number; vy: number; born: number; life: number; alpha: number; hot: boolean }
type Ring = { x: number; y: number; to: number; born: number }
const MAX_SPARKS = 300
/** Tope de glifos pintados por cuadro entre todos los frentes vivos. */
const MAX_WAVE_GLYPHS = 700
const RING_MS = 360

/** Una sola capa (canvas fijo) para la onda de choque y las esquirlas; solo pinta mientras hay algo vivo. */
export function createBurstLayer(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')
  const pool: Spark[] = Array.from({ length: MAX_SPARKS }, () => ({ alive: false, x: 0, y: 0, vx: 0, vy: 0, born: 0, life: 0, alpha: 0, hot: false }))
  const waves: Wave[] = []
  let ring: Ring | null = null, frame = 0, live = 0, dpr = 1, red = '', spark = '', waveInk = ''
  let peakGlyphs = 0
  const size = () => {
    dpr = Math.min(devicePixelRatio || 1, 1.5)
    canvas.width = Math.round(innerWidth * dpr); canvas.height = Math.round(innerHeight * dpr)
  }
  const colors = () => {
    const css = getComputedStyle(document.body)
    red = css.getPropertyValue('--beat-red').trim(); spark = css.getPropertyValue('--beat-spark').trim()
    waveInk = css.getPropertyValue('--wave-ink').trim() || spark
  }
  size()

  const draw = (now: number) => {
    frame = 0
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, innerWidth, innerHeight)
    // Frentes de glifos ASCII salidos de la luna (lo primero: queda detrás del resto).
    let glyphs = 0
    for (let i = waves.length - 1; i >= 0; i--) {
      if (now - waves[i].born >= waves[i].dur) { waves.splice(i, 1); continue }
      glyphs += drawWave(ctx, waves[i], now, waveInk, MAX_WAVE_GLYPHS - glyphs)
    }
    if (glyphs > peakGlyphs) peakGlyphs = glyphs
    ctx.globalAlpha = 1
    ctx.textAlign = 'start'
    ctx.textBaseline = 'alphabetic'
    if (ring) {
      const p = (now - ring.born) / RING_MS
      if (p >= 1) ring = null
      else {
        const eased = 1 - Math.pow(1 - p, 3)
        ctx.globalAlpha = .32 * (1 - p)
        ctx.strokeStyle = red; ctx.lineWidth = 1.2
        ctx.beginPath(); ctx.arc(ring.x, ring.y, 16 + (ring.to - 16) * eased, 0, Math.PI * 2); ctx.stroke()
      }
    }
    live = 0
    ctx.lineWidth = 1
    for (const s of pool) {
      if (!s.alive) continue
      const age = (now - s.born) / s.life
      if (age >= 1) { s.alive = false; continue }
      live++
      const t = (now - s.born) / 1000
      const x = s.x + s.vx * t, y = s.y + s.vy * t
      ctx.globalAlpha = s.alpha * (1 - age)
      ctx.strokeStyle = s.hot ? red : spark
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - s.vx * .035, y - s.vy * .035); ctx.stroke()
    }
    ctx.globalAlpha = 1
    if (ring || live || waves.length) frame = requestAnimationFrame(draw)
  }
  const wake = () => { if (!frame) frame = requestAnimationFrame(draw) }

  return {
    /** Frente de onda de caracteres que nace en el disco lunar. Máximo MAX_WAVES vivos. */
    wave(origin: { x: number; y: number; r: number }, strength: number) {
      colors()
      if (waves.length >= MAX_WAVES) waves.shift()
      waves.push(newWave(origin, strength, performance.now()))
      wake()
    },
    /** Glifos de frente vivos en el pico (para la verificación). */
    stats() { return { peakGlyphs, waves: waves.length } },

    /** Anillo que nace en (x, y) y se abre hasta `radius` px. Un anillo nuevo cancela al anterior. */
    shock(x: number, y: number, radius: number) {
      colors(); ring = { x, y, to: radius, born: performance.now() }; wake()
    },
    /** Esquirlas que salen de los bordes de `rect`, hacia fuera. Respeta el tope de 300 vivas. */
    sparks(rect: DOMRect, count: number) {
      colors()
      const now = performance.now()
      let free = 0
      for (const s of pool) {
        if (count <= 0) break
        if (s.alive) continue
        // Punto aleatorio del perímetro y su normal hacia fuera.
        const side = Math.floor(Math.random() * 4)
        const u = Math.random()
        const [x, y, nx, ny] = side === 0 ? [rect.left + u * rect.width, rect.top, 0, -1]
          : side === 1 ? [rect.right, rect.top + u * rect.height, 1, 0]
          : side === 2 ? [rect.left + u * rect.width, rect.bottom, 0, 1]
          : [rect.left, rect.top + u * rect.height, -1, 0]
        const speed = rand(70, 220)
        Object.assign(s, { alive: true, x, y, vx: (nx + rand(-.6, .6)) * speed, vy: (ny + rand(-.6, .6)) * speed, born: now, life: rand(260, 420), alpha: rand(.1, .35), hot: Math.random() < .4 })
        count--; free++
      }
      if (free) wake()
    },
    resize: size,
    dispose() { cancelAnimationFrame(frame); frame = 0; ring = null; waves.length = 0; pool.forEach(s => { s.alive = false }) },
  }
}
