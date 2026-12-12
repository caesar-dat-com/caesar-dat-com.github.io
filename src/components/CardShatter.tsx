import { useEffect, useRef, useState, type RefObject } from 'react'
import { createCrystalField, RESTORE_CRYSTAL_EVENT } from './crystalField'
import { haptic } from './haptics'
import './CardShatter.css'

type Props = { cardRef: RefObject<HTMLDivElement | null> }
export default function CardShatter({ cardRef }: Props) {
  const [broken, setBroken] = useState(false)
  const cleanup = useRef<(() => void) | null>(null)
  const restore = useRef<() => void>(() => {})
  useEffect(() => {
    const card = cardRef.current
    if (!card) return
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const onRestore = () => restore.current()
    const onMotion = () => { if (media.matches) onRestore() }
    window.addEventListener(RESTORE_CRYSTAL_EVENT, onRestore); media.addEventListener('change', onMotion)
    return () => { cleanup.current?.(); window.removeEventListener(RESTORE_CRYSTAL_EVENT, onRestore); media.removeEventListener('change', onMotion) }
  }, [cardRef])
  restore.current = () => { cleanup.current?.(); cleanup.current = null; setBroken(false) }
  const toggle = () => {
    if (broken) { restore.current(); haptic([10, 25, 18]); return }
    const card = cardRef.current
    if (!card || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const release = createCrystalField(card, () => restore.current())
    const children = Array.from(card.children).filter(child => child instanceof HTMLElement && !child.classList.contains('card-fracture-controls')) as HTMLElement[]
    const old = children.map(child => ({ child, inert: child.inert, hidden: child.getAttribute('aria-hidden') }))
    old.forEach(({ child }) => { child.inert = true; child.setAttribute('aria-hidden', 'true') })
    card.dataset.shattered = 'true'
    cleanup.current = () => {
      release(); delete card.dataset.shattered
      old.forEach(({ child, inert, hidden }) => { child.inert = inert; if (hidden === null) child.removeAttribute('aria-hidden'); else child.setAttribute('aria-hidden', hidden) })
    }
    setBroken(true); haptic([18, 20, 36], true)
  }
  return <div className="card-fracture-controls">
    <button type="button" className="card-fracture-button" onClick={toggle} aria-label={broken ? 'Reconstruir tarjeta' : 'Romper tarjeta en cristal y ASCII'} aria-pressed={broken}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">{broken ? <><path d="M3 11a9 9 0 1 1 3 8M3 4v7h7" /></> : <><path d="m5 3 15 3 1 13-15 3-3-12Z" /><path d="m12 4-3 7 7 2-4 8m-3-10-5-1m12 3 5-4" /></>}</svg>
      {broken && <span>Reconstruir</span>}
    </button>
  </div>
}
