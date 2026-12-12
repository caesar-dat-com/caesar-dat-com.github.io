import type { CodeTarget } from './codeBurst'

/** Measure real DOM content, then assemble each unit as code reaches it. */
export function preparePortfolioAssembly(container: HTMLElement) {
  const selected = Array.from(container.querySelectorAll<HTMLElement>(
    '.nav-helmet, #hero .hero-badge, #hero h1, #hero p, #hero .font-mono, #hero .btn-orbital, #hero .btn-ghost, .gsap-reveal, footer'))
  const units = selected.filter(element => !selected.some(parent => parent !== element && parent.contains(element)))
  const visible: HTMLElement[] = [], targets: CodeTarget[] = []
  const complete = (element: HTMLElement) => {
    element.classList.remove('portfolio-code-arriving')
    element.classList.add('portfolio-code-complete')
  }
  const animationEnd = (event: AnimationEvent) => {
    if (event.animationName === 'portfolio-code-assemble' && event.target instanceof HTMLElement) complete(event.target)
  }
  container.addEventListener('animationend', animationEnd)
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      const element = entry.target as HTMLElement
      element.style.setProperty('--code-delay', '30ms')
      element.classList.add('portfolio-code-arriving'); observer.unobserve(element)
    }
  }, { threshold: .06 })
  for (const [index, element] of units.entries()) {
    const rect = element.getBoundingClientRect()
    element.classList.add('portfolio-code-unit')
    const inView = rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth
    if (inView) {
      const delay = 1250 + Math.min(1150, Math.max(0, rect.top) / window.innerHeight * 850 + index * 35)
      element.style.setProperty('--code-delay', `${Math.round(delay)}ms`)
      element.classList.add('portfolio-code-arriving'); visible.push(element)
      targets.push({ left: Math.max(0, rect.left), top: Math.max(0, rect.top),
        width: Math.min(rect.width, window.innerWidth - Math.max(0, rect.left)),
        height: Math.min(rect.height, window.innerHeight - Math.max(0, rect.top)), delay })
    } else observer.observe(element)
  }
  return {
    targets,
    finish() { visible.forEach(complete) },
    dispose() {
      observer.disconnect()
      container.removeEventListener('animationend', animationEnd)
      units.forEach(element => {
        element.classList.remove('portfolio-code-unit', 'portfolio-code-arriving', 'portfolio-code-complete')
        element.style.removeProperty('--code-delay')
      })
    },
  }
}
