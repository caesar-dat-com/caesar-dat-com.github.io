import { useEffect, useState } from 'react'

export const SECTION_IDS = ['hero', 'stack', 'experience', 'projects', 'education', 'certs', 'contact']

/** A viewport anchor works equally for short panels and sections taller than the screen. */
export function useActiveSection() {
  const [active, setActive] = useState('hero')
  useEffect(() => {
    let frame = 0, disposed = false
    const update = () => {
      frame = 0
      const anchor = Math.max(100, window.innerHeight * .28)
      let current = SECTION_IDS[0]
      for (const id of SECTION_IDS) {
        const section = document.getElementById(id)
        if (section && section.getBoundingClientRect().top <= anchor) current = id
      }
      setActive(current)
    }
    const schedule = () => { if (!disposed && !frame) frame = requestAnimationFrame(update) }
    window.addEventListener('scroll', schedule, { passive: true }); window.addEventListener('resize', schedule)
    document.fonts?.ready.then(schedule).catch(() => {})
    update()
    return () => { disposed = true; cancelAnimationFrame(frame); window.removeEventListener('scroll', schedule); window.removeEventListener('resize', schedule) }
  }, [])
  return active
}
