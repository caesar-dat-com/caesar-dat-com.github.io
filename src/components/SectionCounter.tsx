import { useState, useEffect } from 'react'
import { SECTION_IDS as SECTIONS, useActiveSection } from './useActiveSection'
import { motion, AnimatePresence } from 'framer-motion'

const TOTAL = SECTIONS.length

export default function SectionCounter() {
  const activeIndex = SECTIONS.indexOf(useActiveSection())
  const [isLunar, setIsLunar] = useState(false)

  // Check theme
  useEffect(() => {
    const check = () => setIsLunar(document.body.classList.contains('lunar'))
    check()
    const obs = new MutationObserver(check)
    obs.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    return () => obs.disconnect()
  }, [])

  // Respect reduced motion
  const prefersReduced = typeof window !== 'undefined'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false

  const current = String(activeIndex + 1).padStart(2, '0')
  const total = String(TOTAL).padStart(2, '0')

  const mutedColor = isLunar ? '#a5a5aa' : undefined
  const textColor = isLunar ? '#75757a' : undefined

  return (
    <div
      className="section-counter fixed bottom-6 right-6 z-50 flex items-baseline gap-0.5 font-mono text-sm opacity-40 hover:opacity-80 transition-opacity"
      style={{
        fontFamily: 'var(--font-mono)',
        color: textColor,
      }}
      aria-label={`Sección ${activeIndex + 1} de ${TOTAL}`}
    >
      <AnimatePresence mode="popLayout">
        <motion.span
          key={current}
          initial={{ y: 10, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -10, opacity: 0 }}
          transition={{ duration: prefersReduced ? 0 : 0.25, ease: 'easeOut' }}
          className="counter-active text-orbital font-bold"
        >
          {current}
        </motion.span>
      </AnimatePresence>
      <span style={{ color: mutedColor }}>/</span>
      <span>{total}</span>
    </div>
  )
}