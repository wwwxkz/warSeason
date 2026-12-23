import { maps } from './maps.js'

const types = ['Infantaria', 'Cavalaria', 'Artilharia']
const pick = (list) => list[Math.floor(Math.random() * list.length)]
const get = (room, id) => room.players.find((p) => p.id === id)
const group = (room, id) => (room.settings.teams ? get(room, id).team : id)
const countries = (g, id) => Object.keys(g.territories).filter((c) => g.territories[c].owner === id)
const adjacent = (room, code) => maps[room.map].territories[code].neighbors
const label = (room, code) => maps[room.map].territories[code].name
function requireRule(ok, message) {
  if (!ok) throw new Error(message)
}
function log(g, text) {
  g.log.push(text)
  if (g.log.length > 60) g.log.shift()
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

export function startGame(room) {
  const g = (room.game = {
    territories: {},
    players: {},
    turn: null,
    phase: 'reinforce',
    round: 1,
    pending: null,
    alliances: [],
    offers: [],
    winners: [],
    contenders: [],
    log: [],
    event: null,
  })
  const deck = shuffle(Object.keys(maps[room.map].territories))
  deck.forEach((code, i) => {
    g.territories[code] = { owner: room.players[i % room.players.length].id, troops: 3 }
  })
  // No side can win on the initial deal, even with uneven teams on the small map.
  const goals = new Map()
  for (const { id } of room.players) {
    const side = group(room, id)
    if (!goals.has(side)) {
      const initial = deck.filter((c) => group(room, g.territories[c].owner) === side).length
      const fortified = !['world', 'quick'].includes(room.settings.mode) && Math.random() < 0.5
      const needed =
        room.settings.mode === 'world'
          ? deck.length
          : room.settings.mode === 'quick'
            ? Math.min(deck.length, initial + 3)
            : Math.min(
                deck.length,
                Math.max(
                  initial + Math.ceil(deck.length * 0.12),
                  Math.ceil(deck.length * (fortified ? 0.48 : 24 / 42)),
                ),
              )
      const goal =
        'Domine ' +
        needed +
        ' territórios' +
        (fortified ? ' com pelo menos 2 tropas em cada' : '') +
        ' até o fim da rodada.'
      goals.set(side, { goal, needed, minimum: fortified ? 2 : 1 })
    }
    g.players[id] = { ...goals.get(side), reserve: 0, cards: [] }
  }
  begin(room, room.players[0].id)
}

function begin(room, id) {
  const g = room.game
  g.turn = id
  g.phase = 'reinforce'
  g.deadline = Date.now() + room.settings.seconds * 1000
  g.conquered = false
  const gain = Math.max(3, Math.floor(countries(g, id).length / 3))
  g.players[id].reserve += gain
  log(g, 'Rodada ' + g.round + ' · ' + get(room, id).name + ' recebeu ' + gain + ' reforços.')
}

function checkGoals(room) {
  const g = room.game
  const all = Object.values(g.territories)
  g.contenders = room.players
    .filter(({ id }) => {
      const stats = g.players[id]
      const own = all.filter((t) => group(room, t.owner) === group(room, id))
      return own.length === all.length || own.filter((t) => t.troops >= stats.minimum).length >= stats.needed
    })
    .map((p) => p.id)
}

function worldEvent(room) {
  const g = room.game
  g.event = null
  if (!room.settings.events || Math.random() > 0.55) return
  const code = pick(Object.keys(g.territories))
  const region = label(room, code)
  switch (pick(['war', 'pandemic', 'wave', 'aid'])) {
    case 'war':
      g.territories[code].troops += 3
      g.event = 'Mobilização de guerra · ' + region + ' recebeu 3 tropas.'
      break
    case 'pandemic':
      for (const t of Object.values(g.territories)) if (t.troops >= 4) t.troops--
      g.event = 'Pandemia · Territórios com 4 ou mais tropas perderam uma.'
      break
    case 'wave':
      for (const key of [code, ...adjacent(room, code)]) {
        const t = g.territories[key]
        t.troops = Math.max(1, t.troops - 1)
      }
      g.event = 'Tsunami · ' + region + ' e seus vizinhos perderam uma tropa onde havia mais de uma.'
      break
    case 'aid':
      for (const p of room.players) if (countries(g, p.id).length) g.players[p.id].reserve += 2
      g.event = 'Ajuda internacional · Mais 2 reforços para cada exército ativo.'
  }
  log(g, g.event)
}

function end(room) {
  const g = room.game
  g.pending = null
  if (g.conquered) {
    g.players[g.turn].cards.push(pick(types))
    log(g, get(room, g.turn).name + ' ganhou uma carta.')
  }
  checkGoals(room)
  const current = room.players.findIndex((p) => p.id === g.turn)
  const alive = (p) => countries(g, p.id).length
  const next = room.players.slice(current + 1).find(alive)
  if (next) return begin(room, next.id)
  if (g.contenders.length) {
    g.winners = [...g.contenders]
    g.phase = 'finished'
    g.deadline = null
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

function trade(cards) {
  const trio = types.find((type) => cards.filter((c) => c === type).length >= 3)
  const cost = trio ? [trio, trio, trio] : types
  if (!cost.every((c) => cards.includes(c))) return false
  for (const c of cost) cards.splice(cards.indexOf(c), 1)
  return true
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

const dice = (n) =>
  Array.from({ length: Math.min(3, n) }, () => 1 + Math.floor(Math.random() * 6)).sort((a, b) => b - a)
function battle(room, from, to, all) {
  const g = room.game
  const origin = g.territories[from],
    target = g.territories[to]
  const loser = target.owner
  requireRule(enemies(room, g.turn, loser), 'Não é possível atacar um aliado ou seu próprio território.')
  do {
    const a = dice(origin.troops - 1),
      d = dice(target.troops)
    for (let i = 0; i < Math.min(a.length, d.length); i++) {
      if (a[i] > d[i]) target.troops--
      else origin.troops--
    }
    log(g, label(room, from) + ' [' + a.join(', ') + '] × ' + label(room, to) + ' [' + d.join(', ') + '].')
  } while (all && origin.troops > 1 && target.troops)
  if (target.troops) return
  target.troops = 1
  target.owner = g.turn
  origin.troops--
  g.conquered = true
  if (origin.troops > 1) g.pending = { from, to, max: origin.troops - 1 }
  log(g, get(room, g.turn).name + ' conquistou ' + label(room, to) + '!')
  if (!countries(g, loser).length) {
    g.players[g.turn].cards.push(...g.players[loser].cards.splice(0))
    g.offers = g.offers.filter((o) => o.to !== loser && o.from !== loser)
    g.alliances = g.alliances.filter((o) => o.to !== loser && o.from !== loser)
    log(g, get(room, loser).name + ' foi eliminado.')
  }
}

export function act(room, id, a) {
  const g = room.game
  requireRule(g.phase !== 'finished' && countries(g, id).length, 'Você não está em jogo.')
  if (['offer', 'reply'].includes(a.type)) return diplomacy(room, id, a)
  requireRule(g.turn === id, 'Aguarde a sua vez.')
  const stats = g.players[id]
  const valid = (max) => Number.isSafeInteger(a.count) && a.count > 0 && a.count <= max
  const own = (code) =>
    typeof code === 'string' && Object.hasOwn(g.territories, code) && g.territories[code].owner === id
  if (g.pending) {
    const { from, to, max } = g.pending
    requireRule(
      a.type === 'transfer' && (a.count === 0 || valid(max)),
      'Confirme quantas tropas extras enviar.',
    )
    g.territories[from].troops -= a.count
    g.territories[to].troops += a.count
    g.pending = null
  } else if (g.phase === 'reinforce') {
    if (a.type === 'trade') {
      requireRule(trade(stats.cards), 'É preciso ter três cartas iguais ou uma de cada tipo.')
      stats.reserve += 5
      log(g, get(room, id).name + ' trocou cartas por 5 reforços.')
    } else {
      requireRule(
        a.type === 'place' && own(a.to) && valid(stats.reserve),
        'Distribua os reforços em territórios seus.',
      )
      stats.reserve -= a.count
      g.territories[a.to].troops += a.count
      if (!stats.reserve) g.phase = 'attack'
    }
  } else if (a.type === 'next') {
    if (g.phase === 'move') return end(room)
    g.phase = 'move'
  } else {
    requireRule(
      own(a.from) && adjacent(room, a.from).includes(a.to),
      'Escolha uma origem sua e um destino vizinho.',
    )
    const origin = g.territories[a.from]
    requireRule(origin.troops > 1, 'Deixe pelo menos uma tropa na origem.')
    if (g.phase === 'attack') {
      requireRule(
        a.type === 'attack' && (a.all === undefined || typeof a.all === 'boolean'),
        'Ação de ataque inválida.',
      )
      battle(room, a.from, a.to, a.all)
    } else {
      requireRule(a.type === 'move' && own(a.to) && valid(origin.troops - 1), 'Movimento inválido.')
      origin.troops -= a.count
      g.territories[a.to].troops += a.count
      log(g, get(room, id).name + ' moveu ' + a.count + ' tropa(s) para ' + label(room, a.to) + '.')
      return end(room)
    }
  }
  checkGoals(room)
}

export function botTurn(room) {
  const g = room.game,
    id = g.turn,
    stats = g.players[id]
  const options = () =>
    countries(g, id)
      .flatMap((from) =>
        adjacent(room, from)
          .filter((to) => enemies(room, id, g.territories[to].owner))
          .map((to) => ({ from, to, score: g.territories[from].troops - g.territories[to].troops })),
      )
      .sort((a, b) => b.score - a.score)
  if (g.phase === 'reinforce') {
    if (trade(stats.cards)) stats.reserve += 5
    const to = options()[0]?.from || pick(countries(g, id))
    act(room, id, { type: 'place', to, count: stats.reserve })
  }
  // Bots also take over partially completed turns after a voluntary departure.
  for (let i = 0; i < 6 && g.phase === 'attack'; i++) {
    if (g.pending) act(room, id, { type: 'transfer', count: g.pending.max })
    const best = options()[0]
    if (!best || best.score < 1) break
    act(room, id, { type: 'attack', from: best.from, to: best.to, all: true })
  }
  if (g.pending) act(room, id, { type: 'transfer', count: g.pending.max })
  end(room)
}
