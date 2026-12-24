import { maps } from './maps.js'

export const units = { i: { cost: 1, name: 'soldado' }, t: { cost: 3, name: 'tanque' }, g: { cost: 2, name: 'artilharia' } }
const kinds = ['i', 't', 'g']
const diceOrder = ['t', 'i', 'g']
const lossOrder = ['i', 'g', 't']
const strength = (t) => t.i + t.g + 2.5 * t.t - (t.hurt ? 1 : 0)

const pick = (list) => list[Math.floor(Math.random() * list.length)]
// Which card a conquest die gives.
export const cardFaces = { 1: 'i', 2: 'i', 3: 'g', 4: 'g', 5: 't', 6: 'x' }
// Clock time given back per battle and per card die, so watching costs nothing.
const BATTLE_MS = 1500
const CARD_MS = 1200
const PLACE_MS = 800
// Conquests in one turn that earn a reinforcement card, and the points it is worth.
export const BOOST_AT = 3
export const BOOST = 3
const die = () => 1 + Math.floor(Math.random() * 6)
const get = (room, id) => room.players.find((p) => p.id === id)
const group = (room, id) => (room.settings.teams ? get(room, id).team : id)
const countries = (g, id) => Object.keys(g.territories).filter((c) => g.territories[c].owner === id)
const adjacent = (room, code) => maps[room.map].territories[code].neighbors
const label = (room, code) => maps[room.map].territories[code].name
const continents = (room) => Object.entries(maps[room.map].continents)
function requireRule(ok, message) {
  if (!ok) throw new Error(message)
}
function log(g, text) {
  g.log.push(text)
  if (g.log.length > 60) g.log.shift()
}
function emit(room, type, data = {}) {
  // The sequence lives in the room so it keeps increasing across rematches.
  room.seq = (room.seq || 0) + 1
  room.game.events.push({ seq: room.seq, type, ...data })
  if (room.game.events.length > 80) room.game.events.shift()
}
function enemies(room, a, b) {
  return (
    group(room, a) !== group(room, b) &&
    !room.game.alliances.some((p) => (p.from === a && p.to === b) || (p.to === a && p.from === b))
  )
}
function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
}

// Keeps the derived fields of a territory consistent after any change.
function sync(t) {
  t.troops = t.i + t.t + t.g
  if (!t.t) t.hurt = false
}
// One hit on a stack: soldiers first, then artillery, tanks last. A tank needs two hits.
function hit(t) {
  const kind = lossOrder.find((k) => t[k])
  if (kind === 't' && !t.hurt) {
    t.hurt = true
    return { lost: null, damaged: true }
  }
  t[kind]--
  if (kind === 't') t.hurt = false
  sync(t)
  return { lost: kind, damaged: false }
}
function moveUnits(source, target, list) {
  const total = kinds.reduce((sum, k) => sum + list[k], 0)
  requireRule(kinds.every((k) => list[k] <= source[k]) && total < source.troops, 'Deixe pelo menos uma unidade na origem.')
  // The damaged tank stays behind unless every tank leaves.
  const carry = source.hurt && list.t > 0 && list.t === source.t
  for (const k of kinds) {
    source[k] -= list[k]
    target[k] += list[k]
  }
  if (carry) {
    source.hurt = false
    target.hurt = true
  }
  sync(source)
  sync(target)
}
function readUnits(list) {
  requireRule(list && typeof list === 'object', 'Informe as unidades.')
  const result = {}
  for (const k of kinds) {
    result[k] = list[k] ?? 0
    requireRule(Number.isSafeInteger(result[k]) && result[k] >= 0, 'Quantidade de unidades inválida.')
  }
  return result
}

export function validTrade(cards) {
  if (cards.length !== 3) return false
  const plain = cards.map((c) => c.kind).filter((k) => k !== 'x')
  const different = new Set(plain).size
  return plain.length < 3 || different === 1 || different === 3
}
export function findTrade(cards) {
  for (let a = 0; a < cards.length; a++)
    for (let b = a + 1; b < cards.length; b++)
      for (let c = b + 1; c < cards.length; c++)
        if (validTrade([cards[a], cards[b], cards[c]])) return [a, b, c]
  return null
}
const nextValue = (value) => (value < 12 ? value + 2 : value === 12 ? 15 : value + 5)

function holdGoal(need) {
  return { type: 'hold', need }
}
function describe(room, mission) {
  const end = ' até o fim da rodada.'
  if (mission.type === 'continents') {
    const [a, b] = mission.keys.map((key) => maps[room.map].continents[key].name)
    return 'Conquiste ' + a + ' e ' + b + end
  }
  if (mission.type === 'eliminate') return 'Elimine o exército de ' + get(room, mission.target).name + end
  if (mission.type === 'fortified')
    return 'Tenha ' + mission.need + ' territórios com pelo menos 2 unidades em cada' + end
  return 'Domine ' + mission.need + ' territórios' + end
}
function createMission(room, side) {
  const g = room.game
  const map = maps[room.map]
  const size = Object.keys(map.territories).length
  const mine = (code) => group(room, g.territories[code].owner) === side
  const initial = Object.keys(map.territories).filter(mine).length
  const { mode } = room.settings
  if (mode === 'world') return holdGoal(size)
  if (mode === 'quick') return holdGoal(Math.min(size, initial + 3))
  const target = (ratio, extra) =>
    Math.min(size, Math.max(initial + Math.ceil(size * extra), Math.ceil(size * ratio)))
  const hold = target(24 / 42, 0.12)
  const pairs = []
  const list = continents(room)
  for (let a = 0; a < list.length; a++)
    for (let b = a + 1; b < list.length; b++) {
      const codes = [...list[a][1].territories, ...list[b][1].territories]
      if (codes.length >= size * 0.25 && codes.length <= size * 0.7 && !codes.every(mine))
        pairs.push([list[a][0], list[b][0]])
    }
  const rivals = room.players.filter((p) => group(room, p.id) !== side)
  const options = ['hold', 'fortified']
  if (pairs.length) options.push('continents')
  // With only two sides, eliminating a rival is just world domination.
  if (new Set(room.players.map((p) => group(room, p.id))).size > 2) options.push('eliminate')
  switch (pick(options)) {
    case 'continents':
      return { type: 'continents', keys: pick(pairs) }
    case 'fortified':
      return { type: 'fortified', need: target(0.48, 0.1) }
    case 'eliminate': {
      const rival = pick(rivals).id
      return { type: 'eliminate', target: rival, need: countries(g, rival).length, fallback: hold }
    }
    default:
      return holdGoal(hold)
  }
}

export function startGame(room) {
  const g = (room.game = {
    territories: {},
    players: {},
    turn: null,
    phase: 'reinforce',
    round: 1,
    version: 2,
    alliances: [],
    offers: [],
    winners: [],
    contenders: [],
    log: [],
    event: null,
    events: [],
    tradeValue: 4,
    placed: [],
    barraged: [],
  })
  const codes = shuffle(Object.keys(maps[room.map].territories))
  codes.forEach((code, i) => {
    g.territories[code] = { owner: room.players[i % room.players.length].id, i: 3, t: 0, g: 0, troops: 3, hurt: false }
  })
  const missions = new Map()
  for (const { id } of room.players) {
    const side = group(room, id)
    if (!missions.has(side)) missions.set(side, createMission(room, side))
    const mission = structuredClone(missions.get(side))
    g.players[id] = { goal: describe(room, mission), progress: { have: 0, need: 0 }, mission, reserve: 0, cards: [], boosts: 0 }
  }
  checkGoals(room)
  begin(room, room.players[0].id)
}

export function reinforcements(room, id) {
  const g = room.game
  const bonus = continents(room)
    .filter(([, c]) => c.territories.every((code) => g.territories[code].owner === id))
    .reduce((sum, [, c]) => sum + c.bonus, 0)
  return Math.max(3, Math.floor(countries(g, id).length / 2)) + bonus
}

function begin(room, id) {
  const g = room.game
  g.turn = id
  g.phase = 'reinforce'
  g.opened = g.deadline = Date.now() + room.settings.seconds * 1000
  g.conquered = false
  g.taken = 0
  g.placed = []
  g.barraged = []
  g.arrived = {}
  g.strikes = 0
  const gain = reinforcements(room, id)
  g.players[id].reserve += gain
  emit(room, 'turn', { player: id, round: g.round })
  log(g, 'Rodada ' + g.round + ' · ' + get(room, id).name + ' recebeu ' + gain + ' reforços.')
}

function progress(room, id) {
  const g = room.game
  const { mission } = g.players[id]
  const side = group(room, id)
  const mine = Object.values(g.territories).filter((t) => group(room, t.owner) === side)
  if (mission.type === 'continents') {
    const codes = mission.keys.flatMap((key) => maps[room.map].continents[key].territories)
    return { have: codes.filter((c) => group(room, g.territories[c].owner) === side).length, need: codes.length }
  }
  if (mission.type === 'eliminate') {
    const left = countries(g, mission.target).length
    return { have: Math.max(0, mission.need - left), need: mission.need }
  }
  if (mission.type === 'fortified') return { have: mine.filter((t) => t.troops >= 2).length, need: mission.need }
  return { have: mine.length, need: mission.need }
}

function checkGoals(room) {
  const g = room.game
  const all = Object.values(g.territories)
  g.contenders = room.players
    .filter(({ id }) => {
      const stats = g.players[id]
      const side = group(room, id)
      // Someone else took the target: the mission turns into holding territories.
      if (stats.mission.type === 'eliminate') {
        const killer = g.players[stats.mission.target]?.eliminatedBy
        if (killer && group(room, killer) !== side) {
          stats.mission = holdGoal(stats.mission.fallback)
          stats.goal = describe(room, stats.mission)
        }
      }
      stats.progress = progress(room, id)
      const own = all.filter((t) => group(room, t.owner) === side).length
      return own > 0 && (own === all.length || stats.progress.have >= stats.progress.need)
    })
    .map((p) => p.id)
}

function worldEvent(room) {
  const g = room.game
  g.event = null
  if (!room.settings.events || Math.random() > 0.55) return
  const code = pick(Object.keys(g.territories))
  const region = label(room, code)
  const kind = pick(['war', 'pandemic', 'wave', 'aid'])
  switch (kind) {
    case 'war':
      g.territories[code].i += 3
      sync(g.territories[code])
      g.event = 'Mobilização de guerra · ' + region + ' recebeu 3 soldados.'
      break
    case 'pandemic':
      for (const t of Object.values(g.territories)) if (t.troops >= 4) hit(t)
      g.event = 'Pandemia · Territórios com 4 ou mais unidades sofreram uma baixa.'
      break
    case 'wave':
      for (const key of [code, ...adjacent(room, code)]) {
        const t = g.territories[key]
        if (t.troops > 1) hit(t)
      }
      g.event = 'Tsunami · ' + region + ' e seus vizinhos sofreram uma baixa onde havia mais de uma unidade.'
      break
    case 'aid':
      for (const p of room.players) if (countries(g, p.id).length) g.players[p.id].reserve += 2
      g.event = 'Ajuda internacional · Mais 2 pontos de reforço para cada exército ativo.'
  }
  emit(room, 'world', { kind, territory: kind === 'war' || kind === 'wave' ? code : null, text: g.event })
  log(g, g.event)
}

function end(room) {
  const g = room.game
  g.placed = []
  checkGoals(room)
  const current = room.players.findIndex((p) => p.id === g.turn)
  const alive = (p) => countries(g, p.id).length
  const next = room.players.slice(current + 1).find(alive)
  if (next) return begin(room, next.id)
  if (g.contenders.length) {
    g.winners = [...g.contenders]
    g.phase = 'finished'
    g.deadline = null
    emit(room, 'victory', { players: [...g.winners] })
    log(g, 'Vitória de ' + g.winners.map((id) => get(room, id).name).join(' e ') + '.')
    return
  }
  g.round++
  g.alliances = g.alliances.filter((a) => a.until >= g.round)
  g.offers = []
  worldEvent(room)
  checkGoals(room)
  begin(room, room.players.find(alive).id)
}

export function timeout(room) {
  const g = room.game
  if (g.phase === 'finished') return
  log(g, 'Tempo esgotado para ' + get(room, g.turn).name + '. Reforços preservados.')
  end(room)
}

function trade(room, id, indexes) {
  const g = room.game
  const stats = g.players[id]
  requireRule(
    Array.isArray(indexes) &&
      indexes.length === 3 &&
      new Set(indexes).size === 3 &&
      indexes.every((i) => Number.isInteger(i) && i >= 0 && i < stats.cards.length),
    'Escolha três cartas da sua mão.',
  )
  const cards = indexes.map((i) => stats.cards[i])
  requireRule(validTrade(cards), 'É preciso ter três cartas iguais ou uma de cada tipo.')
  stats.cards = stats.cards.filter((_, i) => !indexes.includes(i))
  const value = g.tradeValue
  g.tradeValue = nextValue(value)
  stats.reserve += value
  const territory = cards.map((c) => c.territory).find((c) => c && g.territories[c].owner === id) ?? null
  if (territory) {
    g.territories[territory].i += 2
    sync(g.territories[territory])
  }
  emit(room, 'trade', { player: id, value, territory })
  log(
    g,
    get(room, id).name +
      ' trocou cartas por ' +
      value +
      ' pontos de reforço' +
      (territory ? ' e 2 soldados em ' + label(room, territory) : '') +
      '.',
  )
}

function diplomacy(room, id, a) {
  const g = room.game
  const to = a.type === 'offer' ? a.to : a.from
  const sender = get(room, id),
    recipient = get(room, to)
  requireRule(recipient && countries(g, to).length && enemies(room, id, to), 'Aliança indisponível.')
  const index = g.offers.findIndex((o) => o.from === to && o.to === id)
  let rounds = a.rounds
  if (a.type === 'reply') {
    requireRule(index >= 0 && typeof a.accept === 'boolean', 'Proposta inexistente.')
    rounds = g.offers.splice(index, 1)[0].rounds
    if (!a.accept) return
  } else {
    requireRule([1, 2, 3].includes(rounds), 'Escolha de 1 a 3 rodadas.')
    requireRule(index < 0 && !g.offers.some((o) => o.to === to && o.from === id), 'Há uma proposta pendente.')
    if (!recipient.bot) {
      g.offers.push({ from: id, to, rounds })
      return
    }
    // A bot will not enter a truce that prevents it from fighting any opponent.
    requireRule(
      room.players.some((p) => p.id !== id && countries(g, p.id).length && enemies(room, to, p.id)),
      'O bot recusou para não ficar sem adversários.',
    )
  }
  const until = g.round + rounds - 1
  g.alliances.push({ from: id, to, until })
  log(g, sender.name + ' e ' + recipient.name + ' firmaram aliança até a rodada ' + until + '.')
}

// The weakest unit is the one that always stays behind in the origin.
function attackers(t) {
  const pool = { i: t.i, t: t.t, g: t.g }
  pool[lossOrder.find((k) => pool[k])]--
  return pool
}
// The squad for `count` troops: tanks first, then artillery, then soldiers.
export function squadOf(t, count) {
  const pool = attackers(t)
  const squad = { i: 0, t: 0, g: 0 }
  for (const k of ['t', 'g', 'i']) {
    squad[k] = Math.min(pool[k], count)
    count -= squad[k]
  }
  return squad
}
function roll(t, bonus) {
  return diceOrder
    .flatMap((k) => Array(Math.min(3, t[k])).fill(k))
    .slice(0, 3)
    .map((k) => die() + (bonus && k === 't' ? 1 : 0))
    .sort((a, b) => b - a)
}

// One attack is one battle: the squad fights until it conquers or is destroyed.
function battle(room, from, to, count) {
  const g = room.game
  const origin = g.territories[from],
    target = g.territories[to]
  const loser = target.owner
  requireRule(enemies(room, g.turn, loser), 'Não é possível atacar um aliado ou seu próprio território.')
  const squad = { i: 0, t: 0, g: 0, troops: 0, hurt: false }
  moveUnits(origin, squad, squadOf(origin, count))
  g.strikes++
  g.deadline += BATTLE_MS
  const sent = { i: squad.i, t: squad.t, g: squad.g }
  const lostA = { i: 0, t: 0, g: 0 },
    lostD = { i: 0, t: 0, g: 0 }
  const strike = (side, losses) => {
    const { lost } = hit(side)
    if (lost) losses[lost]++
  }
  // At most 3 guns fire, once per origin and turn, before the fight.
  let shots = 0
  if (squad.g && !g.barraged.includes(from)) {
    g.barraged.push(from)
    shots = Math.min(3, squad.g) * 3
    for (let n = 0; n < shots && target.troops; n++) if (die() >= 5) strike(target, lostD)
  }
  while (squad.troops && target.troops) {
    const a = roll(squad, true),
      d = roll(target, false)
    for (let i = 0; i < Math.min(a.length, d.length); i++) a[i] > d[i] ? strike(target, lostD) : strike(squad, lostA)
  }
  const won = !target.troops
  emit(room, 'battle', { from, to, player: g.turn, defender: loser, sent, lostA, lostD, won, shots })
  const sum = (list) => list.i + list.t + list.g
  log(
    g,
    get(room, g.turn).name +
      (won ? ' conquistou ' : ' não conseguiu tomar ') +
      label(room, to) +
      ': perdeu ' +
      sum(lostA) +
      ' e derrubou ' +
      sum(lostD) +
      '.',
  )
  if (!won) return
  target.owner = g.turn
  target.hurt = false
  moveAll(squad, target)
  // At most one card a turn: a coin toss on the 2nd conquest, certain from the 3rd on.
  g.taken++
  if (!g.conquered && (g.taken >= 3 || (g.taken === 2 && Math.random() < 0.5))) {
    g.conquered = true
    g.deadline += CARD_MS
    const value = die()
    const kind = room.settings.soldiersOnly ? 'i' : cardFaces[value]
    const card = { territory: kind === 'x' ? null : to, kind }
    g.players[g.turn].cards.push(card)
    emit(room, 'card', { player: g.turn, to, roll: value, card })
  }
  if (g.taken === BOOST_AT) {
    g.players[g.turn].boosts++
    emit(room, 'boost', { player: g.turn })
    log(g, get(room, g.turn).name + ' ganhou uma carta de reforço.')
  }
  if (!countries(g, loser).length) {
    g.players[loser].eliminatedBy = g.turn
    g.players[g.turn].cards.push(...g.players[loser].cards.splice(0))
    g.players[g.turn].boosts += g.players[loser].boosts
    g.players[loser].boosts = 0
    g.offers = g.offers.filter((o) => o.to !== loser && o.from !== loser)
    g.alliances = g.alliances.filter((o) => o.to !== loser && o.from !== loser)
    emit(room, 'eliminated', { player: loser })
    log(g, get(room, loser).name + ' foi eliminado.')
  }
}
function moveAll(squad, target) {
  for (const k of kinds) target[k] = squad[k]
  target.hurt = squad.hurt
  sync(target)
}

// Number of steps (1 or 2) for a regroup, or 0 when the destination is out of reach.
export function distance(room, from, to, id) {
  if (from === to) return 0
  if (adjacent(room, from).includes(to)) return 1
  const through = adjacent(room, from).some(
    (mid) => room.game.territories[mid].owner === id && adjacent(room, mid).includes(to),
  )
  return through ? 2 : 0
}

export function act(room, id, a) {
  const g = room.game
  requireRule(g.phase !== 'finished' && countries(g, id).length, 'Você não está em jogo.')
  if (['offer', 'reply'].includes(a.type)) return diplomacy(room, id, a)
  requireRule(g.turn === id, 'Aguarde a sua vez.')
  const stats = g.players[id]
  const own = (code) =>
    typeof code === 'string' && Object.hasOwn(g.territories, code) && g.territories[code].owner === id
  const mustTrade = () => stats.cards.length >= 5
  if (g.phase === 'reinforce') {
    if (a.type === 'trade') trade(room, id, a.cards)
    else if (a.type === 'boost') {
      requireRule(stats.boosts > 0, 'Você não tem carta de reforço.')
      stats.boosts--
      stats.reserve += BOOST
      emit(room, 'boosted', { player: id, value: BOOST })
      log(g, get(room, id).name + ' usou uma carta de reforço: mais ' + BOOST + ' pontos.')
    } else if (a.type === 'undo') {
      const last = g.placed.pop()
      requireRule(last, 'Não há reforço para desfazer.')
      const t = g.territories[last.to]
      t[last.unit] -= last.count
      sync(t)
      stats.reserve += units[last.unit].cost * last.count
      // Undoing returns the credit, so it cannot be used to stall the match.
      g.deadline -= PLACE_MS
    } else if (a.type === 'next') {
      requireRule(!mustTrade(), 'Com 5 ou mais cartas é obrigatório trocar.')
      // As in War, the first round is only for placing armies.
      if (g.round === 1) return end(room)
      g.phase = 'attack'
    } else {
      requireRule(
        a.type === 'place' &&
          own(a.to) &&
          Object.hasOwn(units, a.unit) &&
          (a.unit === 'i' || !room.settings.soldiersOnly) &&
          Number.isSafeInteger(a.count) &&
          a.count > 0 &&
          a.count * units[a.unit].cost <= stats.reserve,
        'Distribua os reforços em territórios seus, dentro dos pontos disponíveis.',
      )
      stats.reserve -= a.count * units[a.unit].cost
      g.territories[a.to][a.unit] += a.count
      sync(g.territories[a.to])
      g.placed.push({ to: a.to, unit: a.unit, count: a.count })
      g.deadline += PLACE_MS
      emit(room, 'place', { player: id, to: a.to, unit: a.unit, count: a.count })
    }
  } else if (a.type === 'next') {
    if (g.phase === 'move') return end(room)
    g.phase = 'move'
  } else if (g.phase === 'attack' && a.type === 'attack') {
    requireRule(
      own(a.from) && adjacent(room, a.from).includes(a.to),
      'Escolha uma origem sua e um destino vizinho.',
    )
    requireRule(g.territories[a.from].troops > 1, 'Deixe pelo menos uma unidade na origem.')
    const most = g.territories[a.from].troops - 1
    const count = a.count ?? most
    requireRule(Number.isSafeInteger(count) && count > 0 && count <= most, 'Escolha quantas tropas vão atacar.')
    battle(room, a.from, a.to, count)
  } else {
    requireRule(a.type === 'move' && own(a.from) && own(a.to), 'Movimento inválido.')
    const list = readUnits(a.units)
    const steps = distance(room, a.from, a.to, id)
    requireRule(steps && kinds.some((k) => list[k]), 'Escolha unidades e um destino ao alcance.')
    requireRule(steps === 1 || (!list.i && !list.g), 'Só tanques avançam 2 territórios.')
    // Each unit moves once: whoever arrived this turn stays where it is.
    g.arrived ||= {}
    const came = g.arrived[a.from]
    requireRule(!came || kinds.every((k) => list[k] <= g.territories[a.from][k] - came[k]), 'Essas tropas já se moveram neste turno.')
    moveUnits(g.territories[a.from], g.territories[a.to], list)
    g.phase = 'move'
    const landed = (g.arrived[a.to] ||= { i: 0, t: 0, g: 0 })
    for (const k of kinds) landed[k] += list[k]
    emit(room, 'move', { from: a.from, to: a.to, player: id, units: list })
    const total = list.i + list.t + list.g
    log(g, get(room, id).name + ' moveu ' + total + ' unidade(s) para ' + label(room, a.to) + '.')
  }
  checkGoals(room)
}

const hostile = (room, id, code) =>
  adjacent(room, code).filter((to) => enemies(room, id, room.game.territories[to].owner))

// How much a bot wants a territory: its mission, continent bonuses and weak spots.
function desire(room, id, code) {
  const g = room.game
  const { mission } = g.players[id]
  const owner = g.territories[code].owner
  let score = 0
  for (const [key, continent] of continents(room)) {
    if (!continent.territories.includes(code)) continue
    const share = continent.territories.filter((c) => g.territories[c].owner === id).length / continent.territories.length
    score += share * 3
    if (continent.territories.every((c) => g.territories[c].owner === owner)) score += 2
    if (mission.type === 'continents' && mission.keys.includes(key)) score += 4
  }
  if (mission.type === 'eliminate' && mission.target === owner) score += 4
  return score
}
function attackOptions(room, id) {
  const g = room.game
  return countries(g, id)
    .flatMap((from) =>
      hostile(room, id, from).map((to) => {
        const origin = g.territories[from]
        const advantage = strength(origin) - 1 + origin.g - strength(g.territories[to])
        return { from, to, advantage, score: advantage + desire(room, id, to) / 2 }
      }),
    )
    .sort((a, b) => b.score - a.score)
}

function botPlace(room, id) {
  const g = room.game
  const { reserve } = g.players[id]
  const options = attackOptions(room, id)
  const to = options[0]?.from ?? pick(countries(g, id))
  const t = g.territories[to]
  let unit = 'i'
  let count = reserve
  if (room.settings.soldiersOnly) unit = 'i'
  else if (reserve >= units.t.cost && t.t * 3 <= t.i) {
    unit = 't'
    count = Math.max(1, Math.floor(reserve / 6))
  } else if (reserve >= units.g.cost && t.g * 4 <= t.i) {
    unit = 'g'
    count = Math.max(1, Math.floor(reserve / 8))
  }
  act(room, id, { type: 'place', to, unit, count })
}

// Every unit except the weakest one, which holds the territory.
const spare = (t) => attackers(t)

// Sends idle troops from the interior towards the closest front.
function botMove(room, id) {
  const g = room.game
  const mine = countries(g, id)
  const depth = new Map(mine.filter((c) => hostile(room, id, c).length).map((c) => [c, 0]))
  for (const [code, value] of depth)
    for (const next of adjacent(room, code))
      if (g.territories[next].owner === id && !depth.has(next)) depth.set(next, value + 1)
  const idle = mine
    .filter((c) => depth.get(c) > 0 && g.territories[c].troops > 1)
    .sort((a, b) => strength(g.territories[b]) - strength(g.territories[a]))
  for (const from of idle) {
    const list = spare(g.territories[from])
    if (list.t && depth.get(from) === 2) {
      const front = mine.find((c) => depth.get(c) === 0 && distance(room, from, c, id) === 2)
      if (front) return act(room, id, { type: 'move', from, to: front, units: { i: 0, t: list.t, g: 0 } })
    }
    const to = adjacent(room, from).find((c) => depth.get(c) === depth.get(from) - 1)
    if (to) return act(room, id, { type: 'move', from, to, units: list })
  }
  act(room, id, { type: 'next' })
}

// Performs exactly one action for the current player so that humans can follow along.
export function botStep(room) {
  const g = room.game
  if (g.phase === 'finished') return
  const id = g.turn
  const stats = g.players[id]
  if (g.phase === 'reinforce') {
    const cards = findTrade(stats.cards)
    if (cards) return act(room, id, { type: 'trade', cards })
    if (stats.boosts) return act(room, id, { type: 'boost' })
    if (stats.reserve) return botPlace(room, id)
    return act(room, id, { type: 'next' })
  }
  if (g.phase === 'attack') {
    // The cap is only a safety net: every battle already costs somebody a unit.
    const best = g.strikes < 25 && attackOptions(room, id).find(
      ({ from, advantage }) => g.territories[from].troops > 1 && (advantage >= 2 || (advantage >= 1 && g.territories[from].troops > 4)),
    )
    if (best) return act(room, id, { type: 'attack', from: best.from, to: best.to })
    return act(room, id, { type: 'next' })
  }
  if (Object.keys(g.arrived || {}).length) return act(room, id, { type: 'next' })
  botMove(room, id)
}

export function botTurn(room) {
  const g = room.game
  const { turn, round } = g
  for (let i = 0; i < 500 && g.phase !== 'finished' && g.turn === turn && g.round === round; i++) botStep(room)
}
