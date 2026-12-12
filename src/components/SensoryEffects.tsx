import { useEffect, useRef } from 'react'
import { AUDIO_BEAT_EVENT, stopAudioReactive, resumeAudioReactive, syncAutomaticAudio } from './audioReactive'
import { EFFECTS_EVENT, getEffectsPreferences } from './effectsPreferences'
import './SensoryEffects.css'

export default function SensoryEffects({ active }: { active: boolean }) {
  const flash = useRef<HTMLDivElement>(null)
  const activeRef = useRef(active); activeRef.current = active
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => { document.body.dataset.effectsPaused = String(!getEffectsPreferences().motion); syncAutomaticAudio() }
    const shutdown = () => stopAudioReactive()
    const gesture = (event: Event) => { if (!(event.target instanceof Element && event.target.closest('[data-audio-control]'))) resumeAudioReactive() }
    const beat = (event: Event) => {
      if (!activeRef.current || media.matches || !getEffectsPreferences().motion) return
      const strength = (event as CustomEvent<{ strength: number }>).detail.strength
      flash.current?.getAnimations().forEach(animation => animation.cancel())
      flash.current?.animate([{ opacity: .12 + strength * .24, scale: '.995' }, { opacity: 0, scale: '1.012' }], { duration: 900, easing: 'ease-out' })
    }
    sync()
    window.addEventListener(AUDIO_BEAT_EVENT, beat); window.addEventListener(EFFECTS_EVENT, sync)
    window.addEventListener('pagehide', shutdown); window.addEventListener('pageshow', sync); document.addEventListener('visibilitychange', sync); media.addEventListener('change', sync)
    window.addEventListener('pointerup', gesture, true); window.addEventListener('touchend', gesture, true); window.addEventListener('keydown', gesture, true)
    return () => { window.removeEventListener(AUDIO_BEAT_EVENT, beat); window.removeEventListener(EFFECTS_EVENT, sync); window.removeEventListener('pagehide', shutdown); window.removeEventListener('pageshow', sync); document.removeEventListener('visibilitychange', sync); media.removeEventListener('change', sync); window.removeEventListener('pointerup', gesture, true); window.removeEventListener('touchend', gesture, true); window.removeEventListener('keydown', gesture, true); stopAudioReactive() }
  }, [])
  return <div ref={flash} className="audio-resonance" aria-hidden="true" />
}
