import { useEffect, useRef } from 'react'

/**
 * Fondo: luna ASCII + starfield en tres escalas, generados en runtime.
 * La luna se encaja en una caja alineada a la retícula blueprint (GRID px) con marcas en L;
 * las estrellas son puntos de 1/2 px y unas pocas de 3 px con halo, despobladas tras el texto.
 *
 * Por qué <canvas> 2D y no <pre>:
 *  - Cada glifo lleva su propia opacidad (brillo de la luna, parpadeo de estrellas,
 *    atenuación al hacer scroll). Un <pre> obligaría a un <span> por celda o a
 *    renunciar a la opacidad por glifo.
 *  - Reescribir el texto de un <pre> 24 veces por segundo fuerza layout del documento;
 *    el canvas solo repinta su propia capa.
 *  - Solo se dibujan las celdas que no son espacio (disco lunar + estrellas): ~2-4 mil
 *    fillText por cuadro, barato incluso en móvil.
 *
 * Matemática: por cada celda dentro del disco se reconstruye la normal de una esfera
 * (nx, ny, sqrt(1 - nx² - ny²)), se gira lentamente sobre su eje para muestrear un
 * albedo procedural (mares + cráteres sembrados con un PRNG fijo) y se ilumina con
 * Lambert. El brillo resultante elige el carácter en la rampa RAMP.
 */

const RAMP = ' .:-=+*#%@'
const FPS = 24
/** Celda de la retícula blueprint (debe coincidir con --grid en index.css). */
export const GRID = 44
const FRAME_MS = 1000 / FPS
/** Fila (en coordenada normalizada del disco, -1 arriba … 1 abajo) donde empieza el fundido inferior. */
const FADE_FROM = 0.45
const smooth = (x: number) => x * x * (3 - 2 * x)
/**
 * Tinta del cielo según el tema. En `lunar` (fondo claro) los glifos claros no se ven: pasan a un
 * grafito cálido, más suave en las estrellas y en las marcas en L.
 */
const INK = {
  dark: { moon: '222, 216, 204', star: '236, 236, 240', mark: '236, 236, 240', markAlpha: 0.3 },
  lunar: { moon: '88, 84, 80', star: '96, 92, 88', mark: '70, 66, 62', markAlpha: 0.42 },
}
const FONT_STACK = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace'

// Luz desde arriba a la derecha: la cara iluminada queda lejos del texto y el
// terminador se desvanece hacia la columna de lectura.
const L = normalize(0.6, -0.32, 0.73)
const TILT = 0.38 // inclinación fija del eje, rad
const SPIN = 0.018 // rad/s: una vuelta cada ~6 minutos

function normalize(x: number, y: number, z: number): [number, number, number] {
  const m = Math.hypot(x, y, z)
  return [x / m, y / m, z / m]
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Feature {
  x: number
  y: number
  z: number
  r: number
  cosOuter: number
  k: number
}

function randomUnit(rnd: () => number): [number, number, number] {
  const z = rnd() * 2 - 1
  const phi = rnd() * Math.PI * 2
  const s = Math.sqrt(1 - z * z)
  return [s * Math.cos(phi), s * Math.sin(phi), z]
}

function buildSurface() {
  const rnd = mulberry32(0x10ad)
  const maria: Feature[] = []
  for (let i = 0; i < 6; i++) {
    const [x, y, z] = randomUnit(rnd)
    const r = 0.38 + rnd() * 0.42
    maria.push({ x, y, z, r, cosOuter: Math.cos(r), k: 0.2 + rnd() * 0.12 })
  }
  const craters: Feature[] = []
  for (let i = 0; i < 30; i++) {
    const [x, y, z] = randomUnit(rnd)
    const r = 0.07 + Math.pow(rnd(), 2) * 0.2
    craters.push({ x, y, z, r, cosOuter: Math.cos(r * 1.3), k: 0.2 + rnd() * 0.16 })
  }
  return { maria, craters }
}

const SURFACE = buildSurface()

/** Albedo del punto p (unitario, en coordenadas de la luna). */
function albedo(px: number, py: number, pz: number): number {
  let a = 0.8
  for (const m of SURFACE.maria) {
    const d = px * m.x + py * m.y + pz * m.z
    if (d > m.cosOuter) a -= m.k * Math.min(1, ((d - m.cosOuter) / (1 - m.cosOuter)) * 2.4)
  }
  for (const c of SURFACE.craters) {
    const d = px * c.x + py * c.y + pz * c.z
    if (d <= c.cosOuter) continue
    const u = Math.sqrt(Math.max(0, 2 * (1 - d))) / c.r // distancia angular normalizada
    if (u < 1) a -= c.k * (1 - u * u) // cuenco oscuro
    else a += c.k * 0.7 * (1 - (u - 1) / 0.3) // borde claro
  }
  // grano fino determinista
  a += 0.02 * Math.sin(px * 23.1 + py * 7.7) * Math.sin(py * 19.3 + pz * 11.9) * Math.sin(pz * 17.7 + px * 5.3)
  return a < 0 ? 0 : a > 1 ? 1 : a
}

/**
 * Datos reales del render, para la línea de telemetría del hero.
 * Se escriben aquí y la telemetría los lee una vez por segundo: cero re-renders de React.
 */
export const skyStats = { cols: 0, rows: 0, glyphs: 0, reduced: false }

interface Star {
  x: number // fracción del ancho (0-1): sobrevive a los resize
  y: number
  size: 1 | 2 | 3
  base: number
  phase: number
  speed: number
}

/** 1 dentro de la zona de lectura, 0 fuera: ahí el cielo se despuebla. */
function textMask(x: number, y: number, narrow: boolean): number {
  const [cx, cy, rx, ry] = narrow ? [0.5, 0.62, 0.62, 0.42] : [0.34, 0.52, 0.3, 0.42]
  const dx = (x - cx) / rx
  const dy = (y - cy) / ry
  const d = dx * dx + dy * dy
  return d >= 1 ? 0 : 1 - d * d
}

/**
 * Starfield en tres escalas con distribución irregular: fondo uniforme + una banda
 * diagonal tipo vía láctea + cúmulos gaussianos, despoblado detrás del texto.
 * Semilla fija: mismo cielo en cada visita.
 */
function buildStars(W: number, H: number, narrow: boolean): Star[] {
  const rnd = mulberry32(0x5ca1ab1e)
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd())
  const target = Math.round((W * H) / (narrow ? 3600 : 3000))
  const clusters = Array.from({ length: 5 }, () => [rnd(), rnd(), 0.04 + rnd() * 0.08])
  const out: Star[] = []
  for (let tries = 0; out.length < target && tries < target * 8; tries++) {
    const k = rnd()
    let x: number
    let y: number
    if (k < 0.5) {
      x = rnd()
      y = rnd()
    } else if (k < 0.78) {
      const u = rnd() // banda de abajo-izquierda a arriba-derecha
      x = u + gauss() * 0.05
      y = 0.85 - u * 0.75 + gauss() * 0.07
    } else {
      const c = clusters[Math.floor(rnd() * clusters.length)]
      x = c[0] + gauss() * c[2]
      y = c[1] + gauss() * c[2]
    }
    if (x < 0 || x > 1 || y < 0 || y > 1) continue
    if (rnd() < textMask(x, y, narrow) * 0.5) continue
    const r = rnd()
    const size: 1 | 2 | 3 = r < 0.035 ? 3 : r < 0.22 ? 2 : 1
    out.push({
      x,
      y,
      size,
      base: size === 1 ? 0.25 + rnd() * 0.35 : size === 2 ? 0.45 + rnd() * 0.35 : 0.8 + rnd() * 0.2,
      phase: rnd() * Math.PI * 2,
      speed: size === 3 ? 0.35 + rnd() * 0.4 : 0.5 + rnd() * 1.6,
    })
  }
  return out
}

/**
 * Zonas de exclusión del starfield sobre el contenido. El canvas es fijo y el texto hace
 * scroll, así que la máscara vive en coordenadas de DOCUMENTO: una rejilla de MASK_CELL px
 * donde cada celda guarda cuánto tapa el texto (0-255), con un desenfoque de caja para que
 * las estrellas se desvanezcan al acercarse en vez de apagarse de golpe.
 * Se reconstruye solo en resize / cambio de alto del documento: por cuadro es un lookup O(1).
 * Las superficies de vidrio (tarjetas, métricas) NO se enmascaran: solo sus textos. Así las
 * estrellas siguen visibles en el relleno de las tarjetas y el vidrio tiene algo detrás.
 */
const MASK_CELL = 8
const MASK_PAD = 10 // px de respiro alrededor de cada bloque de texto
// Las superficies opacas (tarjetas) piden más aire: el ASCII no debe morir pegado a su borde.
const MASK_PAD_CAJA = 44
const MASK_SEL_CAJA = 'main .glass-card, main .mission-patch, main .hud-bracket'
const MASK_SEL =
  'main h1, main h2, main h3, main p, main dt, main dd, main li, main a, main button, main strong, main b, main .skill-orbit, main .mission-badge, main .text-orbital, main .flight-role, .nav-helmet a, .section-counter'

interface TextMask {
  gw: number
  gh: number
  data: Uint8Array
}

function buildTextMask(W: number): TextMask {
  const docH = Math.max(document.documentElement.scrollHeight, window.innerHeight)
  const gw = Math.ceil(W / MASK_CELL) + 1
  const gh = Math.ceil(docH / MASK_CELL) + 1
  const hard = new Uint8Array(gw * gh)
  const sy = window.scrollY
  for (const [sel, pad] of [
    [MASK_SEL, MASK_PAD],
    [MASK_SEL_CAJA, MASK_PAD_CAJA],
  ] as const) {
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      if (el.closest('[aria-hidden="true"]') && !el.closest('.telemetry')) continue
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) continue
      const x0 = Math.max(0, Math.floor((r.left - pad) / MASK_CELL))
      const x1 = Math.min(gw - 1, Math.floor((r.right + pad) / MASK_CELL))
      const y0 = Math.max(0, Math.floor((r.top + sy - pad) / MASK_CELL))
      const y1 = Math.min(gh - 1, Math.floor((r.bottom + sy + pad) / MASK_CELL))
      for (let y = y0; y <= y1; y++) hard.fill(1, y * gw + x0, y * gw + x1 + 1)
    }
  }
  // Desenfoque de caja separable (radio 2 celdas = 16 px de borde suave).
  const R = 2
  const tmp = new Float32Array(gw * gh)
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      let a = 0
      for (let k = -R; k <= R; k++) {
        const xx = x + k
        if (xx >= 0 && xx < gw) a += hard[y * gw + xx]
      }
      tmp[y * gw + x] = a / (2 * R + 1)
    }
  }
  const data = new Uint8Array(gw * gh)
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      let a = 0
      for (let k = -R; k <= R; k++) {
        const yy = y + k
        if (yy >= 0 && yy < gh) a += tmp[yy * gw + x]
      }
      // Núcleo del texto siempre a 1 (aunque el borde esté difuminado).
      const v = hard[y * gw + x] ? 1 : a / (2 * R + 1)
      data[y * gw + x] = Math.round(v * 255)
    }
  }
  return { gw, gh, data }
}

/** Halo de las estrellas grandes: se pinta una vez y se reutiliza con drawImage. */
function makeBloom(dpr: number, star: string): HTMLCanvasElement {
  const size = Math.round(24 * dpr)
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grad.addColorStop(0, `rgba(${star},0.55)`)
  grad.addColorStop(0.18, `rgba(${star},0.18)`)
  grad.addColorStop(1, `rgba(${star},0)`)
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  return c
}

export default function AsciiSky() {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    let reduced = motionQuery.matches

    let W = 0
    let H = 0
    let dpr = 1
    let fontPx = 12
    let boost = 0 // px extra de celda si el equipo no da abasto
    let cw = 7
    let ch = 14
    let cols = 0
    let rows = 0
    let moonX = 0
    let moonY = 0
    let moonR = 0
    let moonBase = 1
    let boxX = 0
    let boxY = 0
    let boxS = 0
    let stars: Star[] = []
    let bloom: HTMLCanvasElement | null = null
    let scrollDim = 1
    let scrollY = 0
    let ink = INK.dark
    let scrolledAway = false
    let mask: TextMask | null = null
    let maskPending = 0

    let raf = 0
    let last = 0
    let costAcc = 0
    let costN = 0
    const t0 = performance.now()

    function layout() {
      W = window.innerWidth
      H = window.innerHeight
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas!.width = Math.round(W * dpr)
      canvas!.height = Math.round(H * dpr)

      const narrow = W < 760
      const targetCols = narrow ? 64 : W < 1200 ? 120 : 150
      fontPx = Math.max(8, Math.min(15, W / targetCols / 0.6)) + boost
      ctx!.font = `${fontPx}px ${FONT_STACK}`
      cw = ctx!.measureText('M').width || fontPx * 0.6
      ch = fontPx * 1.18
      cols = Math.ceil(W / cw)
      rows = Math.ceil(H / ch)

      placeArt()

      stars = buildStars(W, H, narrow)
      bloom = makeBloom(dpr, ink.star)
      skyStats.cols = cols
      skyStats.rows = rows
      mask = buildTextMask(W)
    }

    /** Tinta que el arte no puede pisar: textos del hero + piezas fijas de la esquina inferior derecha. */
    const HERO_INK =
      '#hero .hero-badge, #hero h1, #hero p, #hero .font-mono, #hero a, #hero .hero-scroll, .section-counter'
    const ART_GAP = 16 // px de respiro entre el disco lunar y cualquier texto
    const MARK = 13 // brazo de las marcas en L + 1 px

    /** Desfase horizontal de la retícula: la centra en el viewport (en móvil queda simétrica). */
    let gridX = 0

    /** Rectángulos del texto (por línea), en px del viewport con scroll 0. */
    function heroInk(): number[][] {
      const sy = window.scrollY
      const out: number[][] = []
      const range = document.createRange()
      for (const el of document.querySelectorAll<HTMLElement>(HERO_INK)) {
        range.selectNodeContents(el)
        for (const r of range.getClientRects()) {
          if (r.width > 0.5 && r.height > 0.5) out.push([r.left, r.top + sy, r.right, r.bottom + sy])
        }
      }
      return out
    }

    function markHits(mx: number, my: number, l: number, t: number, r: number, b: number): boolean {
      return mx < r + 2 && mx + MARK > l - 2 && my < b + 2 && my + MARK > t - 2
    }

    /** ¿La caja (disco lunar + marcas en L) cabe ahí sin tocar la tinta? */
    function artFits(n: number, c0: number, r0: number, inkRects: number[][]): boolean {
      const s = n * GRID
      const x = gridX + c0 * GRID
      const y = r0 * GRID
      const rad = s / 2 - artInset(s) + ART_GAP
      const cx = x + s / 2
      const cy = y + s / 2
      const k = s - MARK
      for (const [l, t, r, b] of inkRects) {
        // Disco: distancia del centro al rectángulo de texto.
        const dx = Math.max(l - cx, 0, cx - r)
        const dy = Math.max(t - cy, 0, cy - b)
        if (dx * dx + dy * dy < rad * rad) return false
        // Caja: solo se dibujan sus cuatro esquinas; chocan si una cae sobre texto.
        if (x < r && x + s > l && y < b && y + s > t) {
          if (markHits(x, y, l, t, r, b) || markHits(x + k, y, l, t, r, b) || markHits(x, y + k, l, t, r, b) || markHits(x + k, y + k, l, t, r, b)) return false
        }
      }
      return true
    }

    function artInset(s: number): number {
      return W < 760 ? 10 : Math.max(26, Math.round(s * 0.07))
    }

    /**
     * Caja del arte en el hueco libre a la derecha del nombre, alineada a la retícula de GRID px
     * (la misma celda que la retícula CSS, anclada a la esquina del viewport). Busca, de la caja
     * mayor a la menor y de derecha a izquierda, la primera posición cuyo disco y cuyas marcas en L
     * no tocan la tinta del hero. Si ningún tamaño cabe, no se dibuja la luna (quedan las estrellas).
     */
    function placeArt() {
      const narrow = W < 760
      gridX = Math.round((W % GRID) / 2)
      document.documentElement.style.setProperty('--grid-x', `${gridX}px`) // misma celda que la retícula CSS
      const gCols = Math.floor((W - 2 * gridX) / GRID)
      const gRows = Math.floor(H / GRID)
      let n = 0
      let c0 = 0
      let r0 = 0
      const inkRects = heroInk()
      let found = false
      if (narrow) {
        // Móvil: fila propia entre la insignia y el nombre (index.css reserva ese hueco con margin-top en h1).
        n = Math.max(3, Math.min(4, gCols - 3))
        c0 = Math.max(0, Math.round((gCols - n) / 2)) // centrada sobre el nombre
        r0 = 3
        moonBase = 0.85
        found = artFits(n, c0, r0, inkRects)
      } else {
        moonBase = 1
        const name = document.querySelector<HTMLElement>('#hero h1')
        const nr = name ? name.getBoundingClientRect() : null
        const anchor = nr ? nr.top + nr.height / 2 + window.scrollY : H * 0.42
        const maxN = Math.max(6, Math.min(gRows - 3, Math.round(Math.min(H * 0.58, W * 0.36) / GRID)))
        for (let size = Math.min(maxN, gCols - 2); size >= 6 && !found; size--) {
          for (let col = gCols - size - 1; col >= 0 && !found; col--) {
            let bestRow = -1
            let bestD = Infinity
            for (let row = 2; row + size <= gRows - 1; row++) {
              if (!artFits(size, col, row, inkRects)) continue
              const d = Math.abs((row + size / 2) * GRID - anchor)
              if (d < bestD) {
                bestD = d
                bestRow = row
              }
            }
            if (bestRow >= 0) {
              n = size
              c0 = col
              r0 = bestRow
              found = true
            }
          }
        }
      }
      boxS = n * GRID
      boxX = gridX + c0 * GRID
      boxY = r0 * GRID
      // Respiro entre el disco y las marcas en L de su caja: el limbo no roza el bracket.
      moonR = found ? boxS / 2 - artInset(boxS) : 0
      moonX = boxX + boxS / 2
      moonY = boxY + boxS / 2
      // Geometría del arte en el DOM (inspección / pruebas de solape): caja y disco, en px CSS.
      canvas!.dataset.art = [boxX, boxY, boxS, moonX, moonY, moonR].map(Math.round).join(',')
    }


    /** Reconstruye la máscara de texto cuando cambia el contenido (fuentes, alto del documento). */
    function scheduleMask() {
      if (maskPending) return
      maskPending = requestAnimationFrame(() => {
        maskPending = 0
        placeArt()
        mask = buildTextMask(W)
        redrawIfStatic()
      })
    }

    function updateScroll() {
      // La luna es una capa de fondo anclada al viewport: ni se mueve ni se apaga al salir del
      // hero. Solo se guarda el scroll para consultar la máscara de texto, que vive en
      // coordenadas de documento (el texto que pasa por delante atenúa los glifos de debajo).
      scrollY = window.scrollY
    }

    function draw(now: number) {
      const started = performance.now()
      const t = reduced ? 0 : (now - t0) / 1000
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx!.clearRect(0, 0, W, H)
      ctx!.font = `${fontPx}px ${FONT_STACK}`
      ctx!.textBaseline = 'top'

      // --- Estrellas en tres escalas (deriva horizontal muy lenta) ---
      ctx!.fillStyle = `rgb(${ink.star})`
      const inkBoost = ink === INK.lunar ? 1.5 : 1 // sobre fondo claro la tinta necesita más cuerpo para leerse
      const drift = (t * 1.5) % W
      // Zona de exclusión del arte: toda su caja + 22 px (ninguna estrella se confunde con un glifo).
      // Zona de exclusión del arte: toda su caja + 22 px (ninguna estrella se confunde con un glifo).
      const ex0 = moonR > 0 ? boxX - 22 : Infinity
      const ex1 = boxX + boxS + 22
      const ey0 = boxY - 22
      const ey1 = boxY + boxS + 22
      const mk = mask
      for (const s of stars) {
        let x = s.x * W + drift
        if (x > W) x -= W
        const y = s.y * H
        if (x > ex0 && x < ex1 && y > ey0 && y < ey1) continue
        let m = 0
        if (mk) {
          const gx = (x / MASK_CELL) | 0
          const gy = ((y + scrollY) / MASK_CELL) | 0
          if (gy >= 0 && gy < mk.gh) m = mk.data[gy * mk.gw + gx] / 255
        }
        if (m > 0.97) continue
        const tw = reduced ? 0.85 : 0.6 + 0.4 * Math.sin(t * s.speed + s.phase)
        const a = s.base * tw * (1 - m)
        const px = Math.round(x)
        const py = Math.round(y)
        if (s.size === 3) {
          ctx!.globalAlpha = Math.min(1, a * 0.9 * inkBoost)
          ctx!.drawImage(bloom!, px - 12, py - 12, 24, 24)
          ctx!.globalAlpha = Math.min(1, a * inkBoost)
          ctx!.fillRect(px - 1, py - 1, 3, 3)
        } else {
          ctx!.globalAlpha = Math.min(1, a * inkBoost)
          ctx!.fillRect(px, py, s.size, s.size)
        }
      }

      // --- Luna ---
      let glyphs = 0
      if (moonR > 0) {
      const theta = t * SPIN
      const cT = Math.cos(theta)
      const sT = Math.sin(theta)
      const cA = Math.cos(TILT)
      const sA = Math.sin(TILT)
      const dim = moonBase * scrollDim
      // Atenuación local bajo el texto: el disco no se mueve ni desaparece, solo cede tinta
      // en las celdas que el texto está tapando (nunca por debajo del 28 %).
      const MOON_MASK = 0.95
      ctx!.fillStyle = `rgb(${ink.moon})`

      const r0 = Math.max(0, Math.floor((moonY - moonR) / ch))
      const r1 = Math.min(rows, Math.ceil((moonY + moonR) / ch))
      const c0 = Math.max(0, Math.floor((moonX - moonR) / cw))
      const c1 = Math.min(cols, Math.ceil((moonX + moonR) / cw))
      const top = RAMP.length - 1

      for (let row = r0; row < r1; row++) {
        const ny = (row * ch + ch / 2 - moonY) / moonR
        for (let col = c0; col < c1; col++) {
          const nx = (col * cw + cw / 2 - moonX) / moonR
          const d2 = nx * nx + ny * ny
          if (d2 > 1) continue
          const nz = Math.sqrt(1 - d2)
          const lambert = nx * L[0] + ny * L[1] + nz * L[2]

          // Desvanecido inferior intencional: las últimas filas se funden con el fondo en una
          // rampa suave (smoothstep) en vez de deshilacharse en puntos sueltos.
          let f = ny <= FADE_FROM ? 1 : 1 - smooth((ny - FADE_FROM) / (1 - FADE_FROM))
          if (f < 0.04) continue
          if (mk) {
            const gx = ((col * cw + cw / 2) / MASK_CELL) | 0
            const gy = ((row * ch + ch / 2 + scrollY) / MASK_CELL) | 0
            if (gy >= 0 && gy < mk.gh && gx < mk.gw) f *= 1 - MOON_MASK * (mk.data[gy * mk.gw + gx] / 255)
          }

          if (lambert <= 0.015) {
            // Lado oscuro: luz cenicienta continua que dibuja el contorno de la esfera.
            if ((row + col) % 2 === 0) {
              glyphs++
              ctx!.globalAlpha = 0.16 * dim * f
              ctx!.fillText('.', col * cw, row * ch)
            }
            continue
          }

          // Rotación del muestreo de superficie: giro sobre Y, luego inclinación sobre X.
          const x1 = nx * cT + nz * sT
          const z1 = -nx * sT + nz * cT
          const y2 = ny * cA - z1 * sA
          const z2 = ny * sA + z1 * cA
          const raw = Math.pow(lambert, 0.75) * albedo(x1, y2, z2) * (0.82 + 0.18 * nz)
          const b = raw * 1.45 > 1 ? 1 : raw * 1.45 // estira el contraste para usar toda la rampa

          const idx = Math.min(top, Math.max(1, Math.round(b * top)))
          // Opacidad: piso más alto y curva que separa cara iluminada y terminador.
          ctx!.globalAlpha = Math.min(1, (0.3 + 0.75 * Math.sqrt(b)) * dim * f)
          ctx!.fillText(RAMP[idx], col * cw, row * ch)
          glyphs++
        }
      }
      // Marcas en L de la caja de la luna, sobre la retícula (1 px nítido).
      ctx!.globalAlpha = ink.markAlpha
      ctx!.fillStyle = `rgb(${ink.mark})`
      const m = 12
      const bx1 = boxX + boxS
      const by1 = boxY + boxS
      ctx!.fillRect(boxX, boxY, m, 1)
      ctx!.fillRect(boxX, boxY, 1, m)
      ctx!.fillRect(bx1 - m, boxY, m, 1)
      ctx!.fillRect(bx1, boxY, 1, m)
      ctx!.fillRect(boxX, by1, m, 1)
      ctx!.fillRect(boxX, by1 - m, 1, m)
      ctx!.fillRect(bx1 - m, by1, m + 1, 1)
      ctx!.fillRect(bx1, by1 - m, 1, m)
      ctx!.globalAlpha = 1
      }
      skyStats.glyphs = glyphs
      skyStats.reduced = reduced

      // Resolución adaptativa: si un cuadro cuesta más de ~11 ms, celdas más grandes.
      if (!reduced) {
        costAcc += performance.now() - started
        costN++
        if (costN === 30) {
          if (costAcc / costN > 11 && boost < 6) {
            boost += 1.5
            layout()
          }
          costAcc = 0
          costN = 0
        }
      }
    }

    function loop(now: number) {
      raf = requestAnimationFrame(loop)
      const elapsed = now - last
      if (elapsed < FRAME_MS) return
      last = now - (elapsed % FRAME_MS)
      draw(now)
    }

    function start() {
      cancelAnimationFrame(raf)
      raf = 0
      if (reduced || document.hidden) {
        draw(performance.now()) // fotograma estático
        return
      }
      raf = requestAnimationFrame(loop)
    }

    let pendingStatic = 0
    function redrawIfStatic() {
      if (raf || pendingStatic) return
      pendingStatic = requestAnimationFrame(() => {
        pendingStatic = 0
        draw(performance.now())
      })
    }

    const onResize = () => {
      layout()
      updateScroll()
      redrawIfStatic()
    }
    const onScroll = () => {
      updateScroll()
      redrawIfStatic()
      // La tinta del hero se mide con scroll 0 (sin el transform de salida del GSAP): al volver arriba se re-mide.
      if (window.scrollY === 0) {
        if (scrolledAway) scheduleMask()
        scrolledAway = false
      } else scrolledAway = true
    }
    // Tema: en `lunar` la tinta pasa a grafito cálido para que el cielo siga legible sobre fondo claro.
    const onTheme = () => {
      ink = document.body.classList.contains('lunar') ? INK.lunar : INK.dark
      bloom = makeBloom(dpr, ink.star)
      redrawIfStatic()
    }
    const themeObserver = new MutationObserver(onTheme)
    themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    onTheme()
    // Fuentes y teletipo del titular cambian la tinta unos segundos después de cargar: se re-mide al asentarse.
    const settle = window.setTimeout(scheduleMask, 2800)
    document.fonts?.ready.then(scheduleMask).catch(() => {})
    const onVisibility = () => start()
    const onMotion = () => {
      reduced = motionQuery.matches
      start()
    }

    layout()
    updateScroll()
    start()

    // El alto del documento cambia al cargar fuentes o abrir el menú: rehace la máscara.
    const ro = new ResizeObserver(scheduleMask)
    ro.observe(document.body)
    // El fade-in del hero desplaza el texto 14 px durante ~1,5 s: se re-mide al terminar.
    // Con debounce: los ~10 animationend del escalonado producen una sola reconstrucción.
    let animT = 0
    const onAnimEnd = () => {
      window.clearTimeout(animT)
      animT = window.setTimeout(scheduleMask, 250)
    }
    document.addEventListener('animationend', onAnimEnd)

    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    motionQuery.addEventListener('change', onMotion)

    return () => {
      window.clearTimeout(settle)
      themeObserver.disconnect()
      cancelAnimationFrame(raf)
      cancelAnimationFrame(pendingStatic)
      cancelAnimationFrame(maskPending)
      ro.disconnect()
      window.clearTimeout(animT)
      document.removeEventListener('animationend', onAnimEnd)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll)
      document.removeEventListener('visibilitychange', onVisibility)
      motionQuery.removeEventListener('change', onMotion)
    }
  }, [])

  // Capas de atmósfera, de atrás hacia delante (el glow vive en App, detrás del canvas).
  return (
    <>
      <canvas ref={ref} className="sky" aria-hidden="true" />
      <div className="atmo atmo-veil" aria-hidden="true" />
      <div className="atmo atmo-grid" aria-hidden="true" />
      <div className="atmo atmo-vignette" aria-hidden="true" />
    </>
  )
}
