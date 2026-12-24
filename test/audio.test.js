import test from 'node:test'
import assert from 'node:assert/strict'
import { SOUNDS, sfx, setMuted, isMuted, unlock, music } from '../audio.js'

const required = `click error turn otherTurn place_i place_t place_g march tankMove rifle cannon artillery
incoming explosion hit tankHit dice defend conquer lost card trade alliance event tick victory defeat eliminated`

test('tem todos os sons pedidos', () => {
  assert.deepEqual([...SOUNDS].sort(), required.split(/\s+/).sort())
})

test('sem AudioContext nada lança erro', () => {
  for (const name of [...SOUNDS, 'naoExiste', '__proto__']) sfx(name, { delay: 1, volume: 0.5 })
  unlock()
  music(true)
  music(false)
})

test('mudo funciona sem localStorage', () => {
  setMuted(true)
  assert.equal(isMuted(), true)
  setMuted(false)
  assert.equal(isMuted(), false)
})
