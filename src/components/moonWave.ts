/**
 * Onda lunar: en cada golpe de la canción la luna ASCII suelta un frente de onda que se expande
 * a velocidad constante y va golpeando cada objeto de la página en el instante exacto en que lo cruza.
 *
 * Dos piezas, una sola idea:
 *  - `drawWave`  pinta el frente con CARACTERES (el mismo repertorio del cielo), no con una línea.
 *  - `scheduleWaveHits` programa la reacción de cada objeto con retardo = distancia / velocidad,
 *    así la onda se ve VIAJAR por el contenido en vez de encenderlo todo a la vez.
 *
 * El radio avanza LINEAL (velocidad constante, como una onda de verdad): el retardo de cada objeto
 * es exactamente proporcional a su distancia al disco lunar, y eso es lo que mide la prueba.
 */

/** Repertorio del frente: la rampa del cielo (`RAMP` de AsciiSky) más símbolos de código. */
const WAVE_CHARS = '.:-=+*#%@/\\<>01'

/** Separación entre glifos del frente, en px de arco. Más radio → más glifos. */
const GLYPH_GAP = 22
const MAX_GLYPHS_PER_WAVE = 240
/** Frentes vivos a la vez; uno nuevo retira el más viejo. */
export const MAX_WAVES = 3
/** Tope de objetos que reacciona a una misma onda (los más cercanos primero). */
export const MAX_WAVE_TARGETS = 60

export type Wave = {
  x: number
  y: number
  born: number
  /** ms que tarda el frente en llegar a `maxR`. */
  dur: number
  maxR: number
  strength: number
  seed: number
}

export type MoonOrigin = { x: number; y: number; r: number; fromMoon: boolean }

/**
 * Centro y radio del disco lunar en px CSS. AsciiSky lo publica en `canvas.sky[data-art]`
 * como "x,y,r". Si no hay luna en escena (o el dato aún no existe) la onda nace igual, desde
 * el centro superior de la pantalla, para que el efecto nunca quede muerto.
 */
export function readMoonOrigin(): MoonOrigin {
  const sky = document.querySelector<HTMLCanvasElement>('canvas.sky')
  const art = sky?.dataset.art
  if (art) {
    const [x, y, r] = art.split(',').map(Number)
    if (Number.isFinite(x) && Number.isFinite(y) && r > 0) return { x, y, r, fromMoon: true }
  }
  return { x: innerWidth * .5, y: innerHeight * .32, r: Math.min(innerWidth, innerHeight) * .18, fromMoon: false }
}

/** Distancia del origen a la esquina más lejana: hasta dónde tiene que llegar el frente. */
function reach(x: number, y: number) {
  const dx = Math.max(x, innerWidth - x)
  const dy = Math.max(y, innerHeight - y)
  return Math.hypot(dx, dy)
}

/** Velocidad del frente en px/s: golpe flojo 900, golpe fuerte ~1800. */
export function waveSpeed(strength: number) {
  return 900 + 900 * Math.min(1, Math.max(0, strength))
}

export function newWave(origin: { x: number; y: number; r: number }, strength: number, now: number): Wave {
  const maxR = reach(origin.x, origin.y)
  const speed = waveSpeed(strength)
  return {
    x: origin.x,
    y: origin.y,
    born: now,
    dur: (maxR / speed) * 1000,
    maxR,
    strength,
    seed: Math.floor(Math.random() * WAVE_CHARS.length * 7),
  }
}

/**
 * Pinta un frente de glifos. Devuelve false cuando ya murió.
 * Dos anillos: el frente y un eco interior más tenue, para que la onda tenga grosor.
 * No asigna objetos: solo `fillText` sobre el canvas que ya existe.
 */
export function drawWave(ctx: CanvasRenderingContext2D, wave: Wave, now: number, ink: string, glyphBudget: number): number {
  const p = (now - wave.born) / wave.dur
  if (p >= 1 || p < 0) return 0
  // Entra rápido y se apaga hacia el final: nunca tapa el texto (alfa máximo .33).
  const fade = Math.min(1, p * 8) * Math.pow(1 - p, 1.3)
  const alpha = .6 * fade * (.6 + wave.strength * .4)
  if (alpha < .01) return 0
  const r = p * wave.maxR
  const size = 12 + wave.strength * 4
  ctx.font = `${size.toFixed(1)}px "JetBrains Mono", ui-monospace, monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = ink
  let painted = 0
  for (let pass = 0; pass < 2; pass++) {
    const rr = pass === 0 ? r : r * .88
    if (rr < 8) continue
    const count = Math.min(MAX_GLYPHS_PER_WAVE, Math.max(8, Math.round((2 * Math.PI * rr) / (GLYPH_GAP * (pass ? 1.7 : 1)))))
    if (painted + count > glyphBudget) break
    const step = (Math.PI * 2) / count
    // El anillo gira despacio mientras avanza y los caracteres mutan: "código" que sale de la luna.
    const spin = wave.seed * .1 + p * .6 * (pass ? -1 : 1)
    const shift = wave.seed + Math.floor(p * 14) + pass * 5
    ctx.globalAlpha = pass === 0 ? alpha : alpha * .5
    for (let i = 0; i < count; i++) {
      const a = i * step + spin
      const gx = wave.x + Math.cos(a) * rr
      const gy = wave.y + Math.sin(a) * rr
      if (gx < -12 || gx > innerWidth + 12 || gy < -12 || gy > innerHeight + 12) continue
      ctx.fillText(WAVE_CHARS[(i + shift) % WAVE_CHARS.length], gx, gy)
      painted++
    }
  }
  return painted
}

/** Piezas que reaccionan al paso del frente. Cajas con identidad propia, no contenedores. */
export const WAVE_TARGETS = [
  // Cajas con identidad propia.
  '.glass-card', '.skill-orbit', '.soft-skill-tag', '.mission-patch', '.section-counter',
  '.hud-bracket', '.hero-badge', '.scroll-indicator', '.hero-scroll', '.nav-link', '.nav-helmet',
  '.btn-orbital', '.btn-ghost', '.icon-inline', '.effects-trigger', '.timeline-item',
  '.project-card', '.stat-card', '.audio-meter', '.typewriter-cursor',
  // Texto: el frente también lo sacude al pasar (amplitud menor, ver `scheduleWaveHits`).
  'main h2', 'main h3', 'main h4', 'main p', 'main li', 'footer a',
  '[data-fracture]', '[data-wave]',
].join(', ')

type Hit = { el: HTMLElement; dist: number; nx: number; ny: number; big: boolean; text: boolean }

/** Distancia del origen al punto más cercano de la caja (0 si cae dentro). */
function gap(rect: DOMRect, x: number, y: number) {
  const dx = Math.max(rect.left - x, 0, x - rect.right)
  const dy = Math.max(rect.top - y, 0, y - rect.bottom)
  return Math.hypot(dx, dy)
}

/**
 * Programa el golpe de cada objeto visible según su distancia al origen.
 * TODOS los rects se leen en un solo lote (nada de leer-escribir alternado: eso provoca
 * layout thrash). Devuelve cuántos objetos se programaron.
 */
export function scheduleWaveHits(origin: { x: number; y: number }, strength: number, timers: number[]): number {
  const speed = waveSpeed(strength)
  const nodes = document.querySelectorAll<HTMLElement>(WAVE_TARGETS)
  const hits: Hit[] = []
  // --- lote de LECTURA ---
  for (const el of nodes) {
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) continue
    if (rect.bottom <= 0 || rect.top >= innerHeight) continue
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    const len = Math.hypot(cx - origin.x, cy - origin.y) || 1
    hits.push({
      el,
      dist: gap(rect, origin.x, origin.y),
      nx: (cx - origin.x) / len,
      ny: (cy - origin.y) / len,
      big: rect.width * rect.height > 90000,
      text: /^(P|LI|H2|H3|H4)$/.test(el.tagName),
    })
  }
  hits.sort((a, b) => a.dist - b.dist)
  const chosen = hits.slice(0, MAX_WAVE_TARGETS)
  // --- lote de ESCRITURA (diferida) ---
  const amp = 2 + strength * 2 // 2-4 px
  for (const hit of chosen) {
    const delay = (hit.dist / speed) * 1000
    const push = amp * (hit.big ? .55 : hit.text ? .6 : 1)
    const span = 160 + strength * 160
    const timer = window.setTimeout(() => {
      const el = hit.el
      el.getAnimations().forEach(animation => { if (animation.id === 'moonwave') animation.cancel() })
      el.classList.add('wave-hit')
      // `translate`/`scale` individuales: no pisan el `transform` de las animaciones de entrada.
      const animation = el.animate([
        { translate: '0 0', scale: '1' },
        { translate: `${(hit.nx * push).toFixed(2)}px ${(hit.ny * push).toFixed(2)}px`, scale: hit.big ? '1.004' : '1.014', offset: .32 },
        { translate: '0 0', scale: '1' },
      ], { duration: span, easing: 'cubic-bezier(.2,.9,.25,1)' })
      animation.id = 'moonwave'
      const clear = () => el.classList.remove('wave-hit')
      animation.onfinish = clear
      animation.oncancel = clear
    }, delay)
    timers.push(timer)
  }
  return chosen.length
}
