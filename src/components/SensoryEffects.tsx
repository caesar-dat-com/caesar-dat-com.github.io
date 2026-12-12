import { useEffect, useRef } from 'react'
import { AUDIO_BEAT_EVENT, stopAudioReactive } from './audioReactive'
import { EFFECTS_EVENT, getEffectsPreferences } from './effectsPreferences'
import './SensoryEffects.css'

export default function SensoryEffects({ active }: { active: boolean }) {
  const flash = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const stop = () => { document.body.dataset.effectsPaused = String(!getEffectsPreferences().motion); if (!active || document.hidden || media.matches || !getEffectsPreferences().motion) stopAudioReactive() }
    const beat = (event: Event) => {
      if (!active || media.matches || !getEffectsPreferences().motion) return
      const strength = (event as CustomEvent<{ strength: number }>).detail.strength
      flash.current?.getAnimations().forEach(animation => animation.cancel())
      flash.current?.animate([{ opacity: .12 + strength * .24, scale: '.995' }, { opacity: 0, scale: '1.012' }], { duration: 900, easing: 'ease-out' })
    }
    stop()
    window.addEventListener(AUDIO_BEAT_EVENT, beat); window.addEventListener(EFFECTS_EVENT, stop)
    window.addEventListener('pagehide', stopAudioReactive); document.addEventListener('visibilitychange', stop); media.addEventListener('change', stop)
    return () => { window.removeEventListener(AUDIO_BEAT_EVENT, beat); window.removeEventListener(EFFECTS_EVENT, stop); window.removeEventListener('pagehide', stopAudioReactive); document.removeEventListener('visibilitychange', stop); media.removeEventListener('change', stop); stopAudioReactive() }
  }, [active])
  return <div ref={flash} className="audio-resonance" aria-hidden="true" />
}
