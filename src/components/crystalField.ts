export const CRYSTAL_CHANGE_EVENT = 'hades:crystal-change'
export const RESTORE_CRYSTAL_EVENT = 'hades:restore-crystal'
const active = new Map<HTMLElement, () => void>()
let sequence = 0
export const restoreAllCrystals = () => { [...active.values()].forEach(restore => restore()) }
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const random = (seed: number) => { const n = Math.sin(seed * 128.13) * 43758.5453; return n - Math.floor(n) }

/** Lightweight glass polygons and ASCII extracted from the card, capped at four floating fields. */
export function createCrystalField(card: HTMLElement, restore: () => void) {
  if (active.size >= 4) active.values().next().value?.()
  active.set(card, restore)
  const field = document.createElement('div'); field.className = 'crystal-field'; field.setAttribute('aria-hidden', 'true')
  const rect = card.getBoundingClientRect(), seed = ++sequence * 19
  const ox = clamp(rect.left + rect.width * .5, 40, innerWidth - 40), oy = clamp(rect.top + rect.height * .5, 100, innerHeight - 70)
  const words = (card.querySelector('[data-card-content]')?.textContent || card.textContent || 'HADES').trim().split(/\s+/).filter(Boolean)
  const small = innerWidth < 600, shards = small ? 7 : 10, glyphCount = small ? 18 : 28
  const place = (piece: HTMLElement, i: number, isGlass: boolean) => {
    const angle = i * 2.39996 + random(seed + i) * .5
    const distance = (isGlass ? 85 : 130) + random(seed + i + 30) * (small ? 135 : 230)
    const x = clamp(ox + Math.cos(angle) * distance, 14, innerWidth - 14), y = clamp(oy + Math.sin(angle) * distance * .8, 86, innerHeight - 35)
    piece.style.left = `${ox}px`; piece.style.top = `${oy}px`
    piece.style.setProperty('--dx', `${x - ox}px`); piece.style.setProperty('--dy', `${y - oy}px`)
    piece.style.setProperty('--turn', `${(random(seed + i + 70) - .5) * 100}deg`)
    piece.style.setProperty('--drift', `${12 + random(seed + i + 90) * 17}px`)
    piece.style.setProperty('--duration', `${7 + random(seed + i + 40) * 7}s`)
    piece.style.setProperty('--delay', `${random(seed + i + 50) * -.6}s`)
  }
  for (let i = 0; i < shards; i++) {
    const piece = document.createElement('div'); piece.className = 'crystal-piece crystal-shard'; place(piece, i, true)
    const glass = document.createElement('div'); glass.className = 'crystal-shard__glass'
    const id = `crystal-${sequence}-${i}`
    const points = i % 3 === 0 ? '12,3 96,22 71,141 4,90' : i % 3 === 1 ? '4,45 87,3 97,112 35,146' : '7,8 96,65 28,144'
    glass.innerHTML = `<svg viewBox="0 0 100 150" fill="none"><defs><linearGradient id="${id}" x1="0" y1="0" x2="100" y2="150" gradientUnits="userSpaceOnUse"><stop stop-color="var(--color-orbital)" stop-opacity=".3"/><stop offset=".4" stop-color="var(--color-lunar)" stop-opacity=".025"/><stop offset="1" stop-color="var(--color-sls)" stop-opacity=".2"/></linearGradient></defs><polygon points="${points}" fill="url(#${id})" stroke="var(--color-orbital)" stroke-opacity=".55" stroke-width=".7"/><path d="M20 31 68 56 36 115M68 56 79 28" stroke="var(--color-lunar)" stroke-opacity=".2" stroke-width=".5"/></svg>`
    const code = document.createElement('pre'); code.textContent = `0x${(seed + i * 97).toString(16)}\n${words[i % words.length]?.slice(0, 9) || 'HADES'}\n{*} / >\n01::${i}`; glass.appendChild(code)
    piece.appendChild(glass); field.appendChild(piece)
  }
  for (let i = 0; i < glyphCount; i++) {
    const piece = document.createElement('span'); piece.className = 'crystal-piece crystal-ascii'; place(piece, i + shards, false)
    const float = document.createElement('span'); float.textContent = ['{}', '</>', '0x', '01', '*', '[ ]', 'const', 'HADES', '=>', ...words.map(word => word.slice(0, 10))][i % (10 + words.length)]
    piece.appendChild(float); field.appendChild(piece)
  }
  document.body.appendChild(field); window.dispatchEvent(new Event(CRYSTAL_CHANGE_EVENT))
  return () => { field.remove(); active.delete(card); window.dispatchEvent(new Event(CRYSTAL_CHANGE_EVENT)) }
}
