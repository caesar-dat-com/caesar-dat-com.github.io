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
export function haptic(pattern: number | number[]): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false
  if (reducedMotion()) return false
  const now = performance.now()
  const total = (Array.isArray(pattern) ? pattern : [pattern]).reduce((a, b) => a + b, 0)
  if (now - budget.last > WINDOW_MS) budget.used = 0
  if (now - budget.last < MIN_GAP_MS || budget.used + total > MAX_TOTAL_MS) return false
  budget.last = now
  budget.used += total
  try {
    return navigator.vibrate(pattern)
  } catch {
    return false
  }
}

/** Elementos cuyo toque vibra (9 ms): botones y tarjetas. */
const TAP_SELECTOR = 'button, a.btn-orbital, a.btn-ghost, .glass-card, .mission-patch, .skill-orbit'

/** Vibración al tocar. Solo en tacto: con ratón no hay motor que hacer vibrar. Devuelve la función de limpieza. */
export function installHaptics(): () => void {
  if (typeof window === 'undefined') return () => {}
  const onTouch = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') return
    const target = event.target instanceof Element ? event.target : null
    if (!target || !target.closest(TAP_SELECTOR)) return
    haptic(9)
  }
  window.addEventListener('pointerdown', onTouch, { passive: true, capture: true })
  return () => window.removeEventListener('pointerdown', onTouch, true)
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
