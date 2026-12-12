import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

async function moduleUrl(url) {
  const source = await readFile(url, 'utf8')
  let { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } })
  for (const match of [...outputText.matchAll(/from ['"](\.[^'"]+)['"]/g)]) {
    const dependency = new URL(match[1] + '.ts', url)
    outputText = outputText.replace(match[0], `from '${await moduleUrl(dependency)}'`)
  }
  return `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
}
async function loadTypeScript(path) { return import(await moduleUrl(new URL(path, import.meta.url))) }
const { drawingAt, drawingBlendAt, tileDelay } = await loadTypeScript('../src/components/hadesWave.ts')
const { default: animation } = await loadTypeScript('../src/assets/hades/hades-12.ts')

test('keeps all 86 original frame durations and all 20 drawings', () => {
  assert.equal(animation.timeline.length, 86)
  assert.equal(new Set(animation.timeline.map(f => f.drawing)).size, 20)
  assert.equal(animation.duration, 3580)
  let end = 0
  for (const frame of animation.timeline) {
    assert.equal(frame.start, end)
    assert.ok(frame.duration > 0)
    assert.ok(frame.drawing >= 0 && frame.drawing < animation.drawings)
    end += frame.duration
  }
  assert.equal(end, animation.duration)
})

test('selects the right drawing on both sides of every original boundary', () => {
  for (let i = 1; i < animation.timeline.length; i++) {
    const frame = animation.timeline[i], previous = animation.timeline[i - 1]
    assert.equal(drawingAt(animation, frame.start - .1), previous.drawing)
    assert.equal(drawingAt(animation, frame.start), frame.drawing)
  }
})

test('wraps delays and repeated loops without losing the final frame', () => {
  assert.equal(drawingAt(animation, -1), animation.timeline.at(-1).drawing)
  assert.equal(drawingAt(animation, animation.duration), animation.timeline[0].drawing)
  for (const t of [0, 17, 500, 1000, 2075, 3579]) {
    assert.equal(drawingAt(animation, t + animation.duration * 7), drawingAt(animation, t))
    assert.equal(drawingAt(animation, t - animation.duration * 3), drawingAt(animation, t))
  }
})

test('the screen grid carries multiple animation phases as a diagonal wave', () => {
  const phases = new Set()
  for (let row = 0; row < 6; row++) for (let column = 0; column < 8; column++) {
    phases.add(drawingAt(animation, 1900 - tileDelay(column, row)))
    if (column > 0) assert.ok(tileDelay(column, row) > tileDelay(column - 1, row))
    if (row > 0) assert.ok(tileDelay(column, row) > tileDelay(column, row - 1))
  }
  assert.ok(phases.size >= 4, 'the copies must not play in lockstep')
})

const { SCENE_SEQUENCE, SCENE_CYCLE, skySceneAt, nextSkyTime, sampleSkyShape, eyePose } = await loadTypeScript('../src/components/skyScenes.ts')

test('pose changes interpolate continuously, including the loop boundary', () => {
  for (let t = -7200; t < 7200; t += 17) {
    const blend = drawingBlendAt(animation, t)
    assert.ok(blend.mix >= 0 && blend.mix <= 1)
    assert.ok(blend.current >= 0 && blend.current < animation.drawings)
    assert.ok(blend.previous >= 0 && blend.previous < animation.drawings)
  }
  assert.equal(drawingBlendAt(animation, animation.duration).mix, 0)
})
test('the ambient cycle returns to the moon and changes through slow dissolves', () => {
  let start = 0
  for (const [index, scene] of SCENE_SEQUENCE.entries()) {
    const boundary = skySceneAt(start)
    assert.equal(boundary.kind, scene.kind)
    assert.equal(boundary.index, index)
    assert.equal(boundary.mix, 0)
    assert.equal(skySceneAt(start + 2.3).mix, 1)
    assert.ok(nextSkyTime(start + 1) > start + 1)
    start += scene.duration
  }
  assert.equal(start, SCENE_CYCLE)
  assert.equal(skySceneAt(start).kind, 'moon')
})
test('the eye gazes in multiple directions and closes its eyelid to blink', () => {
  assert.ok(eyePose(4.45).opening < .05)
  assert.ok(eyePose(3).opening > .98)
  assert.notEqual(eyePose(1).x, eyePose(8).x)
  for (let t = 0; t < 100; t += .1) {
    const pose = eyePose(t, 1, -1)
    assert.ok(Math.abs(pose.x) <= .43 && Math.abs(pose.y) <= .24)
    assert.ok(pose.opening >= 0 && pose.opening <= 1)
  }
})
test('all ASCII shapes stay finite and preserve an open/closed tooth gap', () => {
  for (const kind of ['eye','mouth','invocation']) for (const time of [0, 2, 4.45, 8]) {
    for (let y = -1; y <= 1; y += .08) for (let x = -1; x <= 1; x += .08) {
      const value = sampleSkyShape(kind, x, y, time)
      assert.ok(Number.isFinite(value) && value >= 0 && value <= 1, kind)
    }
  }
  assert.ok(sampleSkyShape('mouth', 0, 0, 0) < sampleSkyShape('mouth', 0, 0, Math.PI / 1.02))
  assert.ok(sampleSkyShape('invocation', 0, -.73, 0) > .5)
})

const { loadingHaptic } = await loadTypeScript('../src/components/hapticScore.ts')
test('loading pulses grow in duration and cadence without continuous vibration', () => {
  let previous = loadingHaptic(0)
  for (let i = 1; i <= 100; i++) {
    const next = loadingHaptic(i / 100)
    assert.ok(next.duration >= previous.duration && next.interval <= previous.interval)
    assert.ok(next.duration >= 4 && next.duration <= 32 && next.interval >= 170)
    assert.ok(next.interval - next.duration > 100)
    previous = next
  }
  assert.ok(loadingHaptic(1).duration > loadingHaptic(0).duration * 4)
  assert.ok(loadingHaptic(1).interval < loadingHaptic(0).interval / 3)
})
