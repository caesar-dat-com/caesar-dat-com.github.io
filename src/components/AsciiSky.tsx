import { CRYSTAL_CHANGE_EVENT } from './crystalField'
import { useEffect, useRef } from 'react'
import { skySceneAt, nextSkyTime, sampleSkyShape, eyePose, SCENE_SEQUENCE, type SkyScene } from './skyScenes'
import { createSkyHades } from './skyHades'
import { getEffectsPreferences, EFFECTS_EVENT, SKY_NEXT_EVENT } from './effectsPreferences'

/**
 * Fondo ASCII del sitio, generado en runtime sobre un único <canvas> fijo.
 *
 *  - Luna: esfera iluminada con mares, cráteres con relieve y sistemas de rayos (Tycho,
 *    Copernicus, Kepler…), muestreada de un mapa procedural determinista (512×256) que sigue la
 *    cartografía real del hemisferio visible. No se mueve con el scroll; solo «se libra» muy
 *    despacio (±24° cada 5 min), así la cara con mares siempre está a la vista.
 *  - Estrellas ASCII ('.', '+', '*', '#') en tres profundidades: parallax de scroll y de puntero,
 *    deriva lateral, parpadeo y algunas cálidas — el mismo comportamiento que tenía el StarField
 *    anterior (canvas 2D con puntos), ahora en caracteres.
 *  - Meteoros ASCII: ~1 cada 6 s, dos como máximo.
 *
 * Recorte del cielo bajo el contenido: el canvas es fijo y el contenido hace scroll, así que la
 * máscara vive en coordenadas de documento. Las tarjetas recortan el cielo con SU forma real
 * (rectángulo redondeado con su propio border-radius, esquinas incluidas), nunca con su caja:
 * dentro, la luna queda al 38 % (vista a través del vidrio) y las estrellas al 60 %; las líneas de
 * texto lo apagan. Fuera de la tarjeta no hay zona muerta: el cielo llega hasta su borde.
 *
 * Por qué <canvas> 2D y no <pre>: cada glifo lleva su propia opacidad (brillo de la luna,
 * parpadeo, recortes) y reescribir texto 24 veces por segundo fuerza layout del documento. Los
 * glifos se pintan con drawImage desde un atlas (10 caracteres × 24 opacidades), que es mucho
 * más barato que fillText por celda.
 */

const RAMP = ' .:-=+*#%@'
const G_DOT = 1
const G_DASH = 3
const G_PLUS = 5
const G_STAR = 6
const G_HASH = 7
/** Niveles de opacidad por glifo en el atlas de sprites. */
const BUCKETS = 24
const FPS = 24
const FRAME_MS = 1000 / FPS
/** La luna se re-ilumina cada N cuadros: la libración es lentísima y no se nota el salto. */
const SHADE_EVERY = 12

interface Ink {
  moon: string
  star: string
  warm: string
}

/** Tinta del cielo según el tema. En `lunar` (fondo claro) los glifos claros no se ven: pasan a un violeta profundo. */
const INK: Record<'dark' | 'lunar', Ink> = {
  dark: { moon: '228,202,250', star: '201,164,244', warm: '220,155,205' },
  lunar: { moon: '104,77,128', star: '117,69,158', warm: '139,59,121' },
}
const FONT_STACK = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace'

// Luz desde arriba a la derecha (y hacia arriba): la cara iluminada queda lejos de la columna de
// lectura y el terminador, donde el relieve de los cráteres se ve mejor, cae del lado del texto.
const L = normalize(0.68, 0.3, 0.6)
const TILT = 0.12 // inclinación fija del eje, rad
const LIB_AMP = 0.42 // amplitud de la libración, rad (±24°)
const LIB_RATE = (Math.PI * 2) / 300 // una oscilación cada 5 min
const RELIEF = 1.5 // ganancia del relieve (cuencos y bordes iluminados según la luz)

function normalize(x: number, y: number, z: number): [number, number, number] {
  const m = Math.hypot(x, y, z)
  return [x / m, y / m, z / m]
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/* =========================================================
   Mapa lunar procedural (equirrectangular: x = longitud, y = latitud)
   ========================================================= */
const TEX_W = 512
const TEX_H = 256
const TEX_MASK = TEX_W - 1
const D2R = Math.PI / 180

interface MoonTex {
  alb: Float32Array // albedo 0-1
  hgt: Float32Array // relieve (unidades de pendiente: 1 = 45°)
}

function hash2(x: number, y: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296
}

function vnoise(x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const a = hash2(ix, iy)
  const b = hash2(ix + 1, iy)
  const c = hash2(ix, iy + 1)
  const d = hash2(ix + 1, iy + 1)
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

function fbm(x: number, y: number, octaves: number): number {
  let sum = 0
  let amp = 0.5
  let norm = 0
  let f = 1
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise(x * f + o * 31.7, y * f + o * 17.3)
    norm += amp
    amp *= 0.5
    f *= 2.03
  }
  return sum / norm
}

let TEX: MoonTex | null = null

function moonTexture(): MoonTex {
  if (TEX) return TEX
  const w = TEX_W
  const h = TEX_H
  const alb = new Float32Array(w * h)
  const hgt = new Float32Array(w * h)
  const sinLon = new Float32Array(w)
  const cosLon = new Float32Array(w)
  const sinLat = new Float32Array(h)
  const cosLat = new Float32Array(h)
  for (let i = 0; i < w; i++) {
    const lon = (((i + 0.5) / w) * 360 - 180) * D2R
    sinLon[i] = Math.sin(lon)
    cosLon[i] = Math.cos(lon)
  }
  for (let j = 0; j < h; j++) {
    const lat = (90 - ((j + 0.5) / h) * 180) * D2R
    sinLat[j] = Math.sin(lat)
    cosLat[j] = Math.cos(lat)
  }

  // Tierras altas: albedo claro y áspero.
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const idx = j * w + i
      alb[idx] = 0.86 + (fbm(i * 0.035, j * 0.07, 4) - 0.5) * 0.22
      hgt[idx] = (fbm(i * 0.11 + 400, j * 0.22 + 900, 3) - 0.5) * 0.02
    }
  }

  /** Recorre las celdas del mapa dentro del casquete (r en grados, ampliado por `pad`) y llama a fn(celda, q = distancia / r). */
  const stamp = (lonDeg: number, latDeg: number, rDeg: number, pad: number, fn: (idx: number, q: number) => void) => {
    const lonC = lonDeg * D2R
    const latC = latDeg * D2R
    const cl = Math.max(0.25, Math.cos(latC))
    const cx = Math.sin(lonC) * Math.cos(latC)
    const cy = Math.sin(latC)
    const cz = Math.cos(lonC) * Math.cos(latC)
    const halfX = (rDeg * pad) / (360 / w) / cl
    const halfY = (rDeg * pad) / (180 / h)
    const ic = ((lonDeg + 180) / 360) * w - 0.5
    const jc = ((90 - latDeg) * h) / 180 - 0.5
    const j0 = Math.max(0, Math.ceil(jc - halfY))
    const j1 = Math.min(h - 1, Math.floor(jc + halfY))
    const i0 = Math.round(ic - halfX)
    const i1 = Math.round(ic + halfX)
    const rRad = rDeg * D2R
    for (let j = j0; j <= j1; j++) {
      const ty = sinLat[j]
      const tcl = cosLat[j]
      const row = j * w
      for (let i = i0; i <= i1; i++) {
        const ii = i & TEX_MASK
        const dot = sinLon[ii] * tcl * cx + ty * cy + cosLon[ii] * tcl * cz
        const q = Math.sqrt(Math.max(0, 2 * (1 - dot))) / rRad
        if (q < pad) fn(row + ii, q)
      }
    }
  }

  const rnd = mulberry32(0xc0ffee)

  /** Craterización: cuenco oscuro + borde claro con relieve. */
  const crater = (lon: number, lat: number, r: number) => {
    const depth = 0.11 * r * D2R * (0.8 + rnd() * 0.4)
    stamp(lon, lat, r, 1.35, (idx, q) => {
      if (q < 1) {
        const k = 1 - q * q
        hgt[idx] -= depth * k
        alb[idx] -= 0.05 * k
      } else {
        const s = (q - 1) / 0.35
        const k = 1 - s * s
        hgt[idx] += depth * 0.4 * k
        alb[idx] += 0.07 * k
      }
    })
  }

  // Craterización aleatoria: muchos pequeños, pocos grandes.
  for (let n = 0; n < 240; n++) {
    crater((rnd() * 2 - 1) * 105, (rnd() * 2 - 1) * 72, 1.3 + 6.5 * Math.pow(rnd(), 3.2))
  }
  // Cráteres grandes y reconocibles del hemisferio visible (long, lat, radio en grados).
  const big: number[][] = [
    [-14.4, -58.4, 9.0], [-66.1, -66.5, 8.0], [-55.3, -44.4, 4.4], [6.0, -41.3, 3.9], [-1.6, -9.2, 4.9],
    [-4.1, -11.2, 3.4], [-1.9, -18.3, 3.1], [26.4, -11.4, 3.3], [31.3, -29.7, 3.0], [60.9, -8.9, 4.0],
    [85.8, -25.1, 4.0], [80.9, -27.0, 4.0], [-4.0, 29.7, 4.0], [-39.9, -17.6, 3.4], [31.4, 31.9, 3.0],
    [-11.3, 14.5, 2.9], [-32.4, -70.4, 6.0], [-46.4, -37.5, 3.6], [-61.5, -42.6, 3.4], [-63.9, 0.8, 3.2],
    [23.6, 3.4, 2.6], [39.1, -8.1, 2.8], [16.0, 9.0, 2.6], [38.0, 8.9, 1.7],
  ]
  for (const [lon, lat, r] of big) crater(lon, lat, r)

  // Mares: manchas oscuras de borde irregular y algo más bajas.
  const mare = (lon: number, lat: number, r: number) => {
    const ns = rnd() * 1000
    stamp(lon, lat, r, 1.5, (idx, q) => {
      const j = (idx / w) | 0
      const i = idx - j * w
      const n = vnoise(i * 0.11 + ns, j * 0.22 + ns)
      const e = 1 + (n - 0.5) * 0.9
      const t = clamp((e - q) / (0.3 * e), 0, 1)
      const s = t * t * (3 - 2 * t)
      alb[idx] += (0.42 * (0.88 + 0.24 * n) - alb[idx]) * s
      hgt[idx] -= 0.012 * s
    })
  }
  const maria: number[][] = [
    [-58, 22, 16], [-52, 8, 13], [-64, 34, 10], [-44, 24, 9], [-70, 12, 8], [-40, 12, 7], // Oceanus Procellarum
    [-15.6, 32.8, 17], // Imbrium
    [-31, 44, 5], // Sinus Iridum
    [17.5, 28.0, 11], // Serenitatis
    [31.4, 8.5, 13], [26, 16, 8], [40, 4, 7], // Tranquillitatis
    [59.1, 17.0, 8.5], // Crisium
    [51.3, -7.8, 10], [58, -16, 6], // Fecunditatis
    [35.5, -15.2, 5.5], // Nectaris
    [-16.6, -21.3, 12], // Nubium
    [-38.6, -24.4, 6], // Humorum
    [-32, -28, 4], // Palus Epidemiarum
    [-23, -10, 4.5], // Cognitum
    [-30.9, 7.5, 7], // Insularum
    [3, 24, 4], [-8, 17, 3], // Vaporum, Sinus Aestuum
    [-30, 56, 4.5], [-10, 57, 4.5], [10, 56, 4], [28, 54, 3.5], [-50, 56, 4], // Frigoris
    [1, 0, 2.5], // Sinus Medii
  ]
  for (const [lon, lat, r] of maria) mare(lon, lat, r)

  // Suelos muy oscuros.
  const darkFloor = (lon: number, lat: number, r: number) => {
    crater(lon, lat, r)
    stamp(lon, lat, r, 1, (idx, q) => {
      if (q < 1) alb[idx] += (0.36 - alb[idx]) * (1 - q * q)
    })
  }
  darkFloor(-68.3, -5.5, 3.2) // Grimaldi
  darkFloor(-74.3, -5.4, 2.9) // Riccioli
  darkFloor(-9.4, 51.6, 2.6) // Platón

  // Cráteres jóvenes con sistema de rayos.
  const rayed = (lon: number, lat: number, r: number, strength: number, count: number, maxLen: number) => {
    crater(lon, lat, r)
    stamp(lon, lat, r, 1.6, (idx, q) => {
      alb[idx] += 0.3 * Math.sqrt(strength) * Math.max(0, 1 - q / 1.6)
    })
    for (let k = 0; k < count; k++) {
      const a = rnd() * Math.PI * 2
      const len = maxLen * (0.25 + 0.75 * rnd()) * Math.sqrt(strength)
      const wgt = strength * (0.03 + 0.05 * rnd())
      const ca = Math.cos(a)
      const sa = Math.sin(a)
      const steps = Math.ceil(len / 0.6)
      for (let s = 1; s <= steps; s++) {
        const dRad = s * 0.6 * D2R
        const la = lat * D2R + dRad * sa
        const lo = lon * D2R + (dRad * ca) / Math.max(0.25, Math.cos(la))
        const g = wgt * (1 - s / steps)
        const j = Math.round(((90 - la / D2R) * h) / 180 - 0.5)
        if (j < 1 || j > h - 2) continue
        const i0 = Math.round(((lo / D2R + 180) * w) / 360 - 0.5)
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            alb[(j + dj) * w + ((i0 + di) & TEX_MASK)] += g * (di || dj ? 0.45 : 1)
          }
        }
      }
    }
  }
  rayed(-11.4, -43.3, 2.1, 1.0, 26, 40) // Tycho
  rayed(-20.1, 9.6, 2.8, 0.6, 14, 17) // Copernicus
  rayed(-38.0, 8.1, 1.4, 0.45, 9, 11) // Kepler
  rayed(-47.4, 23.7, 0.9, 0.5, 7, 7) // Aristarchus
  rayed(47.0, 14.0, 0.9, 0.45, 9, 9) // Proclus
  rayed(-65.3, -24.4, 0.9, 0.35, 6, 9) // Byrgius A
  rayed(53.9, -32.5, 0.9, 0.3, 6, 7) // Stevinus A
  rayed(50.4, 54.6, 0.9, 0.3, 6, 8) // Thales
  rayed(50.0, 75.1, 1.6, 0.3, 7, 9) // Anaxagoras
  rayed(60.9, -8.9, 4.0, 0.25, 7, 6) // Langrenus

  for (let idx = 0; idx < alb.length; idx++) alb[idx] = clamp(alb[idx], 0.12, 1)
  TEX = { alb, hgt }
  return TEX
}

function bilinear(m: Float32Array, fx: number, fy: number): number {
  const x0 = Math.floor(fx)
  const y0 = Math.floor(fy)
  const tx = fx - x0
  const ty = fy - y0
  const xa = x0 & TEX_MASK
  const xb = (x0 + 1) & TEX_MASK
  const ya = y0 < 0 ? 0 : y0 > TEX_H - 1 ? TEX_H - 1 : y0
  const yb = y0 + 1 < 0 ? 0 : y0 + 1 > TEX_H - 1 ? TEX_H - 1 : y0 + 1
  const a = m[ya * TEX_W + xa]
  const b = m[ya * TEX_W + xb]
  const c = m[yb * TEX_W + xa]
  const d = m[yb * TEX_W + xb]
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty
}

/** Datos reales del render, para la línea de telemetría del hero (cero re-renders de React). */
export const skyStats = { cols: 0, rows: 0, glyphs: 0, stars: 0, cost: 0, reduced: false }

interface Star {
  x: number // px; nace en un cielo de 3·H de alto y envuelve al bajar
  y: number
  depth: 0 | 1 | 2
  opacity: number
  drift: number // px/s hacia la derecha
  twSpeed: number // rad/s
  twPhase: number
  parallax: number // fracción del scroll que acompaña
  warm: boolean
}

const DEPTH_OPACITY = [0.28, 0.5, 0.75]
const DEPTH_PARALLAX = [0.08, 0.2, 0.42]

/** Mismo reparto del StarField anterior: 3 profundidades (55 / 30 / 15 %), menos estrellas en móvil, semilla fija. */
function buildStars(W: number, H: number): Star[] {
  const mobile = W < 768
  const count = Math.min(Math.floor((W * H) / (mobile ? 9000 : 4200)), mobile ? 110 : 340)
  const rnd = mulberry32(0x57a2f1)
  const out: Star[] = []
  for (let i = 0; i < count; i++) {
    const k = rnd()
    const depth: 0 | 1 | 2 = k < 0.55 ? 0 : k < 0.85 ? 1 : 2
    out.push({
      x: rnd() * W,
      y: rnd() * H * 3,
      depth,
      opacity: DEPTH_OPACITY[depth] + rnd() * 0.22,
      drift: (rnd() * 0.05 + 0.01) * (depth + 1) * 60,
      twSpeed: (rnd() * 0.022 + 0.004) * 60,
      twPhase: rnd() * Math.PI * 2,
      parallax: DEPTH_PARALLAX[depth],
      warm: rnd() < 0.12,
    })
  }
  return out
}

interface Meteor {
  x: number
  y: number
  vx: number
  vy: number
  len: number
  life: number
  maxLife: number
}

/* =========================================================
   Máscara de documento (dónde cede el cielo bajo el contenido)
   ========================================================= */
const MASK_CELL = 5 // px por celda de la máscara
const TEXT_PAD = 3 // px de respiro alrededor de cada línea de texto
/** Fracción de tinta que conserva la luna dentro de una tarjeta (vidrio delante). */
const CARD_KEEP = 97 // 38 % de 255
const SHAPE_SEL = 'main .glass-card, main .mission-patch, main .hud-bracket'
const TEXT_SEL =
  'main h1, main h2, main h3, main p, main dt, main dd, main li, main a, main button, main strong, main b, main .skill-orbit, main .mission-badge, main .text-orbital, main .flight-role, .nav-helmet a, .section-counter'
/** Piezas fijas al viewport (no al documento): se comprueban por cuadro, en coordenadas de pantalla. */
const FIXED_SEL = '.nav-helmet, .section-counter'

interface Mask {
  gw: number
  gh: number
  data: Uint8Array
  tmp: Uint16Array
}

/** Radios reales de las cuatro esquinas (elípticos si el CSS lo pide), en px. */
function cornerRadii(el: HTMLElement, w: number, h: number): number[] {
  const cs = getComputedStyle(el)
  const maxR = Math.min(w, h) / 2
  const px = (s: string, basis: number): number => {
    const m = /([\d.]+)(px|%)?/.exec(s)
    if (!m) return 0
    const v = parseFloat(m[1])
    return m[2] === '%' ? (v / 100) * basis : v
  }
  const corner = (s: string): [number, number] => {
    const a = s.split('/')[0].trim().split(/\s+/)
    const rx = px(a[0] || '0', w)
    const ry = px(a[1] || a[0] || '0', h)
    return [Math.min(maxR, rx), Math.min(maxR, ry)]
  }
  const tl = corner(cs.borderTopLeftRadius)
  const tr = corner(cs.borderTopRightRadius)
  const br = corner(cs.borderBottomRightRadius)
  const bl = corner(cs.borderBottomLeftRadius)
  return [tl[0], tl[1], tr[0], tr[1], br[0], br[1], bl[0], bl[1]]
}

/** Marca con `v` las celdas cuyo centro cae dentro del rectángulo redondeado (esquinas incluidas). */
function fillRounded(data: Uint8Array, gw: number, gh: number, l: number, t: number, w: number, h: number, c: number[], v: number): void {
  const b = t + h
  const r = l + w
  const j0 = Math.max(0, Math.floor(t / MASK_CELL))
  const j1 = Math.min(gh - 1, Math.floor(b / MASK_CELL))
  for (let j = j0; j <= j1; j++) {
    const y = (j + 0.5) * MASK_CELL
    if (y < t || y > b) continue
    let xl = l
    let xr = r
    if (c[1] > 0 && y < t + c[1]) {
      const q = 1 - ((t + c[1] - y) * (t + c[1] - y)) / (c[1] * c[1])
      xl = l + c[0] - (q > 0 ? c[0] * Math.sqrt(q) : 0)
    } else if (c[7] > 0 && y > b - c[7]) {
      const q = 1 - ((y - (b - c[7])) * (y - (b - c[7]))) / (c[7] * c[7])
      xl = l + c[6] - (q > 0 ? c[6] * Math.sqrt(q) : 0)
    }
    if (c[3] > 0 && y < t + c[3]) {
      const q = 1 - ((t + c[3] - y) * (t + c[3] - y)) / (c[3] * c[3])
      xr = r - c[2] + (q > 0 ? c[2] * Math.sqrt(q) : 0)
    } else if (c[5] > 0 && y > b - c[5]) {
      const q = 1 - ((y - (b - c[5])) * (y - (b - c[5]))) / (c[5] * c[5])
      xr = r - c[4] + (q > 0 ? c[4] * Math.sqrt(q) : 0)
    }
    if (xr <= xl) continue
    const x0 = Math.max(0, Math.ceil((xl - MASK_CELL * 0.5) / MASK_CELL))
    const x1 = Math.min(gw - 1, Math.floor((xr - MASK_CELL * 0.5) / MASK_CELL))
    for (let x = x0; x <= x1; x++) {
      const idx = j * gw + x
      if (data[idx] > v) data[idx] = v
    }
  }
}

export default function AsciiSky() {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    let reduced = motionQuery.matches
    let paused = !getEffectsPreferences().motion
    let sceneTime = 0, sceneOffset = 0, lastNext = -Infinity, wasDynamic = false
    const requested = new URLSearchParams(window.location.search).get('sky')
    let forcedScene = (['moon','eye','mouth','invocation','hades'].includes(requested || '') ? requested : null) as SkyScene | null

    let W = 0
    let H = 0
    let dpr = 1
    let fontPx = 11.5
    let boost = 0 // px extra de celda si el equipo no da abasto
    let cw = 7
    let ch = 13
    let cols = 0
    let rows = 0
    let aw = 8 // celda del atlas en px de dispositivo
    let ah = 16
    let awD = 8 // la misma celda en px CSS
    let ahD = 16
    let colX = new Int32Array(0)
    let rowY = new Int32Array(0)
    let colGx = new Int32Array(0) // columna de máscara de cada columna lunar
    let moonX = 0
    let moonY = 0
    let moonR = 0
    let moonBase = 1
    let mChar = new Uint8Array(0)
    let mAlpha = new Uint8Array(0)
    let baseChar = new Uint8Array(0), baseAlpha = new Uint8Array(0), mTint = new Uint8Array(0)
    let mR0 = 0
    let mR1 = 0
    let mC0 = 0
    let mC1 = 0
    let stars: Star[] = []
    const meteors: Meteor[] = []
    let bloom: HTMLCanvasElement | null = null
    let atlas: HTMLCanvasElement | null = null
    let atlasWarm: HTMLCanvasElement | null = null
    let atlasCool: HTMLCanvasElement | null = null
    let ink: Ink = INK.dark
    let inkBoost = 1
    let scrollY = 0
    let scrolledAway = false
    let mask: Mask | null = null
    let maskBuiltAt = -1
    const fixedRects: number[] = []
    let maskPending = 0
    let maskIdle = 0
    let shadeDirty = true
    let cleanDirty = true // el disco limpio (sin máscara) hay que repintarlo
    let layerStamp = -1 // máscara con la que se pintó la capa recortada
    let layerScroll = -1 // scroll con el que se pintó la capa recortada
    let maskStamp = 0
    let rowMin = new Uint8Array(0) // mínimo de la máscara por fila, en las columnas de la luna
    let moonClean: HTMLCanvasElement | null = null
    let moonLayer: HTMLCanvasElement | null = null

    let raf = 0
    let last = 0
    let lastDraw = 0
    let frame = 0
    let costAcc = 0
    let costN = 0
    const skyHades = createSkyHades(() => { shadeDirty = true; redrawIfStatic() })
    const ptr = { x: 0, y: 0, tx: 0, ty: 0 }

    function layout() {
      W = window.innerWidth
      H = window.innerHeight
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas!.width = Math.round(W * dpr)
      canvas!.height = Math.round(H * dpr)

      const narrow = W < 760
      // Rejilla fina: letras pequeñas → más caracteres en la luna y las estrellas → más detalle.
      fontPx = (narrow ? clamp(W / 52, 7, 8.5) : 8.5) + boost
      ctx!.font = `${fontPx}px ${FONT_STACK}`
      cw = ctx!.measureText('M').width || fontPx * 0.6
      ch = fontPx * 1.18
      cols = Math.ceil(W / cw)
      rows = Math.ceil(H / ch)
      aw = Math.ceil(cw * dpr)
      ah = Math.ceil(ch * dpr)
      awD = aw / dpr
      ahD = ah / dpr
      colX = new Int32Array(cols + 1)
      rowY = new Int32Array(rows + 1)
      for (let c = 0; c <= cols; c++) colX[c] = Math.round(c * cw)
      for (let r = 0; r <= rows; r++) rowY[r] = Math.round(r * ch)

      atlas = makeAtlas(ink.moon)
      atlasWarm = makeAtlas(ink.warm)
      atlasCool = makeAtlas(ink.star)
      shadeDirty = true
      placeArt()
      stars = buildStars(W, H)
      bloom = makeBloom(dpr, ink.star)
      skyStats.cols = cols
      skyStats.rows = rows
      mask = buildMask()
    }

    /** Atlas de sprites: 10 caracteres × 24 opacidades, ya coloreados con la tinta del tema. */
    function makeAtlas(rgb: string): HTMLCanvasElement {
      const c = document.createElement('canvas')
      c.width = BUCKETS * aw
      c.height = RAMP.length * ah
      const g = c.getContext('2d')
      if (!g) return c
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.font = `${fontPx}px ${FONT_STACK}`
      g.textAlign = 'left'
      g.textBaseline = 'middle'
      g.fillStyle = `rgb(${rgb})`
      for (let i = 1; i < RAMP.length; i++) {
        const gw = Math.round(g.measureText(RAMP[i]).width * dpr)
        const off = Math.round((aw - gw) / 2)
        for (let b = 0; b < BUCKETS; b++) {
          g.globalAlpha = (b + 0.6) / BUCKETS
          g.fillText(RAMP[i], (b * aw + off) / dpr, (i * ah + ah / 2) / dpr)
        }
      }
      return c
    }

    /** Halo de las estrellas cercanas: se pinta una vez y se reutiliza con drawImage. */
    function makeBloom(d: number, star: string): HTMLCanvasElement {
      const size = Math.round(24 * d)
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

    /** Tinta que la luna no puede pisar: textos del hero + piezas fijas de la esquina inferior derecha. */
    const HERO_INK =
      '#hero .hero-badge, #hero h1, #hero p, #hero .font-mono, #hero a, #hero .hero-scroll, .section-counter'
    const ART_GAP = 16 // px de respiro entre el disco lunar y cualquier texto
    const NAV_H = 81 // alto del encabezado fijo + respiro

    /** Rectángulos del texto del hero (por línea), en px de documento con scroll 0. */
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

    /** ¿El disco cabe ahí sin tocar la tinta? */
    function artFits(radius: number, cx: number, cy: number, inkRects: number[][]): boolean {
      const rad = radius + ART_GAP
      for (const [l, t, r, b] of inkRects) {
        const dx = Math.max(l - cx, 0, cx - r)
        const dy = Math.max(t - cy, 0, cy - b)
        if (dx * dx + dy * dy < rad * rad) return false
      }
      return true
    }

    const OFFS: number[][] = [
      [0, 0],
      [0, -1],
      [0, 1],
      [-1, 0],
      [-1, -1],
      [-1, 1],
    ]

    /**
     * Luna en el hueco libre a la derecha del nombre. Busca, del disco mayor al menor, la primera
     * posición que no toca la tinta del hero, lo más cerca posible del borde derecho y a la altura
     * del nombre. Si ningún tamaño cabe, no se dibuja (quedan las estrellas).
     */
    function placeArt() {
      const narrow = W < 760
      const inkRects = heroInk()
      let found = false
      if (narrow) {
        // Móvil: disco gigante lateral, parcialmente fuera de pantalla. La máscara de
        // texto y tarjetas mantiene la lectura sin reservar una fila para la ilustración.
        const radius = Math.min(Math.max(210, W * .68), H * .43)
        setArt(radius, W * .88, Math.max(NAV_H + radius * .88, H * .41))
        found = true
        moonBase = .8
      } else {
        moonBase = 1
        const maxR = Math.min(H * 0.28, W * 0.16)
        const minR = Math.min(maxR, 84)
        const margin = clamp(W * 0.045, 28, 64)
        const name = document.querySelector<HTMLElement>('#hero h1')
        const nr = name ? name.getBoundingClientRect() : null
        const anchor = nr ? nr.top + nr.height / 2 : H * 0.42
        for (let radius = maxR; radius >= minR && !found; radius -= 4) {
          for (let s = 0; s <= 12 && !found; s += 2) {
            for (const [ox, oy] of OFFS) {
              const cx = clamp(W - margin - radius + ox * s * 16, radius + 16, W - radius - 12)
              const cy = clamp(anchor + oy * s * 16, NAV_H + radius + 12, H - radius - 12)
              if (artFits(radius, cx, cy, inkRects)) {
                setArt(radius, cx, cy)
                found = true
                break
              }
            }
          }
        }
      }
      if (!found) setArt(0, 0, 0)
    }

    function setArt(radius: number, cx: number, cy: number) {
      moonR = radius
      moonX = cx
      moonY = cy
      shadeDirty = true
      // Geometría del disco en el DOM (inspección / pruebas de solape): centro y radio en px CSS.
      canvas!.dataset.art = `${Math.round(moonX)},${Math.round(moonY)},${Math.round(moonR)}`
    }

    /** Reconstruye la máscara de documento (contenido, fuentes, alto). */
    function buildMask(): Mask {
      const docH = Math.max(document.documentElement.scrollHeight, window.innerHeight)
      const gw = Math.ceil(W / MASK_CELL) + 1
      const gh = Math.ceil(docH / MASK_CELL) + 1
      const n = gw * gh
      const data = mask && mask.gw === gw && mask.gh === gh ? mask.data : new Uint8Array(n)
      const tmp = mask && mask.gw === gw && mask.gh === gh ? mask.tmp : new Uint16Array(n)
      data.fill(255)
      const sy = window.scrollY
      maskBuiltAt = sy
      fixedRects.length = 0

      // 1) Líneas de texto (por línea real, no por bloque): el cielo se apaga justo detrás.
      const range = document.createRange()
      for (const el of document.querySelectorAll<HTMLElement>(TEXT_SEL)) {
        if (el.closest('[aria-hidden="true"]') && !el.closest('.telemetry')) continue
        const box = el.getBoundingClientRect()
        if (box.width < 1 || box.height < 1) continue
        const fixed = el.closest(FIXED_SEL) !== null
        range.selectNodeContents(el)
        for (const r of range.getClientRects()) {
          if (r.width < 1 || r.height < 1) continue
          if (fixed) {
            fixedRects.push(r.left - 4, r.top - 4, r.right + 4, r.bottom + 4)
            continue
          }
          const x0 = Math.max(0, Math.floor((r.left - TEXT_PAD) / MASK_CELL))
          const x1 = Math.min(gw - 1, Math.floor((r.right + TEXT_PAD) / MASK_CELL))
          const y0 = Math.max(0, Math.floor((r.top + sy - TEXT_PAD) / MASK_CELL))
          const y1 = Math.min(gh - 1, Math.floor((r.bottom + sy + TEXT_PAD) / MASK_CELL))
          for (let y = y0; y <= y1; y++) data.fill(0, y * gw + x0, y * gw + x1 + 1)
        }
      }

      // 2) Tarjetas: su forma real (border-radius) marca la zona de vidrio.
      for (const el of document.querySelectorAll<HTMLElement>(SHAPE_SEL)) {
        if (el.dataset.shattered) continue
        const r = el.getBoundingClientRect()
        if (r.width < 4 || r.height < 4) continue
        fillRounded(data, gw, gh, r.left, r.top + sy, r.width, r.height, cornerRadii(el, r.width, r.height), CARD_KEEP)
      }

      // 3) Desenfoque de una celda, solo hacia afuera: el borde interior de cada recorte queda
      //    exacto y afuera hay 5 px de transición (nada de rectángulos ni zonas muertas).
      for (let y = 0; y < gh; y++) {
        const o = y * gw
        for (let x = 0; x < gw; x++) {
          tmp[o + x] = data[o + Math.max(0, x - 1)] + data[o + x] + data[o + Math.min(gw - 1, x + 1)]
        }
      }
      for (let y = 0; y < gh; y++) {
        const ya = Math.max(0, y - 1) * gw
        const yb = Math.min(gh - 1, y + 1) * gw
        const yo = y * gw
        for (let x = 0; x < gw; x++) {
          const v = (tmp[ya + x] + tmp[yo + x] + tmp[yb + x]) / 9
          const idx = yo + x
          if (v < data[idx]) data[idx] = v
        }
      }
      // 4) Mínimo por fila del documento en las columnas que ocupa la luna: leyendo una de cada dos
      //    filas se sabe si algo tapa el disco en esta posición de scroll.
      const gx0 = Math.max(0, Math.floor((moonX - moonR) / MASK_CELL))
      const gx1 = Math.min(gw - 1, Math.ceil((moonX + moonR) / MASK_CELL))
      if (rowMin.length !== gh) rowMin = new Uint8Array(gh)
      for (let y = 0; y < gh; y++) {
        let m = 255
        const o = y * gw
        for (let x = gx0; x <= gx1; x++) {
          if (data[o + x] < m) m = data[o + x]
        }
        rowMin[y] = m
      }
      maskStamp++
      return { gw, gh, data, tmp }
    }

    function scheduleMask() {
      if (maskPending) return
      maskPending = requestAnimationFrame(() => {
        maskPending = 0
        if (window.scrollY === 0) placeArt()
        mask = buildMask()
        redrawIfStatic()
      })
    }

    function updateScroll() {
      scrollY = window.scrollY
    }

    /** Ilumina la luna en su retícula de celdas (carácter + opacidad por celda). */
    function shadeMoon(t: number) {
      if (moonR <= 0) return
      const tex = moonTexture()
      const alb = tex.alb
      const hgt = tex.hgt
      const r0 = Math.max(0, Math.floor((moonY - moonR) / ch))
      const r1 = Math.min(rows, Math.ceil((moonY + moonR) / ch))
      const c0 = Math.max(0, Math.floor((moonX - moonR) / cw))
      const c1 = Math.min(cols, Math.ceil((moonX + moonR) / cw))
      const wrow = c1 - c0
      mR0 = r0
      mR1 = r1
      mC0 = c0
      mC1 = c1
      if (mChar.length !== wrow * (r1 - r0)) {
        mChar = new Uint8Array(wrow * (r1 - r0))
        mAlpha = new Uint8Array(mChar.length)
      }
      mChar.fill(0); mAlpha.fill(0)
      if (baseChar.length !== mChar.length) {
        baseChar = new Uint8Array(mChar.length); baseAlpha = new Uint8Array(mChar.length); mTint = new Uint8Array(mChar.length)
      }
      colGx = new Int32Array(wrow)
      for (let col = 0; col < wrow; col++) colGx[col] = ((colX[c0 + col] + cw * 0.5) / MASK_CELL) | 0

      const lam = LIB_AMP * Math.sin(t * LIB_RATE)
      const cl = Math.cos(lam)
      const sl = Math.sin(lam)
      const ct = Math.cos(TILT)
      const st = Math.sin(TILT)
      const invE = TEX_W / (4 * Math.PI) // 1 / (2·Δ·cos(lat)) con Δ = paso en longitud
      const invN = TEX_H / (2 * Math.PI)
      let glyphs = 0

      for (let row = r0; row < r1; row++) {
        const ny = (rowY[row] + ch * 0.5 - moonY) / moonR
        const kRow = (row - r0) * wrow
        for (let col = 0; col < wrow; col++) {
          const nx = (colX[c0 + col] + cw * 0.5 - moonX) / moonR
          const d2 = nx * nx + ny * ny
          if (d2 > 1) continue
          const k = kRow + col
          const nz = Math.sqrt(1 - d2)

          // Punto de la esfera en coords de vista (y hacia arriba), girado por la libración y la inclinación.
          const x1 = nx * cl + nz * sl
          const z1 = -nx * sl + nz * cl
          const py = -ny
          const qy = py * ct - z1 * st
          const qz = py * st + z1 * ct
          const qx = x1
          const lat = Math.asin(qy < -1 ? -1 : qy > 1 ? 1 : qy)
          const lon = Math.atan2(qx, qz)
          const fx = (lon / Math.PI + 1) * 0.5 * TEX_W - 0.5
          const fy = TEX_H * 0.5 - 0.5 - (lat / (Math.PI / 2)) * TEX_H * 0.5
          const cosLat = Math.sqrt(Math.max(1e-6, qx * qx + qz * qz))

          const hC = bilinear(hgt, fx, fy)
          const hE = (bilinear(hgt, fx + 1, fy) - bilinear(hgt, fx - 1, fy)) * invE / cosLat
          const hN = (bilinear(hgt, fx, fy - 1) - bilinear(hgt, fx, fy + 1)) * invN
          const kE = RELIEF * hE / cosLat
          const kN = RELIEF * hN
          const nX = qx - (kE * qz - kN * ((qx * qy) / cosLat))
          const nY = qy - kN * cosLat
          const nZ = qz - (kE * -qx - kN * ((qz * qy) / cosLat))
          const inv = 1 / Math.sqrt(nX * nX + nY * nY + nZ * nZ)
          const ndl = (nX * L[0] + nY * L[1] + nZ * L[2]) * inv

          if (ndl <= 0.012) {
            // Lado oscuro: puntos tenues que dibujan la esfera completa y el limbo.
            const edge = d2 > 0.9
            if (!edge && (row + col) % 2 !== 0) { mChar[k] = 0; mAlpha[k] = 0; continue }
            mChar[k] = G_DOT
            mAlpha[k] = Math.round((edge ? 0.3 : 0.1) * 255 * moonBase)
            glyphs++
            continue
          }

          const a = bilinear(alb, fx, fy)
          let b = Math.pow(ndl, 0.85) * (0.3 + 0.78 * a) * (0.75 + 0.25 * nz) * 1.2
          if (b > 1) b = 1
          mChar[k] = Math.max(1, Math.min(9, Math.round(Math.pow(b, 0.55) * 9)))
          mAlpha[k] = Math.round((0.25 + 0.75 * Math.sqrt(b)) * 255 * moonBase)
          glyphs++
        }
      }
      baseChar.set(mChar); baseAlpha.set(mAlpha)
      skyStats.glyphs = glyphs
      cleanDirty = true
      layerScroll = -2
    }

    function shadeScene(t: number) {
      if (moonR <= 0) return
      const state = reduced ? { ...skySceneAt(0), kind: 'moon' as SkyScene, from: 'moon' as SkyScene, mix: 1 } :
        forcedScene ? { ...skySceneAt(t), kind: forcedScene, from: forcedScene, mix: 1, localTime: t } : skySceneAt(t + sceneOffset)
      if (canvas!.dataset.scene !== state.kind) canvas!.dataset.scene = state.kind
      canvas!.dataset.sceneMix = state.mix.toFixed(2)
      const dynamic = state.kind !== 'moon' || (state.mix < 1 && state.from !== 'moon')
      if (!dynamic) {
        if (wasDynamic && baseChar.length === mChar.length) {
          mChar.set(baseChar); mAlpha.set(baseAlpha); mTint.fill(0); cleanDirty = true; layerScroll = -2
        }
        wasDynamic = false; return
      }
      wasDynamic = true; mTint.fill(0)
      const pose = eyePose(state.localTime, ptr.x, ptr.y)
      canvas!.dataset.blink = pose.opening.toFixed(3)
      const previousDuration = SCENE_SEQUENCE[(state.index - 1 + SCENE_SEQUENCE.length) % SCENE_SEQUENCE.length].duration
      const wrow = mC1 - mC0
      for (let row = mR0; row < mR1; row++) for (let col = 0; col < wrow; col++) {
        const k = (row - mR0) * wrow + col
        const x = (colX[mC0 + col] + cw * .5 - moonX) / moonR
        const y = (rowY[row] + ch * .5 - moonY) / moonR
        if (x * x + y * y > 1) { mChar[k] = 0; mAlpha[k] = 0; continue }
        const moon = baseChar[k] / 9 * baseAlpha[k] / Math.max(1, 255 * moonBase)
        const sample = (kind: SkyScene, time: number) => kind === 'moon' ? moon : kind === 'hades' ?
          skyHades.ready ? Math.max(moon * .12, skyHades.sample(x, y, time, state.cycle)) : moon :
          sampleSkyShape(kind, x, y, time, ptr.x, ptr.y)
        const value = (1 - state.mix) * sample(state.from, state.localTime + previousDuration) + state.mix * sample(state.kind, state.localTime)
        mChar[k] = value < .035 ? 0 : Math.max(1, Math.min(9, Math.round(Math.pow(value, .65) * 9)))
        mAlpha[k] = Math.round(Math.pow(Math.min(1, Math.max(0, value)), .55) * 255 * moonBase)
        if (state.kind === 'invocation') mTint[k] = x * x + y * y < .64 ? 1 : 2
        else if (state.kind === 'eye' && Math.hypot(x - pose.x, y - pose.y) < .33) mTint[k] = 2
        else if ((row + col) % 9 === 0) mTint[k] = 1
      }
      cleanDirty = true; layerScroll = -2
    }

    /** Rectángulo (px CSS) del lienzo donde vive el disco, con una celda de margen. */
    function layerRect(): [number, number, number, number] {
      const x = Math.floor(moonX - moonR - cw - 2)
      const y = Math.floor(moonY - moonR - ch - 2)
      return [x, y, Math.ceil(2 * (moonR + cw) + 6), Math.ceil(2 * (moonR + ch) + 6)]
    }

    function ensureLayer(c: HTMLCanvasElement | null): HTMLCanvasElement {
      const lw = layerRect()[2]
      const lh = layerRect()[3]
      const w = Math.round(lw * dpr)
      const h = Math.round(lh * dpr)
      if (c && c.width === w && c.height === h) return c
      const n = document.createElement('canvas')
      n.width = w
      n.height = h
      return n
    }

    /** Pinta el disco, con o sin máscara, en un lienzo propio: en pantalla es una sola copia por cuadro. */
    function renderMoon(target: HTMLCanvasElement, mk: Mask | null): void {
      const g = target.getContext('2d')
      if (!g || !atlas) return
      const rect = layerRect()
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.clearRect(0, 0, target.width, target.height)
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      const data = mk ? mk.data : null
      const gw = mk ? mk.gw : 0
      const gh = mk ? mk.gh : 0
      const wrow = mC1 - mC0
      for (let row = mR0; row < mR1; row++) {
        let rowOff = 0
        if (data) {
          const gy = ((rowY[row] + ch * 0.5 + scrollY) / MASK_CELL) | 0
          if (gy < 0 || gy >= gh) continue
          rowOff = gy * gw
        }
        const kRow = (row - mR0) * wrow
        const y = rowY[row] - rect[1]
        for (let col = 0; col < wrow; col++) {
          const k = kRow + col
          let v = mAlpha[k]
          if (v === 0) continue
          v = data ? ((v * data[rowOff + colGx[col]]) / 2712) | 0 : (v / 10.7) | 0
          if (v === 0) continue
          const sheet = mTint[k] === 1 ? atlasWarm! : mTint[k] === 2 ? atlasCool! : atlas!
          g.drawImage(sheet, v * aw, mChar[k] * ah, aw, ah, colX[mC0 + col] - rect[0], y, awD, ahD)
        }
      }
    }

    /** ¿Hay algo (tarjeta o texto) bajo el disco en esta posición de scroll? */
    function moonCovered(): boolean {
      const mk = mask
      if (!mk || moonR <= 0 || rowMin.length !== mk.gh) return false
      const from = Math.max(0, ((moonY - moonR + scrollY) / MASK_CELL) | 0)
      const to = Math.min(mk.gh - 1, ((moonY + moonR + scrollY) / MASK_CELL) | 0)
      for (let gy = from; gy <= to; gy += 2) {
        if (rowMin[gy] < 255) return true
      }
      return false
    }

    function drawMoon(): void {
      if (moonR <= 0 || !atlas) return
      const rect = layerRect()
      const dw = Math.round(rect[2] * dpr)
      const dh = Math.round(rect[3] * dpr)
      if (!moonCovered()) {
        // Nada tapa el disco: se copia tal cual.
        if (cleanDirty || !moonClean) {
          moonClean = ensureLayer(moonClean)
          renderMoon(moonClean, null)
          cleanDirty = false
        }
        ctx!.drawImage(moonClean!, 0, 0, dw, dh, rect[0], rect[1], rect[2], rect[3])
        return
      }
      // Algo lo tapa: se recorta glifo a glifo, y esa copia se reutiliza mientras no cambien el
      // scroll ni la máscara (parado, el recorte no cuesta nada).
      if (!moonLayer || layerStamp !== maskStamp || layerScroll !== scrollY) {
        moonLayer = ensureLayer(moonLayer)
        renderMoon(moonLayer, mask)
        layerStamp = maskStamp
        layerScroll = scrollY
      }
      ctx!.drawImage(moonLayer!, 0, 0, dw, dh, rect[0], rect[1], rect[2], rect[3])
    }

    function hitFixed(x: number, y: number): boolean {
      for (let i = 0; i < fixedRects.length; i += 4) {
        if (x >= fixedRects[i] && x <= fixedRects[i + 2] && y >= fixedRects[i + 1] && y <= fixedRects[i + 3]) return true
      }
      return false
    }

    function drawStars(t: number, dt: number): void {
      if (!atlas) return
      const main = atlas
      const warm = atlasWarm
      const mk = mask
      const data = mk ? mk.data : null
      const gw = mk ? mk.gw : 0
      const gh = mk ? mk.gh : 0
      const wrapH = H * 3
      const exR2 = moonR > 0 ? (moonR + 10) * (moonR + 10) : 0
      const canBloom = W >= 768 && bloom !== null
      let drawn = 0
      for (const s of stars) {
        const pf = s.parallax
        const raw = s.y - scrollY * pf - ptr.y * pf * 42
        const wy = ((raw % wrapH) + wrapH) % wrapH - H
        if (wy < -14 || wy > H + 14) continue
        if (!reduced) {
          s.x += s.drift * dt
          if (s.x > W + 6) s.x = -6
        }
        const px = Math.round(s.x - ptr.x * pf * 42)
        if (px < -6 || px > W + 6) continue
        if (exR2 > 0) {
          const dx = px - moonX
          const dy = wy - moonY
          if (dx * dx + dy * dy < exR2) continue // el disco lunar tapa la estrella
        }
        if (hitFixed(px, wy)) continue
        let keep = 1
        if (data) {
          const gy = ((wy + scrollY) / MASK_CELL) | 0
          if (gy >= 0 && gy < gh) {
            const v = data[gy * gw + ((px / MASK_CELL) | 0)]
            keep = v <= CARD_KEEP ? v * 0.0062 : 0.6 + (v - CARD_KEEP) * 0.0025
          }
        }
        if (keep < 0.04) continue
        const tw = reduced ? 0.85 : 0.58 + 0.42 * Math.sin(t * s.twSpeed + s.twPhase)
        const bright = s.opacity * tw
        let gi = G_DOT
        if (s.depth === 2) gi = bright > 0.86 ? G_HASH : bright > 0.66 ? G_STAR : G_PLUS
        else if (s.depth === 1 && bright > 0.62) gi = G_PLUS
        const a = bright * keep * inkBoost
        const sheet = s.warm ? warm : main
        if (s.depth === 2 && canBloom && a > 0.5) {
          ctx!.globalAlpha = Math.min(1, a * 0.9)
          ctx!.drawImage(bloom!, px - 12, Math.round(wy) - 12, 24, 24)
        }
        const bucket = (a * BUCKETS) | 0
        if (bucket > 0) {
          ctx!.drawImage(sheet!, bucket * aw, gi * ah, aw, ah, px, Math.round(wy), awD, ahD)
          drawn++
        }
      }
      ctx!.globalAlpha = 1
      skyStats.stars = drawn
    }

    function drawMeteors(dt: number): void {
      if (!atlas) return
      const mk = mask
      const data = mk ? mk.data : null
      const gw = mk ? mk.gw : 0
      const gh = mk ? mk.gh : 0
      if (!reduced && Math.random() < 0.007 && meteors.length < 2) {
        const fromLeft = Math.random() > 0.35
        const speed = 260 + Math.random() * 260
        const angle = (Math.random() * 12 + 22) * D2R
        meteors.push({
          x: fromLeft ? -60 : Math.random() * W,
          y: Math.random() * H * 0.55,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          len: 90 + Math.random() * 130,
          life: 0,
          maxLife: (70 + Math.random() * 40) / 60,
        })
      }
      const step = cw * 1.05
      for (let i = meteors.length - 1; i >= 0; i--) {
        const m = meteors[i]
        m.x += m.vx * dt
        m.y += m.vy * dt
        m.life += dt
        if (m.life > m.maxLife || m.x > W + 200 || m.y > H + 200) {
          meteors.splice(i, 1)
          continue
        }
        const fade = 1 - m.life / m.maxLife
        const mag = Math.hypot(m.vx, m.vy)
        const nx = m.vx / mag
        const ny = m.vy / mag
        const n = Math.floor(m.len / step)
        for (let k = 0; k <= n; k++) {
          const sx = Math.round(m.x - nx * k * step)
          const sy = Math.round(m.y - ny * k * step)
          if (sx < 0 || sx > W || sy < 0 || sy > H) continue
          let keep = 1
          if (data) {
            const gy = ((sy + scrollY) / MASK_CELL) | 0
            if (gy >= 0 && gy < gh) keep = data[gy * gw + ((sx / MASK_CELL) | 0)] / 255
          }
          if (keep < 0.2) continue
          const a = fade * Math.pow(1 - k / (n + 1), 1.2) * keep
          const gi = k === 0 ? G_STAR : k < 3 ? G_PLUS : a > 0.3 ? G_DASH : G_DOT
          const bucket = (a * BUCKETS) | 0
          if (bucket > 0) ctx!.drawImage(atlas!, bucket * aw, gi * ah, aw, ah, sx, sy, awD, ahD)
        }
      }
    }

    function draw(now: number) {
      const started = performance.now()
      const dt = lastDraw ? Math.min(0.1, (now - lastDraw) / 1000) : 0.05
      lastDraw = now
      if (!reduced && !paused && !document.hidden) sceneTime += dt
      const t = reduced ? 0 : sceneTime
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx!.clearRect(0, 0, W, H)

      frame++
      if (shadeDirty || frame % SHADE_EVERY === 0) {
        shadeMoon(t)
        shadeDirty = false
      }
      // Parallax de puntero (suavizado igual al del StarField anterior).
      const k = reduced ? 0 : 1 - Math.pow(0.955, dt * 60)
      ptr.x += (ptr.tx - ptr.x) * k
      ptr.y += (ptr.ty - ptr.y) * k
      shadeScene(t)
      drawStars(t, paused ? 0 : dt)
      drawMoon()
      drawMeteors(paused ? 0 : dt)

      // Resolución adaptativa: si un cuadro cuesta más de ~11 ms, celdas más grandes.
      if (!reduced) {
        const cost = performance.now() - started
        skyStats.cost = cost
        costAcc += cost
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
      if (reduced || paused || document.hidden) {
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
      // Al parar el scroll se re-mide lo que acaba de revelarse (entra en su posición final), como
      // mucho una vez por cada media pantalla desplazada.
      window.clearTimeout(maskIdle)
      maskIdle = window.setTimeout(() => {
        if (Math.abs(window.scrollY - maskBuiltAt) >= H * 0.5) scheduleMask()
      }, 180)
    }
    const onPointer = (e: PointerEvent) => {
      ptr.tx = (e.clientX / W - 0.5) * 2
      ptr.ty = (e.clientY / H - 0.5) * 2
    }
    // Tema: en `lunar` la tinta pasa a violeta profundo para que el cielo siga legible sobre fondo claro.
    const onTheme = () => {
      ink = document.body.classList.contains('lunar') ? INK.lunar : INK.dark
      inkBoost = ink === INK.lunar ? 1.5 : 1
      atlas = makeAtlas(ink.moon)
      atlasWarm = makeAtlas(ink.warm)
      atlasCool = makeAtlas(ink.star)
      bloom = makeBloom(dpr, ink.star)
      cleanDirty = true
      layerScroll = -2
      redrawIfStatic()
    }
    const themeObserver = new MutationObserver(onTheme)
    themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] })

    const onEffects = () => { paused = !getEffectsPreferences().motion; lastDraw = 0; start() }
    const onNext = () => {
      if (reduced || performance.now() - lastNext < 1500) return
      lastNext = performance.now(); forcedScene = null
      sceneOffset = nextSkyTime(sceneTime + sceneOffset) - sceneTime
      if (paused) { sceneTime += 2.3; redrawIfStatic() }
    }
    const onVisibility = () => start()
    const onMotion = () => {
      reduced = motionQuery.matches
      start()
    }

    ink = document.body.classList.contains('lunar') ? INK.lunar : INK.dark
    inkBoost = ink === INK.lunar ? 1.5 : 1
    layout()
    updateScroll()
    start()

    // Fuentes y teletipo del titular cambian la tinta unos segundos después de cargar: se re-mide al asentarse.
    const settle = window.setTimeout(scheduleMask, 2800)
    document.fonts?.ready.then(scheduleMask).catch(() => {})
    // El alto del documento cambia al cargar fuentes o abrir el menú: rehace la máscara.
    const ro = new ResizeObserver(scheduleMask)
    ro.observe(document.body)
    // El fade-in del hero desplaza el texto unos px durante ~1,5 s: se re-mide al terminar.
    let animT = 0
    const onAnimEnd = () => {
      window.clearTimeout(animT)
      animT = window.setTimeout(scheduleMask, 250)
    }

    window.addEventListener(CRYSTAL_CHANGE_EVENT, scheduleMask)
    window.addEventListener(EFFECTS_EVENT, onEffects)
    window.addEventListener(SKY_NEXT_EVENT, onNext)
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('pointermove', onPointer, { passive: true })
    document.addEventListener('animationend', onAnimEnd)
    document.addEventListener('visibilitychange', onVisibility)
    motionQuery.addEventListener('change', onMotion)

    return () => {
      window.clearTimeout(settle)
      window.clearTimeout(maskIdle)
      window.clearTimeout(animT)
      skyHades.destroy()
      themeObserver.disconnect()
      ro.disconnect()
      cancelAnimationFrame(raf)
      cancelAnimationFrame(pendingStatic)
      cancelAnimationFrame(maskPending)
      window.removeEventListener(CRYSTAL_CHANGE_EVENT, scheduleMask)
      window.removeEventListener(EFFECTS_EVENT, onEffects)
      window.removeEventListener(SKY_NEXT_EVENT, onNext)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('pointermove', onPointer)
      document.removeEventListener('animationend', onAnimEnd)
      document.removeEventListener('visibilitychange', onVisibility)
      motionQuery.removeEventListener('change', onMotion)
    }
  }, [])

  // Capas de atmósfera, de atrás hacia delante (el glow vive en App, detrás del canvas).
  // Sin retícula: el cielo es solo luna, estrellas y meteoros.
  return (
    <>
      <canvas ref={ref} className="sky" aria-hidden="true" />
      <div className="atmo atmo-veil" aria-hidden="true" />
      <div className="atmo atmo-vignette" aria-hidden="true" />
    </>
  )
}
