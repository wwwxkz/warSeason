import test from 'node:test'
import assert from 'node:assert/strict'
import { maps } from '../maps.js'
import { startGame, act, botStep, botTurn, timeout, validTrade } from '../engine.js'
import { advance, createRoom, view } from '../rooms.js'

function match(map = 'world', n = 3, teams = false, mode = 'mission') {
  const room = createRoom('TEST12')
  room.map = map
  room.settings = { teams, events: false, seconds: 60, mode }
  room.players = Array.from({ length: n }, (_, i) => ({
    name: 'Jogador ' + i,
    id: String(i),
    team: String(i % 2),
    bot: false,
  }))
  startGame(room)
  return room
}
const own = (g, id) => Object.keys(g.territories).find((c) => g.territories[c].owner === id)
const issue = (room, type, params = {}, id = room.game.turn) => act(room, id, { type, ...params })
function set(g, code, owner, i = 0, t = 0, gun = 0, hurt = false) {
  g.territories[code] = { owner, i, t, g: gun, troops: i + t + gun, hurt }
}
// Deterministic dice: each number is the face of the next die.
function faces(t, ...values) {
  // Mocking twice without restoring would leave the first fake in place.
  t.mock.restoreAll()
  const queue = values.map((v) => (v - 1) / 6 + 0.01)
  t.mock.method(Math, 'random', () => queue.shift() ?? 0.01)
}
const events = (g, type) => g.events.filter((e) => e.type === type)
function toAttack(room) {
  room.game.round = 2 // the first round is only for placing
  issue(room, 'next')
}
function invariant(g) {
  for (const t of Object.values(g.territories)) {
    assert.equal(t.troops, t.i + t.t + t.g)
    assert.ok(t.troops >= 1)
    assert.ok([t.i, t.t, t.g].every((n) => Number.isInteger(n) && n >= 0))
    assert.ok(!t.hurt || t.t > 0)
  }
  g.events.reduce((last, e) => (assert.ok(e.seq > last), e.seq), 0)
  assert.ok(g.events.length <= 80)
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
test('Continentes cobrem cada território exatamente uma vez', () => {
  for (const map of Object.values(maps)) {
    const list = Object.values(map.continents)
    for (const c of list) assert.ok(c.name && c.bonus > 0 && c.territories.length)
    assert.deepEqual(list.flatMap((c) => c.territories).sort(), Object.keys(map.territories).sort())
  }
})
test('Distribuição inicial e bônus de continente', () => {
  const r = match('americas', 2),
    g = r.game
  for (const t of Object.values(g.territories)) assert.deepEqual([t.i, t.t, t.g, t.troops], [3, 0, 0, 3])
  for (const code of Object.keys(g.territories)) g.territories[code].owner = '0'
  for (const code of maps.americas.continents.southAmerica.territories) g.territories[code].owner = '1'
  timeout(r)
  assert.equal(g.turn, '1')
  assert.equal(g.players[1].reserve, 3 + 2)
})
test('Primeira rodada só reforça, e cada tropa se move uma vez', () => {
  const r = match('americas', 2),
    g = r.game
  issue(r, 'next')
  assert.deepEqual([g.turn, g.phase], ['1', 'reinforce'])
  issue(r, 'next')
  assert.equal(g.round, 2)
  issue(r, 'next')
  set(g, 'BR', '0', 4)
  set(g, 'AR', '0', 1)
  const to = maps.americas.territories.AR.neighbors.find((c) => c !== 'BR')
  set(g, to, '0', 1)
  const units = { i: 2, t: 0, g: 0 }
  issue(r, 'move', { from: 'BR', to: 'AR', units })
  assert.deepEqual([g.turn, g.phase], ['0', 'move'])
  assert.throws(() => issue(r, 'move', { from: 'AR', to, units: { i: 2, t: 0, g: 0 } }))
  issue(r, 'move', { from: 'BR', to: 'AR', units: { i: 1, t: 0, g: 0 } })
  issue(r, 'next')
  assert.equal(g.turn, '1')
})
test('Compra de unidades por pontos, desfazer e passar guardando reserva', () => {
  const r = match('world', 2),
    g = r.game,
    to = own(g, '0')
  g.players[0].reserve = 10
  for (const count of [-1, 0, 1.2, Infinity, null, '1', 11])
    assert.throws(() => issue(r, 'place', { to, unit: 'i', count }))
  assert.throws(() => issue(r, 'place', { to, unit: 'x', count: 1 }))
  assert.throws(() => issue(r, 'place', { to, unit: 't', count: 4 }))
  assert.throws(() => issue(r, 'place', { to: 'constructor', unit: 'i', count: 1 }))
  assert.throws(() => issue(r, 'place', { to, unit: 'i', count: 1 }, '1'))
  assert.throws(() => issue(r, 'undo'))
  issue(r, 'place', { to, unit: 't', count: 2 })
  issue(r, 'place', { to, unit: 'g', count: 1 })
  assert.deepEqual([g.players[0].reserve, g.territories[to].t, g.territories[to].g], [2, 2, 1])
  issue(r, 'undo')
  issue(r, 'undo')
  assert.deepEqual([g.players[0].reserve, g.territories[to].troops], [10, 3])
  assert.equal(events(g, 'place').length, 2)
  issue(r, 'place', { to, unit: 'i', count: 1 })
  g.round = 2
  issue(r, 'next')
  assert.equal(g.phase, 'attack')
  assert.equal(g.players[0].reserve, 9)
  assert.throws(() => issue(r, 'undo'))
  invariant(g)
})
test('Relógio preserva a reserva', () => {
  const r = match('world', 2),
    g = r.game
  const earned = g.players[0].reserve
  assert.equal(advance(r, g.deadline - 1), false)
  assert.equal(advance(r, g.deadline), true)
  assert.equal(g.turn, '1')
  timeout(r)
  assert.equal(g.players[0].reserve, earned * 2)
  assert.equal(g.round, 2)
})
test('Batalha única: conquista, ocupação, dado da carta e tempo devolvido', (t) => {
  const r = match(),
    g = r.game
  toAttack(r)
  set(g, 'BR', '0', 5, 1)
  set(g, 'PE', '1', 1)
  const before = g.deadline
  assert.throws(() => issue(r, 'attack', { from: 'BR', to: 'JP' }))
  for (const count of [0, 6, -1, 1.5, '2']) assert.throws(() => issue(r, 'attack', { from: 'BR', to: 'PE', count }))
  g.taken = 2 // third conquest of the turn: the card is certain
  // Tank 6+1 and soldier 6 against 1, then 5 on the card die.
  faces(t, 6, 6, 1, 5)
  issue(r, 'attack', { from: 'BR', to: 'PE', count: 2 })
  const [e] = events(g, 'battle')
  assert.deepEqual([e.sent, e.lostA, e.lostD, e.won], [{ i: 1, t: 1, g: 0 }, { i: 0, t: 0, g: 0 }, { i: 1, t: 0, g: 0 }, true])
  assert.deepEqual([g.territories.PE.owner, g.territories.PE.i, g.territories.PE.t, g.territories.BR.troops], ['0', 1, 1, 4])
  assert.deepEqual(g.players[0].cards, [{ territory: 'PE', kind: 't' }])
  assert.ok(g.deadline > before)
  invariant(g)
})
test('Ataque repelido perde só o que foi enviado, e empate é da defesa', (t) => {
  const r = match(),
    g = r.game
  toAttack(r)
  set(g, 'BR', '0', 5)
  set(g, 'PE', '1', 3)
  faces(t, 4, 4, 4, 4, 4)
  issue(r, 'attack', { from: 'BR', to: 'PE', count: 2 })
  assert.equal(events(g, 'battle')[0].won, false)
  assert.deepEqual([g.territories.BR.troops, g.territories.PE.troops], [3, 3])
  assert.equal(g.players[0].cards.length, 0)
})
test('Artilharia: até 3 peças atiram, uma vez por origem no turno', (t) => {
  const r = match(),
    g = r.game
  toAttack(r)
  set(g, 'BR', '0', 5, 0, 6)
  set(g, 'PE', '1', 20)
  faces(t, ...Array(80).fill(1))
  issue(r, 'attack', { from: 'BR', to: 'PE', count: 4 })
  issue(r, 'attack', { from: 'BR', to: 'PE', count: 2 })
  assert.deepEqual(events(g, 'battle').map((e) => e.shots), [9, 0])
})
test('Carta só na terceira conquista se a moeda da segunda falhar, e a terceira conquista dá uma carta de reforço', (t) => {
  const r = match(),
    g = r.game
  toAttack(r)
  for (const code of Object.keys(g.territories)) set(g, code, '1', 1)
  set(g, 'BR', '0', 20)
  const near = maps.world.territories.BR.neighbors.slice(0, 3)
  for (const [n, to] of near.entries()) {
    // On the second conquest the last face is the coin: 6 is a miss.
    faces(t, 6, 6, 6, 1, ...(n === 1 ? [6] : [1]))
    issue(r, 'attack', { from: 'BR', to, count: 3 })
    assert.equal(g.players[0].cards.length, n < 2 ? 0 : 1)
  }
  assert.equal(g.players[0].cards.length, 1)
  assert.equal(g.players[0].boosts, 1)
  assert.throws(() => issue(r, 'boost'))
  g.phase = 'reinforce'
  const { reserve } = g.players[0]
  issue(r, 'boost')
  assert.deepEqual([g.players[0].reserve - reserve, g.players[0].boosts], [3, 0])
  assert.throws(() => issue(r, 'boost'))
})
test('Só soldados: sem tanque nem artilharia, e toda carta é de soldado', (t) => {
  const r = match(),
    g = r.game
  r.settings.soldiersOnly = true
  const to = own(g, '0')
  for (const unit of ['t', 'g']) assert.throws(() => issue(r, 'place', { to, unit, count: 1 }))
  toAttack(r)
  set(g, 'BR', '0', 5)
  set(g, 'PE', '1', 1)
  g.taken = 2
  faces(t, 6, 6, 6, 1, 6)
  issue(r, 'attack', { from: 'BR', to: 'PE', count: 3 })
  assert.deepEqual(g.players[0].cards, [{ territory: 'PE', kind: 'i' }])
})
test('Somente tanques avançam 2 territórios, por território próprio', () => {
  const r = match(),
    g = r.game
  toAttack(r)
  for (const code of Object.keys(g.territories)) set(g, code, '1', 1)
  // AR - BR - AG, with no direct AR - AG border.
  set(g, 'AR', '0', 2, 2)
  set(g, 'BR', '1', 1)
  set(g, 'AG', '0', 1)
  const units = { i: 0, t: 2, g: 0 }
  assert.throws(() => issue(r, 'move', { from: 'AR', to: 'AG', units }))
  g.territories.BR.owner = '0'
  assert.throws(() => issue(r, 'move', { from: 'AR', to: 'AG', units: { i: 1, t: 1, g: 0 } }))
  issue(r, 'move', { from: 'AR', to: 'AG', units })
  assert.equal(g.territories.AG.t, 2)
})
test('Trocas: regras, valor progressivo, bônus de território e troca obrigatória', () => {
  const card = (kind, territory = null) => ({ kind, territory })
  assert.ok(validTrade([card('i'), card('i'), card('i')]))
  assert.ok(validTrade([card('i'), card('t'), card('g')]))
  assert.ok(validTrade([card('i'), card('i'), card('x')]))
  assert.ok(validTrade([card('i'), card('t'), card('x')]))
  assert.ok(!validTrade([card('i'), card('i'), card('t')]))
  const r = match('americas', 2),
    g = r.game,
    to = own(g, '0')
  const stats = g.players[0]
  const values = []
  for (let n = 0; n < 9; n++) {
    stats.cards = [card('i', to), card('t', to), card('g')]
    const reserve = stats.reserve
    const soldiers = g.territories[to].i
    issue(r, 'trade', { cards: [0, 1, 2] })
    values.push(stats.reserve - reserve)
    assert.equal(g.territories[to].i, soldiers + 2)
  }
  assert.deepEqual(values, [4, 6, 8, 10, 12, 15, 20, 25, 30])
  assert.equal(g.tradeValue, 35)
  stats.cards = [card('i'), card('i'), card('i'), card('t'), card('t')]
  for (const cards of [[0, 0, 1], [0, 1, 9], [0, 1, 3], 'x']) assert.throws(() => issue(r, 'trade', { cards }))
  assert.throws(() => issue(r, 'next'))
  issue(r, 'place', { to, unit: 'i', count: stats.reserve })
  assert.equal(g.phase, 'reinforce')
  issue(r, 'trade', { cards: [0, 1, 2] })
  assert.equal(events(g, 'trade').at(-1).territory, null)
  g.round = 2
  issue(r, 'next')
  assert.equal(g.phase, 'attack')
})
test('Eliminação entrega as cartas', (t) => {
  const r = match('americas', 3),
    g = r.game
  timeout(r)
  for (const code of Object.keys(g.territories)) set(g, code, '1', 3)
  set(g, 'PE', '0', 1)
  g.players[0].cards = [{ kind: 'i', territory: null }]
  g.players[1].cards = []
  toAttack(r)
  g.taken = 2
  faces(t, 6, 6, 1)
  issue(r, 'attack', { from: 'BR', to: 'PE' })
  assert.equal(g.players[1].cards.length, 2)
  assert.deepEqual(events(g, 'eliminated')[0].player, '0')
})
test('Missões: tipos variados, progresso e queda para territórios se outro eliminar o alvo', () => {
  const seen = new Set()
  for (let i = 0; i < 100; i++) {
    const g = match('world', 4).game
    for (const p of Object.values(g.players)) {
      seen.add(p.mission.type)
      assert.ok(p.goal.endsWith('.') && p.progress.have < p.progress.need)
    }
    assert.deepEqual(g.contenders, [])
  }
  assert.deepEqual([...seen].sort(), ['continents', 'eliminate', 'fortified', 'hold'])
  const r = match('world', 3),
    g = r.game
  g.players[0].mission = { type: 'eliminate', target: '2', need: 14, fallback: 24 }
  g.players[1].eliminatedBy = null
  g.players[2].eliminatedBy = '1'
  for (const t of Object.values(g.territories)) if (t.owner === '2') t.owner = '1'
  timeout(r)
  assert.equal(g.players[0].mission.type, 'hold')
  assert.equal(g.players[0].progress.need, 24)
  assert.ok(g.players[0].goal.includes('24'))
  g.players[1].mission = { type: 'continents', keys: ['europe', 'africa'] }
  for (const key of ['europe', 'africa'])
    for (const code of maps.world.continents[key].territories) g.territories[code].owner = '1'
  timeout(r)
  assert.deepEqual(g.players[1].progress, { have: 13, need: 13 })
  assert.ok(g.contenders.includes('1'))
})
test('Missões compartilhadas, acordos temporários, privacidade e proteção de aliados', () => {
  const r = match('classic', 4, true),
    g = r.game
  assert.equal(g.players[0].goal, g.players[2].goal)
  for (const key of ['goal', 'progress', 'cards', 'mission'])
    assert.equal(view(r, '0').game.players[1][key], undefined)
  issue(r, 'offer', { to: '1', rounds: 2 })
  assert.throws(() => issue(r, 'offer', { to: '1', rounds: 1 }))
  issue(r, 'reply', { from: '0', accept: true }, '1')
  toAttack(r)
  g.round = 1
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
  g.players[0].mission = { type: 'hold', need: 21 }
  g.players[1].mission = { type: 'hold', need: 42 }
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
  assert.deepEqual(events(g, 'victory')[0].players, ['0'])
})
test('Eventos mundiais respeitam os tipos de unidade', (t) => {
  const r = match('americas', 2),
    g = r.game
  r.settings.events = true
  const seen = new Set()
  for (let i = 0; i < 200 && seen.size < 4; i++) {
    for (const code of Object.keys(g.territories)) set(g, code, g.territories[code].owner, 0, 4)
    g.players[0].mission = g.players[1].mission = { type: 'hold', need: 99 }
    timeout(r)
    timeout(r)
    for (const e of events(g, 'world')) seen.add(e.kind)
    invariant(g)
  }
  assert.deepEqual([...seen].sort(), ['aid', 'pandemic', 'war', 'wave'])
})
test('Passo de bot faz uma única ação e usa todos os tipos de unidade', () => {
  const r = match('world', 2),
    g = r.game
  g.players[0].reserve = 30
  const used = new Set()
  for (let i = 0; i < 20 && g.players[0].reserve; i++) {
    const before = g.events.length
    botStep(r)
    assert.equal(g.events.length, before + 1)
    used.add(g.events.at(-1).unit)
  }
  assert.deepEqual([...used].sort(), ['g', 'i', 't'])
})
test('Simulação com bots, equipes e todos os mapas mantém guarnições e chega à vitória', () => {
  for (const map of Object.keys(maps))
    for (const mode of ['mission', 'world', 'quick'])
      for (let n = 2; n <= 6; n++) {
        const r = match(map, n, n > 3, mode),
          g = r.game
        r.settings.events = true
        for (let i = 0; i < 3000 && !g.winners.length; i++) {
          botTurn(r)
          invariant(g)
        }
        assert.ok(g.winners.length, map + ' ' + mode + ' ' + n + ' rodada ' + g.round)
        assert.equal(g.phase, 'finished')
      }
})
test('Objetivos rápido e domínio total usam o tamanho do mapa e contam a equipe inteira', () => {
  for (const mode of ['world', 'quick']) {
    const r = match('americas', 5, true, mode)
    const g = r.game
    for (const p of r.players) {
      const initial = Object.values(g.territories).filter(
        (t) => r.players[Number(t.owner)].team === p.team,
      ).length
      assert.equal(g.players[p.id].progress.need, mode === 'world' ? 13 : initial + 3)
    }
    for (const t of Object.values(g.territories)) t.owner = '0'
    timeout(r)
    assert.deepEqual(g.winners, ['0', '2', '4'])
  }
})
test('Colocar tropas devolve o tempo da animação, e desfazer o retira', () => {
  const r = match(),
    g = r.game,
    before = g.deadline
  issue(r, 'place', { to: own(g, '0'), unit: 'i', count: 1 })
  assert.equal(g.deadline - before, 800)
  issue(r, 'undo')
  assert.equal(g.deadline, before)
})
