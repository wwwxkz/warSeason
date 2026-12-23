import test from 'node:test'
import assert from 'node:assert/strict'
import { maps } from '../maps.js'
import { startGame, act, botTurn, timeout } from '../engine.js'
import { advance, createRoom, view } from '../rooms.js'

function match(map = 'world', n = 3, teams = false) {
  const room = createRoom('TEST12')
  room.map = map
  room.settings = { teams, events: false, seconds: 60 }
  room.players = Array.from({ length: n }, (_, i) => ({
    name: 'Jogador ' + i,
    id: String(i),
    team: String(i % 2),
    bot: false,
  }))
  startGame(room)
  return room
}
function own(g, id) {
  return Object.keys(g.territories).find((c) => g.territories[c].owner === id)
}
function issue(room, type, params = {}, id = room.game.turn) {
  act(room, id, { type, ...params })
}
function place(room) {
  const g = room.game
  issue(room, 'place', { to: own(g, g.turn), count: g.players[g.turn].reserve })
}
test('Mapas conexos, sem fronteiras duplicadas, reflexivas ou unidirecionais', () => {
  for (const [key, map] of Object.entries(maps)) {
    const keys = Object.keys(map.territories)
    assert.equal(keys.length, key === 'americas' ? 13 : 42)
    const seen = new Set([keys[0]])
    for (const code of seen) {
      const list = map.territories[code].neighbors
      assert.equal(new Set(list).size, list.length)
      for (const adjacent of list) {
        assert.notEqual(adjacent, code)
        assert.ok(map.territories[adjacent].neighbors.includes(code))
        seen.add(adjacent)
      }
    }
    assert.equal(seen.size, keys.length)
  }
})
test('Reserva mantida quando o relógio expira, ações inválidas e fora de turno rejeitadas', () => {
  const r = match('world', 2),
    g = r.game,
    to = own(g, '0')
  const earned = g.players[0].reserve
  for (const count of [-1, 0, 1.2, Infinity, null, '1', earned + 1])
    assert.throws(() => issue(r, 'place', { to, count }))
  assert.throws(() => issue(r, 'place', { to, count: 1 }, '1'))
  assert.throws(() => issue(r, 'place', { to: 'constructor', count: 1 }))
  assert.throws(() => issue(r, 'next'))
  issue(r, 'place', { to, count: 1 })
  assert.equal(advance(r, g.deadline - 1), false)
  assert.equal(advance(r, g.deadline), true)
  assert.equal(g.turn, '1')
  timeout(r)
  assert.equal(g.players[0].reserve, earned * 2 - 1)
  assert.equal(g.round, 2)
})
test('Conquista, transferência, remanejamento e carta ao fim do turno', (t) => {
  const r = match(),
    g = r.game
  place(r)
  const [from, to] = ['BR', 'PE']
  g.territories.BR = { owner: '0', troops: 7 }
  g.territories.PE = { owner: '1', troops: 1 }
  assert.throws(() => issue(r, 'attack', { from, to: 'JP' }))
  const rolls = [0.99, 0.99, 0.99, 0.01]
  t.mock.method(Math, 'random', () => rolls.shift() ?? 0.01)
  issue(r, 'attack', { from, to, all: true })
  assert.equal(g.territories.PE.owner, '0')
  assert.equal(g.pending.max, 5)
  assert.throws(() => issue(r, 'next'))
  assert.throws(() => issue(r, 'transfer', { count: 6 }))
  issue(r, 'transfer', { count: 5 })
  assert.equal(g.territories.BR.troops, 1)
  assert.throws(() => issue(r, 'attack', { from, to: 'AG' }))
  issue(r, 'next')
  assert.throws(() => issue(r, 'move', { from: to, to: from, count: 6 }))
  issue(r, 'move', { from: to, to: from, count: 5 })
  assert.equal(g.territories.PE.troops, 1)
  assert.equal(g.turn, '1')
  assert.equal(g.players[0].cards.length, 1)
})
test('Missões compartilhadas, acordos temporários, privacidade e proteção de aliados', () => {
  const r = match('classic', 4, true),
    g = r.game
  assert.equal(g.players[0].goal, g.players[2].goal)
  assert.equal(view(r, '0').game.players[1].goal, undefined)
  assert.equal(view(r, '0').game.players[1].minimum, undefined)
  assert.equal(view(r, '0').game.players[1].cards, undefined)
  issue(r, 'offer', { to: '1', rounds: 2 })
  assert.throws(() => issue(r, 'offer', { to: '1', rounds: 1 }))
  issue(r, 'reply', { from: '0', accept: true }, '1')
  place(r)
  g.territories.BR.owner = '0'
  g.territories.AR.owner = '1'
  g.territories.PE.owner = '2'
  for (const to of ['AR', 'PE']) assert.throws(() => issue(r, 'attack', { from: 'BR', to }))
  for (let i = 0; i < 4; i++) timeout(r)
  assert.equal(g.alliances.length, 1)
  for (let i = 0; i < 4; i++) timeout(r)
  assert.equal(g.alliances.length, 0)
})
test('Vitória somente depois do último turno e da reavaliação das missões', () => {
  const r = match('world', 2),
    g = r.game
  g.players[0].needed = 21
  g.players[0].minimum = 1
  timeout(r)
  assert.deepEqual(g.contenders, ['0'])
  assert.deepEqual(g.winners, [])
  const code = own(g, '0')
  g.territories[code].owner = '1'
  timeout(r)
  assert.deepEqual(g.winners, [])
  g.territories[code].owner = '0'
  timeout(r)
  timeout(r)
  assert.equal(g.phase, 'finished')
  assert.deepEqual(g.winners, ['0'])
})
test('Trocas, eventos e cartas não duplicadas', (t) => {
  const r = match('americas', 2),
    g = r.game
  r.settings.events = true
  const reserve = g.players[0].reserve
  g.players[0].cards = ['Infantaria', 'Artilharia', 'Cavalaria']
  issue(r, 'trade')
  assert.equal(g.players[0].reserve, reserve + 5)
  assert.throws(() => issue(r, 'trade'))
  t.mock.method(Math, 'random', () => 0.01)
  timeout(r)
  timeout(r)
  assert.ok(g.event)
})
test('Simulação com bots, equipes e todos os mapas mantém guarnições e avança até a vitória', () => {
  for (const map of Object.keys(maps))
    for (let n = 2; n <= 6; n++) {
      const r = match(map, n, n > 3),
        g = r.game
      r.settings.events = true
      for (let i = 0; i < 500 && !g.winners.length; i++) {
        botTurn(r)
        for (const t of Object.values(g.territories)) assert.ok(t.troops >= 1 && Number.isInteger(t.troops))
      }
      assert.ok(g.winners.length, map + ' ' + n)
      assert.equal(g.phase, 'finished')
    }
})
test('Objetivos rápido e domínio total usam o tamanho do mapa e contam a equipe inteira', () => {
  for (const mode of ['world', 'quick']) {
    const r = match('americas', 5, true)
    r.settings.mode = mode
    startGame(r)
    const g = r.game
    for (const p of r.players) {
      const initial = Object.values(g.territories).filter(
        (t) => r.players[Number(t.owner)].team === p.team,
      ).length
      assert.equal(g.players[p.id].needed, mode === 'world' ? 13 : initial + 3)
    }
    for (const t of Object.values(g.territories)) t.owner = '0'
    timeout(r)
    assert.deepEqual(g.winners, ['0', '2', '4'])
  }
})
