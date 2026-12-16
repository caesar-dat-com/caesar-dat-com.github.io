import { useSyncExternalStore } from 'react'
import { beatHaptic } from './haptics'
import { getEffectsPreferences } from './effectsPreferences'
import trackUrl from '../assets/audio/hades-theme.mp3'

/**
 * Ritmo del sitio a partir de la CANCIÓN del portfolio (nunca del micrófono).
 *
 * `<audio loop>` → MediaElementSource → AnalyserNode (FFT 2048) → altavoces.
 * Detección por energía de la banda grave (40-160 Hz, bins en dB → potencia lineal),
 * media móvil de ~1 s, umbral dinámico (energía > 1,4 × media) y refractario de 150 ms.
 * Publica lo mismo que la versión del micrófono (`--hades-audio-level` y `AUDIO_BEAT_EVENT`),
 * así que el loader, las tarjetas que se rompen y el resto de efectos siguen igual.
 */
export const AUDIO_BEAT_EVENT = 'hades:audio-beat'
type AudioState = { status: 'off' | 'requesting' | 'ready' | 'on' | 'error'; message: string }
let state: AudioState = { status: 'off', message: '' }
const listeners = new Set<() => void>()
const publish = (value: AudioState) => { state = value; listeners.forEach(listener => listener()) }

const BEAT = {
  fftSize: 2048,
  bandLowHz: 40,
  bandHighHz: 160,
  windowMs: 1000,
  thresholdRatio: 1.4,
  refractoryMs: 150,
  /** Piso de potencia lineal: en silencio la media es ~0 y cualquier ruido superaría 1,4×. */
  minEnergy: 1e-5,
  /** Ratio energía/media que equivale a intensidad 1 (medido en la canción: p50 ≈ 1,8, p90 ≈ 3,8). */
  fullRatio: 3,
  /** Desde aquí el golpe es «fuerte»: el que vibra. */
  strongIntensity: .55,
} as const
const HISTORY = 128

let generation = 0, frame = 0
/** Permite que un gesto confirme el arranque sin reiniciar el grafo. */
let confirmStarted: (() => void) | null = null
let element: HTMLAudioElement | null = null
let context: AudioContext | null = null
let source: MediaElementAudioSourceNode | null = null
let analyser: AnalyserNode | null = null
const motionAllowed = () => !matchMedia('(prefers-reduced-motion: reduce)').matches && getEffectsPreferences().motion

export function wantsAudioReactive() {
  try { return localStorage.getItem('hades-audio-enabled') !== 'false' } catch { return true }
}
function rememberAudio(enabled: boolean) { try { localStorage.setItem('hades-audio-enabled', String(enabled)) } catch { /* Current session still works. */ } }

/** El elemento y el grafo se crean una sola vez: un <audio> no se puede re-enchufar a otro contexto. */
function ensureGraph() {
  if (!element) {
    element = new Audio(trackUrl)
    element.loop = true
    element.preload = 'auto'
    element.autoplay = true
    element.setAttribute('playsinline', '')
    element.volume = .85
  }
  if (!context) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    context = new Ctx()
    source = context.createMediaElementSource(element)
    const node = context.createAnalyser()
    node.fftSize = BEAT.fftSize
    node.smoothingTimeConstant = .15
    source.connect(node)
    node.connect(context.destination) // La canción sí se oye: es la fuente del ritmo.
    analyser = node
  }
  return { media: element, audio: context, node: analyser! }
}

export function stopAudioReactive(disable = false) {
  if (disable) rememberAudio(false)
  generation++; cancelAnimationFrame(frame); frame = 0
  element?.pause()
  if (context && context.state === 'running') void context.suspend().catch(() => {})
  document.documentElement.style.removeProperty('--hades-audio-level')
  document.body.removeAttribute('data-audio-active')
  publish({ status: 'off', message: '' })
}

/** Arranca la canción; si el navegador exige un gesto, queda en `ready` esperando el primer toque. */
export async function startAudioReactive(automatic = false) {
  if (!automatic) rememberAudio(true)
  if (document.hidden || !motionAllowed()) return
  if (state.status === 'on' || state.status === 'requesting' || state.status === 'ready') return
  if (!window.AudioContext && !('webkitAudioContext' in window)) {
    publish({ status: 'error', message: 'Este navegador no puede reproducir el ritmo del sitio.' }); return
  }
  const request = ++generation
  publish({ status: 'requesting', message: 'Preparando la canción' })
  let media: HTMLAudioElement, audio: AudioContext, node: AnalyserNode
  try { ({ media, audio, node } = ensureGraph()) }
  catch { publish({ status: 'error', message: 'No se pudo preparar el audio del sitio.' }); return }

  // Nunca se espera a `resume()` ni a `play()`: sin salida de audio disponible esas promesas
  // pueden quedar pendientes para siempre y el control se congelaría en «Preparando la canción».
  if (audio.state !== 'running') void audio.resume().catch(() => {})
  const blocked = () => {
    if (request !== generation || state.status === 'on') return
    // Autoplay bloqueado: el primer toque o tecla lo reanuda desde resumeAudioReactive().
    publish({ status: 'ready', message: 'Toca la pantalla para que suene la canción.' })
    document.body.dataset.audioActive = 'false'
    // Plan B: arrancar en silencio (eso sí lo permiten todos los navegadores) para que el
    // primer gesto solo tenga que quitar el silencio y la canción suene sin espera de carga.
    if (media.paused) { media.muted = true; void media.play().catch(() => {}) }
  }
  const started = () => {
    if (request !== generation) return
    if (document.hidden || !motionAllowed()) { media.pause(); return }
    // Suena el reloj, no el altavoz: con el elemento en silencio o el contexto suspendido
    // (Chrome lo deja así hasta el primer gesto) la canción todavía no se oye.
    if (media.muted || audio.state !== 'running') { blocked(); return }
    publish({ status: 'on', message: 'Suena la canción del sitio; su ritmo mueve los efectos.' })
    document.body.dataset.audioActive = 'true'
  }
  confirmStarted = started
  media.addEventListener('playing', started)
  // El contexto puede pasar a «running» más tarde (tras el gesto): ahí se confirma el arranque.
  audio.onstatechange = () => { if (audio.state === 'running' && !media.paused && !media.muted) started() }
  media.muted = false
  void media.play().then(() => { if (!media.paused) started() }, blocked)
  // Si en 1,5 s no ha empezado a sonar, se muestra el aviso de «toca para activar».
  window.setTimeout(blocked, 1500)

  const bins = new Float32Array(node.frequencyBinCount)
  const binHz = audio.sampleRate / node.fftSize
  const lo = Math.max(1, Math.floor(BEAT.bandLowHz / binHz))
  const hi = Math.max(lo + 1, Math.ceil(BEAT.bandHighHz / binHz))
  const history = new Float32Array(HISTORY), stamps = new Float64Array(HISTORY)
  let index = 0, lastBeat = -Infinity, envelope = 0

  const tick = (now: number) => {
    if (request !== generation) return
    frame = requestAnimationFrame(tick)
    if (document.hidden || media.paused || media.seeking || audio.state !== 'running') return
    node.getFloatFrequencyData(bins)
    let sum = 0
    for (let i = lo; i <= hi; i++) { const db = bins[i]; if (db > -200) sum += Math.pow(10, db / 10) }
    const energy = sum / (hi - lo + 1)
    let acc = 0, count = 0
    for (let i = 0; i < HISTORY; i++) if (now - stamps[i] <= BEAT.windowMs) { acc += history[i]; count++ }
    const mean = count ? acc / count : energy
    history[index] = energy; stamps[index] = now; index = (index + 1) % HISTORY

    envelope = Math.max(0, envelope - .055) // Decaimiento suave entre golpes.
    if (count > 8 && energy > BEAT.minEnergy && energy > mean * BEAT.thresholdRatio && now - lastBeat >= BEAT.refractoryMs) {
      lastBeat = now
      const ratio = energy / (mean || 1e-12)
      const scaled = Math.log(ratio / BEAT.thresholdRatio) / Math.log(BEAT.fullRatio / BEAT.thresholdRatio)
      const strength = Math.min(1, Math.max(.15, scaled))
      envelope = Math.max(envelope, strength)
      window.dispatchEvent(new CustomEvent(AUDIO_BEAT_EVENT, { detail: { strength, level: envelope } }))
      beatHaptic(strength) // Vibra con el compás, también sobre el loader: el presupuesto lo limita.
    }
    document.documentElement.style.setProperty('--hades-audio-level', envelope.toFixed(3))
  }
  frame = requestAnimationFrame(tick)
  media.addEventListener('error', () => { if (request === generation) stopAudioReactive() }, { once: true })
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const useAudioReactive = () => useSyncExternalStore(subscribe, () => state)

/** Called synchronously from a tap/key so the browser accepts the playback. */
export function resumeAudioReactive() {
  // Caso normal tras el plan B: la canción ya corre en silencio; basta con quitarlo.
  if (element && !element.paused && (element.muted || (context && context.state !== 'running')) && (state.status === 'ready' || state.status === 'requesting')) {
    element.muted = false
    if (context && context.state !== 'running') void context.resume().then(() => confirmStarted?.(), () => {})
    void element.play().catch(() => {})
    if (!element.paused && !element.muted) confirmStarted?.()
    return
  }
  if (state.status === 'ready' || state.status === 'requesting') {
    generation++ // La espera anterior queda cancelada: manda este gesto.
    publish({ status: 'off', message: '' })
    void startAudioReactive(true)
    return
  }
  if (context && context.state !== 'closed' && state.status === 'on') void context.resume().catch(() => {})
  else if (wantsAudioReactive() && state.status === 'off') void startAudioReactive(true)
}

/**
 * La canción debe sonar desde la entrada: se intenta nada más cargar y, si el navegador
 * exige un gesto, CUALQUIER interacción (toque, clic, tecla, rueda, scroll) la suelta.
 * Los oyentes se retiran solos en cuanto suena.
 */
const UNLOCK_EVENTS = ['pointerdown', 'pointerup', 'mousedown', 'click', 'touchstart', 'touchend', 'keydown', 'wheel', 'scroll'] as const
let unlockInstalled = false
export function installAudioUnlock() {
  if (unlockInstalled) return
  unlockInstalled = true
  const unlock = (event: Event) => {
    if (event.target instanceof Element && event.target.closest('[data-audio-control]')) return
    if (!wantsAudioReactive()) return
    resumeAudioReactive()
    if (state.status === 'on') UNLOCK_EVENTS.forEach(name => window.removeEventListener(name, unlock, true))
  }
  UNLOCK_EVENTS.forEach(name => window.addEventListener(name, unlock, true))
}

/** Arranque del audio en el primer instante de vida de la página (desde main.tsx). */
export function bootAudio() {
  installAudioUnlock()
  if (wantsAudioReactive()) void startAudioReactive(true)
}
export function syncAutomaticAudio() {
  if (document.hidden || !motionAllowed()) { stopAudioReactive(); return }
  if (wantsAudioReactive() && state.status === 'off') void startAudioReactive(true)
}
export function toggleAudioReactive() {
  if (state.status === 'ready') resumeAudioReactive()
  else if (state.status === 'on' || state.status === 'requesting') stopAudioReactive(true)
  else void startAudioReactive()
}
export const audioControlLabel = (status: AudioState['status']) => status === 'requesting' ? 'Cancelar la canción' : status === 'on' ? 'Silenciar la canción' : status === 'ready' ? 'Toca para que suene la canción' : 'Poner la canción'
