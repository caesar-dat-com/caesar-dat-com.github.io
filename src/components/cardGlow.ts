/** La barrida de luz de una tarjeta solo corre cuando está cerca del viewport.
 *  Fuera de vista se ve igual (no se ve) y deja de consumir: las tarjetas fuera de pantalla
 *  quedan pausadas en vez de animarse para nada. */
let io: IntersectionObserver | null = null
const watched = new WeakSet<Element>()

export function watchCardGlow(el: HTMLElement): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => {}
  io ??= new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        ;(e.target as HTMLElement).dataset.glow = e.isIntersecting ? 'on' : 'off'
      }
    },
    { rootMargin: '320px 0px' },
  )
  if (!watched.has(el)) {
    watched.add(el)
    io.observe(el)
  }
  return () => {
    io?.unobserve(el)
    watched.delete(el)
  }
}
