export type SkyScene = 'moon' | 'eye' | 'mouth' | 'invocation' | 'hades'
export const SCENE_SEQUENCE: { kind: SkyScene; duration: number }[] = [
  { kind: 'moon', duration: 14 }, { kind: 'eye', duration: 12 },
  { kind: 'mouth', duration: 9 }, { kind: 'invocation', duration: 12 },
  { kind: 'moon', duration: 18 }, { kind: 'hades', duration: 9 },
  { kind: 'moon', duration: 18 },
]
export const SCENE_CYCLE = SCENE_SEQUENCE.reduce((total, scene) => total + scene.duration, 0)
export const saturate = (n: number) => Math.max(0, Math.min(1, n))
const smooth = (n: number) => { const t = saturate(n); return t * t * (3 - 2 * t) }
export function skySceneAt(time: number) {
  const local = ((time % SCENE_CYCLE) + SCENE_CYCLE) % SCENE_CYCLE
  let start = 0, index = 0
  while (index < SCENE_SEQUENCE.length - 1 && local >= start + SCENE_SEQUENCE[index].duration) start += SCENE_SEQUENCE[index++].duration
  return { kind: SCENE_SEQUENCE[index].kind, from: SCENE_SEQUENCE[(index - 1 + SCENE_SEQUENCE.length) % SCENE_SEQUENCE.length].kind,
    mix: smooth((local - start) / 2.2), localTime: local - start, index, start,
    cycle: Math.floor(time / SCENE_CYCLE) }
}
export function nextSkyTime(time: number) {
  const scene = skySceneAt(time)
  return scene.cycle * SCENE_CYCLE + scene.start + SCENE_SEQUENCE[scene.index].duration
}
export function eyePose(time: number, pointerX = 0, pointerY = 0) {
  const phase = ((time % 6.7) + 6.7) % 6.7
  const close = Math.exp(-(((phase - 4.45) / .19) ** 2))
  const second = Math.floor(time / 6.7) % 3 === 1 ? .88 * Math.exp(-(((phase - 4.98) / .16) ** 2)) : 0
  return { x: Math.sin(time * .54) * .26 + pointerX * .16,
    y: Math.sin(time * .34 + .5) * .12 + pointerY * .11,
    opening: Math.max(.025, 1 - close - second) }
}
const segmentDistance = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay
  const t = saturate(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))
  return Math.hypot(x - ax - t * dx, y - ay - t * dy)
}

/** Analytic shapes sampled into the same ASCII cell grid as the lunar surface. */
export function sampleSkyShape(kind: SkyScene, x: number, y: number, time: number, pointerX = 0, pointerY = 0): number {
  const radius = Math.hypot(x, y)
  if (radius > 1) return 0
  const rim = Math.max(0, 1 - Math.abs(radius - .93) / .015) * .18
  if (kind === 'eye') {
    const pose = eyePose(time, pointerX, pointerY)
    const lid = .45 * Math.pow(Math.max(0, 1 - (x / .94) ** 2), .65) * pose.opening
    const edge = Math.max(0, 1 - Math.abs(Math.abs(y) - lid) / .022) * .92
    if (Math.abs(x) > .95 || Math.abs(y) > lid) return Math.max(rim, edge)
    const dx = x - pose.x, dy = y - pose.y
    const iris = Math.hypot(dx, dy)
    let value = .5 + .22 * (1 - Math.abs(x))
    if (iris < .29) value = .2 + .34 * (.5 + .5 * Math.sin(Math.atan2(dy, dx) * 35 + iris * 90))
    if (Math.abs(iris - .29) < .024) value = .95
    if (iris < .115) value = .015
    if ((dx + .095) ** 2 + (dy + .10) ** 2 < .045 ** 2) value = 1
    return Math.max(edge, value * smooth(pose.opening * 4))
  }
  if (kind === 'mouth') {
    const opening = .095 + .49 * (.5 + .5 * Math.cos(time * 1.02))
    const mouthX = x / .91
    if (Math.abs(mouthX) >= 1) return rim
    const curve = Math.sqrt(1 - mouthX * mouthX)
    const upper = -opening * curve, lower = opening * curve
    const edge = Math.max(0, 1 - Math.min(Math.abs(y - upper), Math.abs(y - lower)) / .025) * .92
    if (y < upper || y > lower) return Math.max(rim, edge)
    const tooth = Math.abs((((x + 1.06) / .18) % 1) - .5) * 2
    const topDepth = .055 + .29 * (1 - tooth)
    const bottomDepth = .055 + .26 * tooth
    if (y - upper < topDepth || lower - y < bottomDepth) return .82 + .18 * (1 - Math.abs(x))
    return Math.max(edge, .035)
  }
  if (kind === 'invocation') {
    const angle = time * .12 - Math.PI / 2
    let distance = 10
    for (let i = 0; i < 5; i++) {
      const a = angle + i * Math.PI * 2 / 5, b = angle + (i + 2) * Math.PI * 2 / 5
      distance = Math.min(distance, segmentDistance(x, y, Math.cos(a) * .73, Math.sin(a) * .73, Math.cos(b) * .73, Math.sin(b) * .73))
    }
    const star = Math.max(0, 1 - distance / .026)
    const rings = Math.max(0, 1 - Math.min(Math.abs(radius - .93), Math.abs(radius - .82)) / .018)
    const theta = Math.atan2(y, x) + time * .08
    const marks = radius > .84 && radius < .90 && Math.abs(Math.sin(theta * 18)) < .23 ? .72 : 0
    return Math.max(star, rings * .85, marks) * (.87 + .13 * Math.sin(time * .8))
  }
  return rim
}
