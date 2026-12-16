import { getEffectsPreferences } from './effectsPreferences'

/**
 * Hápticos del portafolio: vibración corta donde el hardware la tiene + micro-temblor de contadores.
 *
 * - Vibración: `navigator.vibrate()` con detección de capacidad. Patrones de 5-15 ms en toques de
 *   botones y tarjetas, y pulsos mínimos mientras corre un conteo. Techo: nada de vibrar en bucle,
 *   mínimo 110 ms entre vibraciones y como mucho 900 ms acumulados por interacción.
 * - Temblor: clases CSS `haptic-count` (1-2 px, amortiguado) y `haptic-tic` (llegada a la cifra).
 *   Solo mueven `translate`/`scale` de la cifra; nunca el layout.
 * - `prefers-reduced-motion`: sin vibración y sin temblor.
 */
const MAX_TOTAL_MS = 900
const MIN_GAP_MS = 110
const WINDOW_MS = 1600

const budget = { last: -Infinity, used: 0 }

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Vibración corta. Devuelve false si el dispositivo no la tiene, si se redujo el movimiento o si se agotó el techo. */
export function haptic(pattern: number | number[], priority = false): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false
  if (reducedMotion() || !getEffectsPreferences().haptics) return false
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return false
  const now = performance.now()
  const total = (Array.isArray(pattern) ? pattern : [pattern]).reduce((a, b) => a + b, 0)
  if (now - budget.last > WINDOW_MS) budget.used = 0
  if ((!priority && now - budget.last < MIN_GAP_MS) || budget.used + total > MAX_TOTAL_MS) return false
  budget.last = now
  budget.used += total
  try {
    return navigator.vibrate(pattern)
  } catch {
    return false
  }
}

/**
 * Háptica del RITMO: un pulso por golpe de la canción, proporcional a su fuerza.
 *
 * Presupuesto propio (no toca el de los toques): mínimo 90 ms entre pulsos y como mucho
 * 140 ms de vibración por cada segundo, con ventana deslizante real — el presupuesto de
 * `haptic()` se agota con una fuente continua porque solo se reinicia tras 1,6 s de silencio.
 */
const BEAT_WINDOW_MS = 1000
const BEAT_BUDGET_MS = 140
const BEAT_GAP_MS = 90
const beatPulses: { time: number; ms: number }[] = []

export function beatHaptic(strength: number): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false
  if (reducedMotion() || !getEffectsPreferences().haptics) return false
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return false
  const now = performance.now()
  while (beatPulses.length && now - beatPulses[0].time > BEAT_WINDOW_MS) beatPulses.shift()
  if (beatPulses.length && now - beatPulses[beatPulses.length - 1].time < BEAT_GAP_MS) return false
  // 8 ms en un golpe flojo, 30 ms en uno fuerte: se siente el compás sin zumbido continuo.
  const ms = Math.round(8 + Math.min(1, Math.max(0, strength)) * 22)
  const used = beatPulses.reduce((total, pulse) => total + pulse.ms, 0)
  if (used + ms > BEAT_BUDGET_MS) return false
  beatPulses.push({ time: now, ms })
  try { return navigator.vibrate(strength >= .55 ? [ms, 24, Math.round(ms / 2)] : ms) } catch { return false }
}

/** Delegated feedback for navigation, links, cards and skill tags throughout the site. */
const TAP_SELECTOR = 'button, a[href], .glass-card, .mission-patch, .skill-orbit, .soft-skill-tag'
export function installHaptics(): () => void {
  if (typeof window === 'undefined') return () => {}
  let activated = false, lastSection = '', lastArrival = -Infinity
  const timers = new Set<number>()
  const temporary = new Set<HTMLElement>()
  const positioned = new Map<HTMLElement, string>()
  const pulse = (element: HTMLElement, x: number, y: number) => {
    if (reducedMotion()) return
    const ripple = document.createElement('span'); ripple.className = 'hades-touch-ripple'
    ripple.setAttribute('aria-hidden', 'true'); ripple.textContent = '*'
    if (getComputedStyle(element).position === 'static') { positioned.set(element, element.style.position); element.style.position = 'relative' }
    const rect = element.getBoundingClientRect()
    ripple.style.left = `${x - rect.left}px`; ripple.style.top = `${y - rect.top}px`
    element.appendChild(ripple); temporary.add(ripple)
    const timer = window.setTimeout(() => { ripple.remove(); temporary.delete(ripple); timers.delete(timer); if (positioned.has(element) && !element.querySelector('.hades-touch-ripple')) { element.style.position = positioned.get(element)!; positioned.delete(element) } }, 720)
    timers.add(timer)
  }
  const onPointer = (event: PointerEvent) => {
    activated = true
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>(TAP_SELECTOR) : null
    if (!target || target.closest('[inert]') || target.matches(':disabled')) return
    pulse(target, event.clientX, event.clientY)
    if (event.pointerType === 'touch') haptic(target.closest('.nav-helmet') ? 6 : target.matches('a[href]') ? 11 : 8)
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.repeat || !['Enter', ' '].includes(event.key)) return
    activated = true
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>(TAP_SELECTOR) : null
    if (!target || target.closest('[inert]')) return
    const rect = target.getBoundingClientRect(); pulse(target, rect.left + rect.width / 2, rect.top + rect.height / 2); haptic(6)
  }
  const sections = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!activated || !entry.isIntersecting || entry.target.closest('[inert]')) continue
      const now = performance.now()
      if (entry.target.id !== lastSection && now - lastArrival > 900) { lastSection = entry.target.id; lastArrival = now; haptic(5) }
    }
  }, { threshold: .18, rootMargin: '-10% 0px -20% 0px' })
  document.querySelectorAll('.scroll-section').forEach(section => sections.observe(section))
  window.addEventListener('pointerdown', onPointer, { passive: true, capture: true })
  window.addEventListener('keydown', onKey, true)
  return () => {
    window.removeEventListener('pointerdown', onPointer, true); window.removeEventListener('keydown', onKey, true)
    sections.disconnect(); timers.forEach(timer => window.clearTimeout(timer)); temporary.forEach(element => element.remove()); positioned.forEach((value, element) => { element.style.position = value }); positioned.clear()
  }
}

/**
 * Engancha los hápticos a un conteo animado que ya existe (GSAP en MissionCountdown).
 * `update(progreso)` va de 0 a 1 mientras la cifra sube; `done()` marca la llegada.
 */
export function counterHaptics(el: HTMLElement | null) {
  let lastPulse = -Infinity
  let alive = true
  return {
    update(progress: number) {
      if (!el || !alive || reducedMotion()) return
      // Amplitud amortiguada: arranca en 1,4 px y se apaga al final del conteo.
      const amp = Math.max(0.2, 1.4 * (1 - Math.min(1, Math.max(0, progress))))
      el.style.setProperty('--shake', `${amp.toFixed(2)}px`)
      el.classList.add('haptic-count')
      const now = performance.now()
      // Cerca del final no se pulsa: se deja paso a la vibración del 'tic' de llegada.
      if (progress < 0.93 && now - lastPulse >= 150) {
        lastPulse = now
        haptic(5)
      }
    },
    done() {
      alive = false
      if (!el) return
      el.classList.remove('haptic-count')
      el.style.removeProperty('--shake')
      if (reducedMotion()) return
      // 'tic' final: un golpe corto que se apaga solo (se reinicia la animación por si ya venía de otra pasada).
      el.classList.remove('haptic-tic')
      void el.offsetWidth
      el.classList.add('haptic-tic')
      el.addEventListener('animationend', () => el.classList.remove('haptic-tic'), { once: true })
      haptic([12, 40, 16])
    },
  }
}
