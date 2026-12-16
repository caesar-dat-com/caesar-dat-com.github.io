/** `beatFx`: letras que se rompen y estallidos de fondo con el golpe de la canción. */
export type EffectsPreferences = { motion: boolean; haptics: boolean; beatFx: boolean }
export const EFFECTS_EVENT = 'hades:effects'
export const SKY_NEXT_EVENT = 'hades:sky-next'
const defaults: EffectsPreferences = { motion: true, haptics: true, beatFx: true }

export function getEffectsPreferences(): EffectsPreferences {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem('hades-effects') || '{}') } }
  catch { return { ...defaults } }
}
export function setEffectsPreferences(value: Partial<EffectsPreferences>) {
  const next = { ...getEffectsPreferences(), ...value }
  try { localStorage.setItem('hades-effects', JSON.stringify(next)) } catch { /* Session still works without storage. */ }
  window.dispatchEvent(new CustomEvent(EFFECTS_EVENT, { detail: next }))
  return next
}
