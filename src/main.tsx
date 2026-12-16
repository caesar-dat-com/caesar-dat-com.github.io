import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import Lenis from 'lenis'
import App from './App'
import { bootAudio } from './components/audioReactive'
import './index.css'

// Initialize Lenis smooth scroll
const lenis = new Lenis({
  lerp: 0.1,
  smoothWheel: true,
})

function raf(time: number) {
  lenis.raf(time)
  requestAnimationFrame(raf)
}

requestAnimationFrame(raf)

// Expose lenis globally for GSAP ScrollTrigger integration
;(window as any).__lenis = lenis

// La cancion arranca con la pagina, antes de pintar nada; si el navegador exige un gesto,
// suena en silencio y el primer toque/clic/tecla/rueda le quita el silencio (audioReactive.ts).
bootAudio()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)