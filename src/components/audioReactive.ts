import { useSyncExternalStore } from 'react'
import { haptic } from './haptics'
import { getEffectsPreferences } from './effectsPreferences'

export const AUDIO_BEAT_EVENT = 'hades:audio-beat'
type AudioState = { status: 'off' | 'requesting' | 'ready' | 'on' | 'error'; message: string }
let state: AudioState = { status: 'off', message: '' }
const listeners = new Set<() => void>()
const publish = (value: AudioState) => { state = value; listeners.forEach(listener => listener()) }
let generation = 0, frame = 0
let stream: MediaStream | null = null, context: AudioContext | null = null, source: MediaStreamAudioSourceNode | null = null
const motionAllowed = () => !matchMedia('(prefers-reduced-motion: reduce)').matches && getEffectsPreferences().motion

export function wantsAudioReactive() {
  try { return localStorage.getItem('hades-audio-enabled') !== 'false' } catch { return true }
}
function rememberAudio(enabled: boolean) { try { localStorage.setItem('hades-audio-enabled', String(enabled)) } catch { /* Current session still works. */ } }
export function stopAudioReactive(disable = false) {
  if (disable) rememberAudio(false)
  generation++; cancelAnimationFrame(frame); frame = 0
  source?.disconnect(); source = null
  stream?.getTracks().forEach(track => track.stop()); stream = null
  if (context) { void context.close().catch(() => {}); context = null }
  document.documentElement.style.removeProperty('--hades-audio-level')
  document.body.removeAttribute('data-audio-active')
  publish({ status: 'off', message: '' })
}

/** Starts by default with browser permission; only amplitude is analysed locally. */
export async function startAudioReactive(automatic = false) {
  if (!automatic) rememberAudio(true)
  if (document.hidden || !motionAllowed()) return
  if (state.status === 'on' || state.status === 'requesting' || state.status === 'ready') return
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
    publish({ status: 'error', message: 'Este navegador no permite activar el micrófono aquí.' }); return
  }
  const request = ++generation
  publish({ status: 'requesting', message: 'Esperando permiso del micrófono' })
  let acquired: MediaStream | null = null, audio: AudioContext | null = null
  try {
    audio = new AudioContext(); context = audio
    // Never await resume before requesting capture: Safari can leave it pending until a tap.
    void audio.resume().catch(() => {})
    acquired = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false })
    if (request !== generation || document.hidden || !motionAllowed()) {
      acquired.getTracks().forEach(track => track.stop()); if (audio.state !== 'closed') await audio.close();
      if (request === generation) publish({ status: 'off', message: '' })
      return
    }
    stream = acquired; context = audio
    source = audio.createMediaStreamSource(acquired)
    const analyser = audio.createAnalyser(); analyser.fftSize = 1024; analyser.smoothingTimeConstant = .65
    source.connect(analyser) // Intentionally not connected to speakers.
    const samples = new Float32Array(analyser.fftSize)
    let envelope = 0, baseline = .018, previous = 0, lastBeat = -Infinity, lastDraw = 0
    const updateState = () => {
      if (request !== generation || !audio || audio.state === 'closed') return
      const running = audio.state === 'running'
      publish({ status: running ? 'on' : 'ready', message: running ? 'Micrófono activo. El audio se procesa solo en tu dispositivo.' : 'Micrófono conectado. Toca la pantalla para activar el ritmo.' })
      document.body.dataset.audioActive = String(running)
    }
    audio.addEventListener('statechange', updateState)
    updateState()
    acquired.getAudioTracks().forEach(track => track.addEventListener('ended', () => { if (request === generation) stopAudioReactive() }, { once: true }))
    const tick = (now: number) => {
      if (request !== generation) return
      frame = requestAnimationFrame(tick)
      if (now - lastDraw < 1000 / 30) return
      lastDraw = now
      if (audio?.state !== 'running') return
      analyser.getFloatTimeDomainData(samples)
      let sum = 0
      for (const sample of samples) sum += sample * sample
      const rms = Math.sqrt(sum / samples.length)
      const energy = Math.min(1, rms * 3.8)
      envelope += (energy - envelope) * (energy > envelope ? .38 : .12)
      baseline += (energy - baseline) * .025
      document.documentElement.style.setProperty('--hades-audio-level', envelope.toFixed(3))
      if (energy > Math.max(.055, baseline * 1.3) && energy > previous * 1.04 && now - lastBeat >= 480) {
        lastBeat = now
        const strength = Math.min(1, .25 + energy)
        window.dispatchEvent(new CustomEvent(AUDIO_BEAT_EVENT, { detail: { strength, level: envelope } }))
        if (!document.querySelector('.hades-loader')) haptic(Math.round(8 + strength * 24))
      }
      previous = energy
    }
    frame = requestAnimationFrame(tick)
  } catch (error) {
    acquired?.getTracks().forEach(track => track.stop())
    if (audio && audio.state !== 'closed') void audio.close().catch(() => {})
    if (request !== generation) return
    source?.disconnect(); source = null; stream = null; context = null
    const name = error instanceof DOMException ? error.name : ''
    publish({ status: 'error', message: name === 'NotAllowedError' ? 'Permiso de micrófono denegado. Puedes volver a intentarlo.' : name === 'NotFoundError' ? 'No se encontró un micrófono.' : 'No se pudo activar el micrófono. Vuelve a intentarlo.' })
  }
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const useAudioReactive = () => useSyncExternalStore(subscribe, () => state)

/** Called synchronously from a tap/key so Safari can resume a suspended context. */
export function resumeAudioReactive() {
  if (context && context.state !== 'closed') void context.resume().catch(() => {})
  else if (wantsAudioReactive() && state.status === 'off') void startAudioReactive(true)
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
export const audioControlLabel = (status: AudioState['status']) => status === 'requesting' ? 'Cancelar micrófono' : status === 'on' ? 'Apagar micrófono' : status === 'ready' ? 'Conectar ritmo del micrófono' : 'Activar micrófono'
