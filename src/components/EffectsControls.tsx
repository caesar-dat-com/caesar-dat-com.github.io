import { toggleAudioReactive, audioControlLabel, useAudioReactive } from './audioReactive'
import { restoreAllCrystals } from './crystalField'
import { useEffect, useRef, useState } from 'react'
import { EFFECTS_EVENT, SKY_NEXT_EVENT, getEffectsPreferences, setEffectsPreferences } from './effectsPreferences'
import { haptic } from './haptics'
import './SiteInteractions.css'

export default function EffectsControls() {
  const audio = useAudioReactive()
  const supportsVibration = typeof navigator.vibrate === 'function'
  const [open, setOpen] = useState(false)
  const [preferences, setPreferences] = useState(getEffectsPreferences)
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const ref = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const update = () => setPreferences(getEffectsPreferences())
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const motion = () => setReduced(media.matches)
    const outside = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false) }
    window.addEventListener(EFFECTS_EVENT, update); document.addEventListener('pointerdown', outside)
    media.addEventListener('change', motion)
    return () => { window.removeEventListener(EFFECTS_EVENT, update); document.removeEventListener('pointerdown', outside); media.removeEventListener('change', motion) }
  }, [])
  useEffect(() => { if (open) ref.current?.querySelector<HTMLButtonElement>('.effects-panel button:not(:disabled)')?.focus({ preventScroll: true }) }, [open])
  return <div className="effects-control" ref={ref} onKeyDown={event => {
    if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); trigger.current?.focus() }
  }}>
    <button ref={trigger} type="button" className="effects-trigger" data-audio={audio.status} aria-label="Controlar animación y háptica" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><circle cx="12" cy="12" r="3" /><ellipse cx="12" cy="12" rx="10" ry="5" transform="rotate(-35 12 12)" /></svg>
    </button>
    {open && <div className="effects-panel" role="group" aria-label="Efectos de Hades">
      <button type="button" disabled={reduced} onClick={() => { window.dispatchEvent(new Event(SKY_NEXT_EVENT)); haptic(12) }}>Otra forma del cielo <span aria-hidden="true">↻</span></button>
      <button type="button" disabled={reduced} aria-pressed={!preferences.motion} onClick={() => setPreferences(setEffectsPreferences({ motion: !preferences.motion }))}>{preferences.motion ? 'Pausar cielo' : 'Reanudar cielo'} <span aria-hidden="true">{preferences.motion ? 'Ⅱ' : '▷'}</span></button>
      <button type="button" disabled={!supportsVibration} aria-pressed={supportsVibration && preferences.haptics} onClick={() => setPreferences(setEffectsPreferences({ haptics: !preferences.haptics }))}>{supportsVibration ? `Háptica ${preferences.haptics ? 'activada' : 'desactivada'}` : 'Vibración no disponible'} <span aria-hidden="true">{preferences.haptics ? '●' : '○'}</span></button>
      <button type="button" data-audio-control disabled={reduced || !preferences.motion} aria-pressed={audio.status === 'on' || audio.status === 'ready'} onClick={toggleAudioReactive}>{audioControlLabel(audio.status)} <span className="audio-meter" aria-hidden="true"><i /><i /><i /><i /><i /></span></button>
      <button type="button" disabled={reduced || !preferences.motion} aria-pressed={preferences.beatFx} onClick={() => setPreferences(setEffectsPreferences({ beatFx: !preferences.beatFx }))}>{`Golpes visuales ${preferences.beatFx ? 'activados' : 'desactivados'}`} <span aria-hidden="true">{preferences.beatFx ? '✦' : '✧'}</span></button>
      {audio.message && <p className="audio-note" role="status">{audio.message}</p>}
      <button type="button" onClick={restoreAllCrystals}>Reconstruir tarjetas <span aria-hidden="true">◇</span></button>
      <p>{reduced ? 'Movimiento reducido del sistema' : supportsVibration ? 'Vibración en dispositivos compatibles' : 'Este navegador no ofrece vibración física'}</p>
    </div>}
  </div>
}
