import { useEffect, useRef } from 'react'
import { AUDIO_BEAT_EVENT, stopAudioReactive, resumeAudioReactive, syncAutomaticAudio } from './audioReactive'
import { EFFECTS_EVENT, getEffectsPreferences } from './effectsPreferences'
import { STRONG_BEAT, createBurstLayer, flashHit, fractureTitle, onScreen } from './beatFx'
import { readMoonOrigin, scheduleWaveHits } from './moonWave'
import { useActiveSection } from './useActiveSection'
import './SensoryEffects.css'

/** Piezas de las que salen esquirlas: tarjetas, chips del stack, insignias y contador. */
const BURST_TARGETS = '.glass-card, .skill-orbit, .soft-skill-tag, .mission-patch, .section-counter'

export default function SensoryEffects({ active }: { active: boolean }) {
  const flash = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const activeRef = useRef(active); activeRef.current = active
  const timers = useRef<number[]>([])
  const section = useActiveSection()
  const sectionRef = useRef(section); sectionRef.current = section
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const layer = canvas.current ? createBurstLayer(canvas.current) : null
    const sync = () => { document.body.dataset.effectsPaused = String(!getEffectsPreferences().motion); syncAutomaticAudio() }
    const shutdown = () => stopAudioReactive()
    const gesture = (event: Event) => { if (!(event.target instanceof Element && event.target.closest('[data-audio-control]'))) resumeAudioReactive() }
    const resize = () => layer?.resize()
    const beat = (event: Event) => {
      const preferences = getEffectsPreferences()
      if (!activeRef.current || media.matches || !preferences.motion) return
      const strength = (event as CustomEvent<{ strength: number }>).detail.strength
      flash.current?.getAnimations().forEach(animation => animation.cancel())
      flash.current?.animate([{ opacity: .12 + strength * .24, scale: '.995' }, { opacity: 0, scale: '1.012' }], { duration: 900, easing: 'ease-out' })
      if (!preferences.beatFx) return
      // La luna suelta su onda en TODOS los golpes: el frente de glifos ASCII sale del disco lunar
      // y va tocando cada objeto según su distancia (moonWave.ts). Lo que revienta sigue siendo
      // exclusivo de los golpes fuertes.
      if (timers.current.length > 400) { timers.current.forEach(clearTimeout); timers.current = [] }
      const origin = readMoonOrigin()
      layer?.wave(origin, strength)
      const touched = scheduleWaveHits(origin, strength, timers.current)
      // Dato para inspección y pruebas: cuántos objetos alcanzó el último frente.
      document.body.dataset.waveTargets = String(touched)
      if (strength < STRONG_BEAT) return
      const title = document.querySelector<HTMLElement>(`#${sectionRef.current} [data-fracture]`)
      const titleVisible = !!title && onScreen(title)
      if (title && titleVisible) fractureTitle(title, strength)
      const pieces = [...document.querySelectorAll(BURST_TARGETS)].filter(onScreen)
      const struck = pieces.length ? pieces[Math.floor(Math.random() * pieces.length)] : titleVisible ? title : null
      if (!struck || !layer) return
      flashHit(struck)
      const rect = struck.getBoundingClientRect()
      layer.shock(rect.left + rect.width / 2, rect.top + rect.height / 2, 120 + 180 * strength)
      // Hasta tres piezas sueltan esquirlas; el pool corta en 300 vivas.
      const shards = Math.round(10 + 22 * strength)
      layer.sparks(rect, shards)
      for (let i = 0; i < 2 && pieces.length > 1; i++) layer.sparks(pieces[Math.floor(Math.random() * pieces.length)].getBoundingClientRect(), Math.round(shards / 2))
    }
    sync()
    window.addEventListener(AUDIO_BEAT_EVENT, beat); window.addEventListener(EFFECTS_EVENT, sync); window.addEventListener('resize', resize)
    window.addEventListener('pagehide', shutdown); window.addEventListener('pageshow', sync); document.addEventListener('visibilitychange', sync); media.addEventListener('change', sync)
    window.addEventListener('pointerup', gesture, true); window.addEventListener('touchend', gesture, true); window.addEventListener('keydown', gesture, true)
    return () => { window.removeEventListener(AUDIO_BEAT_EVENT, beat); window.removeEventListener(EFFECTS_EVENT, sync); window.removeEventListener('resize', resize); window.removeEventListener('pagehide', shutdown); window.removeEventListener('pageshow', sync); document.removeEventListener('visibilitychange', sync); media.removeEventListener('change', sync); window.removeEventListener('pointerup', gesture, true); window.removeEventListener('touchend', gesture, true); window.removeEventListener('keydown', gesture, true); timers.current.forEach(clearTimeout); timers.current = []; layer?.dispose(); stopAudioReactive() }
  }, [])
  return <>
    <div ref={flash} className="audio-resonance" aria-hidden="true" />
    <canvas ref={canvas} className="beat-burst" aria-hidden="true" />
  </>
}
