import { audioControlLabel, toggleAudioReactive, useAudioReactive } from './audioReactive'
import { loadingHaptic } from './hapticScore'
import { useCallback, useEffect, useRef, useState } from 'react'
import atlasUrl from '../assets/hades/hades-12-atlas.webp'
import animation from '../assets/hades/hades-12'
import { createHadesWave } from './hadesWave'
import { haptic } from './haptics'
import './HadesLoader.css'
import type { CodeTarget } from './codeBurst'
import './PortfolioAssembly.css'

type Props = { onComplete: () => void; onAssemble?: () => CodeTarget[] }

export default function HadesLoader({ onComplete, onAssemble }: Props) {
  const audio = useAudioReactive()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const controller = useRef<ReturnType<typeof createHadesWave> | null>(null)
  const hapticsEnabled = useRef(false)
  const hasTouched = useRef(false)
  const pausedRef = useRef(false)
  const closeTimer = useRef<number | undefined>(undefined)
  const onCompleteRef = useRef(onComplete)
  const onAssembleRef = useRef(onAssemble)
  const assemblyStarted = useRef(false)
  const transitionSkipRef = useRef<HTMLButtonElement>(null)
  onAssembleRef.current = onAssemble
  onCompleteRef.current = onComplete
  const [progress, setProgress] = useState(0)
  const [ready, setReady] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [assembling, setAssembling] = useState(false)
  const [paused, setPaused] = useState(false)
  const [vibration, setVibration] = useState(false)
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const supportsVibration = typeof navigator.vibrate === 'function'
  const holdIntro = new URLSearchParams(window.location.search).get('hades') === 'hold'

  const finish = useCallback(() => {
    if (closeTimer.current !== undefined) return
    controller.current?.pause(true)
    if (hapticsEnabled.current) haptic([10, 30, 14])
    setLeaving(true)
    closeTimer.current = window.setTimeout(() => onCompleteRef.current(), 600)
  }, [])

  const beginAssembly = useCallback(() => {
    if (assemblyStarted.current || closeTimer.current !== undefined) return
    assemblyStarted.current = true
    try {
      const targets = onAssembleRef.current?.() ?? []
      if (!controller.current?.explode(targets, finish)) { finish(); return }
      pausedRef.current = false; setPaused(false); setAssembling(true)
      if (hapticsEnabled.current) haptic([42, 28, 60], true)
    } catch { finish() }
  }, [finish])

  useEffect(() => { if (assembling) transitionSkipRef.current?.focus({ preventScroll: true }) }, [assembling])

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => { setReduced(media.matches); hapticsEnabled.current = false; pausedRef.current = false; setVibration(false); setPaused(false) }
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])

  useEffect(() => {
    let disposed = false
    const oldOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const lenis = (window as Window & { __lenis?: { stop: () => void; start: () => void } }).__lenis
    lenis?.stop()
    const atlas = new Image()
    // A failed/slow asset can never trap the visitor behind a loading screen.
    const failsafe = window.setTimeout(finish, 10000)
    atlas.onload = () => {
      if (disposed || !canvasRef.current) return
      window.clearTimeout(failsafe)
      setReady(true)
      try {
        controller.current = createHadesWave(canvasRef.current, {
          atlas, animation, reduced,
          onProgress: setProgress,
          onPulse: progress => { if (hapticsEnabled.current) haptic(loadingHaptic(progress).duration) },
          onFinish: () => {
            window.clearTimeout(failsafe)
            if (reduced) finish()
            else if (!holdIntro) beginAssembly()
          },
        })
        controller.current.pause(pausedRef.current)
      } catch { finish() }
    }
    atlas.onerror = finish
    atlas.src = atlasUrl
    return () => {
      disposed = true
      atlas.onload = null; atlas.onerror = null
      window.clearTimeout(failsafe)
      window.clearTimeout(closeTimer.current)
      closeTimer.current = undefined
      controller.current?.destroy(); controller.current = null
      document.body.style.overflow = oldOverflow
      lenis?.start()
      if (hapticsEnabled.current && typeof navigator.vibrate === 'function') navigator.vibrate(0)
    }
  }, [finish, beginAssembly, holdIntro, reduced])

  const togglePause = () => {
    pausedRef.current = !pausedRef.current
    controller.current?.pause(pausedRef.current)
    setPaused(pausedRef.current)
  }
  const toggleVibration = () => {
    hasTouched.current = true
    const enabled = !hapticsEnabled.current
    hapticsEnabled.current = enabled; setVibration(enabled)
    if (enabled) haptic(10)
    else if (supportsVibration) navigator.vibrate(0)
  }

  return (
    <section
      className={`hades-loader${leaving ? ' hades-loader--leaving' : ''}${reduced ? ' hades-loader--reduced' : ''}${assembling ? ' hades-loader--assembling' : ''}`}
      data-phase={assembling ? 'assembling' : 'intro'}
      role="dialog" aria-modal="true" aria-label="Cargando el portfolio"
      onPointerDown={event => {
        if (event.pointerType === 'touch' && supportsVibration && !reduced && !hasTouched.current && !(event.target as Element).closest('button')) {
          hasTouched.current = true
          hapticsEnabled.current = true; setVibration(true); haptic(7)
        }
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); finish() }
        if (event.key !== 'Tab') return
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
        const first = buttons[0], last = buttons[buttons.length - 1]
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
      }}
    >
      <canvas ref={canvasRef} className="hades-loader__canvas" aria-hidden="true" />
      <div className="hades-loader__grid" aria-hidden="true" />
      <div className="hades-loader__vignette" aria-hidden="true" />
      <span className="hades-loader__accessible" role="status">{assembling ? 'Construyendo el portfolio' : ready ? 'Animación de carga' : 'Cargando'}</span>
      <div className="hades-loader__accessible" role="progressbar" aria-label="Animación de bienvenida" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} />
      {!reduced && audio.status === 'ready' && <button type="button" data-audio-control className="hades-loader__audio-cue" onClick={toggleAudioReactive}>Toca para oir la cancion</button>}
      <div className="hades-loader__icon-controls">
        {!reduced && <button disabled={assembling} type="button" onClick={togglePause} aria-label={paused ? 'Reanudar animación' : 'Pausar animación'} aria-pressed={paused}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">{paused ? <path d="m9 5 10 7-10 7Z" /> : <path d="M8 5v14M16 5v14" />}</svg>
        </button>}
        {!reduced && <button type="button" data-audio-control onClick={toggleAudioReactive} aria-label={audioControlLabel(audio.status)} aria-pressed={audio.status === 'on' || audio.status === 'ready'}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M9 18V6l10-2v12" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="16.5" cy="16" r="2.5" /></svg>
        </button>}
        {supportsVibration && !reduced && <button disabled={assembling} type="button" onClick={toggleVibration} aria-label={vibration ? 'Desactivar háptica' : 'Activar háptica'} aria-pressed={vibration}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><rect x="8" y="5" width="8" height="14" rx="2" /><path d="m4 7-2 3 2 4-2 3m18-10 2 3-2 4 2 3" /></svg>
        </button>}
        <button autoFocus ref={transitionSkipRef} type="button" onClick={finish} aria-label="Entrar al portfolio">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
        </button>
      </div>
    </section>
  )
}
