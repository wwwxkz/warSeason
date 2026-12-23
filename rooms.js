import { maps } from './maps.js'
import { act, botTurn, startGame, timeout } from './engine.js'

export const palette = [
  '#e35744',
  '#429bea',
  '#e6b33f',
  '#40ba87',
  '#ab80ec',
  '#ee81ad',
  '#ef8c39',
  '#51cbd6',
]
const commanders = ['Aurora', 'César', 'Vitória', 'Dante', 'Atena', 'Artur']
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const random = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n
export const newCode = () => Array.from({ length: 6 }, () => alphabet[random(alphabet.length)]).join('')
export const createRoom = (code) => ({
  code,
  players: [],
  host: null,
  map: 'world',
  game: null,
  revision: 0,
  settings: { teams: false, events: true, seconds: 90, mode: 'mission' },
  chat: [],
})

function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status })
}
const same = (a, b) => a.toLocaleLowerCase('pt-BR') === b.toLocaleLowerCase('pt-BR')
const clean = (s) =>
  typeof s === 'string'
    ? s
        .normalize()
        .replace(/[\p{C}]/gu, '')
        .trim()
        .replace(/\s+/g, ' ')
    : ''

function addPlayer(room, name, bot) {
  check(room.players.length < 6, 'A sala já tem seis jogadores.')
  const taken = (name) => room.players.some((p) => same(p.name, name))
  name = bot ? commanders.find((n) => !taken(n)) : clean(name)
  check(name && name.length <= 20, 'Digite um nome de até 20 caracteres.')
  check(!taken(name), 'Esse nome já está em uso. Escolha outro.')
  const colors = palette.filter((c) => room.players.every((p) => p.color !== c))
  // Prefer widely separated colors, while keeping the first pick random.
  const rgb = (color) =>
    color
      .slice(1)
      .match(/../g)
      .map((n) => parseInt(n, 16))
  const distance = (color) =>
    Math.min(
      ...room.players.map((p) => {
        const other = rgb(p.color)
        return Math.hypot(...rgb(color).map((v, i) => v - other[i]))
      }),
    )
  const player = {
    id: crypto.randomUUID(),
    token: bot ? null : crypto.randomUUID(),
    color: room.players.length
      ? colors.sort((a, b) => distance(b) - distance(a))[0]
      : colors[random(colors.length)],
    name,
    bot,
    vote: null,
    ready: bot,
    team: ['A', 'B'].sort(
      (a, b) =>
        room.players.filter((p) => p.team === a).length - room.players.filter((p) => p.team === b).length,
    )[0],
  }
  room.players.push(player)
  room.host ??= player.id
  return player
}

function tally(room) {
  const votes = (key) => room.players.filter((p) => p.vote === key).length
  // In a tie, prefer the host's vote and then the published map order.
  const hostVote = room.players.find((p) => p.id === room.host)?.vote
  room.map = Object.keys(maps).sort(
    (a, b) => votes(b) - votes(a) || Number(hostVote === b) - Number(hostVote === a),
  )[0]
}

export function advance(room, now = Date.now()) {
  const game = room.game
  if (!game || game.phase === 'finished') return false
  if (room.players.find((p) => p.id === game.turn)?.bot) {
    if (now < room.botAt) return false
    botTurn(room)
  } else {
    if (now < game.deadline) return false
    timeout(room)
  }
  room.botAt = now + 1800
  room.revision++
  return true
}

export function view(room, me) {
  const publicRoom = structuredClone(room)
  if (!room.game) publicRoom.palette = palette
  for (const p of publicRoom.players) {
    delete p.token
    if (p.id !== me && publicRoom.game) {
      const stats = publicRoom.game.players[p.id]
      stats.cardCount = stats.cards.length
      delete stats.cards
      delete stats.goal
      delete stats.needed
      delete stats.minimum
    }
  }
  return publicRoom
}

export function apply(room, data) {
  const { type, token } = data
  let me = room.players.find((p) => token && p.token === token)
  const joining = type === 'create' || type === 'join'
  const hostOnly = () => check(me.id === room.host, 'Só o anfitrião pode fazer isso.', 403)
  const resetReady = () => room.players.forEach((p) => (p.ready = p.bot))
  if (joining) {
    check(!room.game, 'A partida já começou. Volte pelo dispositivo em que entrou.')
    me = addPlayer(room, data.name, false)
  } else {
    check(me, 'Sua vaga nesta sala não está mais disponível.', 403)
    if (type === 'state') return { me: me.id }
    if (type === 'chat') {
      const message = clean(data.message)
      check(message.length && message.length <= 180, 'Envie até 180 caracteres.')
      room.chat = [...room.chat, { id: me.id, name: me.name, message }].slice(-50)
    } else if (type === 'rematch') {
      hostOnly()
      check(room.game?.phase === 'finished', 'A partida ainda não terminou.')
      room.game = null
      resetReady()
      room.players.forEach((p) => (p.vote = null))
      tally(room)
    } else if (type === 'leave' || type === 'remove') {
      if (type === 'remove') {
        hostOnly()
        check(!room.game && data.id !== me.id, 'Não é possível retirar esse jogador.')
      }
      const person = type === 'leave' ? me : room.players.find((p) => p.id === data.id)
      check(person, 'Jogador não encontrado.')
      if (!room.game) room.players.splice(room.players.indexOf(person), 1)
      else {
        person.bot = true
        person.token = null
        person.ready = true
      }
      if (room.host === person.id) room.host = room.players.find((p) => !p.bot)?.id ?? null
      if (!room.game) tally(room)
      if (type === 'leave') {
        room.revision++
        return { left: true }
      }
    } else if (room.game) {
      if (data.turn != null) check(data.turn === room.game.deadline, 'Este turno já passou.')
      const previous = room.game.turn
      act(room, me.id, data)
      if (room.game.turn !== previous) room.botAt = Date.now() + 1800
    } else {
      switch (type) {
        case 'bot':
          hostOnly()
          addPlayer(room, '', true)
          break
        case 'ready':
          check(typeof data.ready === 'boolean', 'Estado inválido.')
          me.ready = data.ready
          break
        case 'color':
          check(
            palette.includes(data.color) && room.players.every((p) => p.color !== data.color),
            'Cor indisponível.',
          )
          me.color = data.color
          break
        case 'vote':
          check(typeof data.map === 'string' && Object.hasOwn(maps, data.map), 'Mapa inválido.')
          me.vote = data.map
          tally(room)
          break
        case 'team': {
          const target = data.id ? room.players.find((p) => p.id === data.id) : me
          check(target && (target === me || (target.bot && me.id === room.host)), 'Equipe indisponível.')
          check(room.settings.teams && ['A', 'B', 'C'].includes(data.team), 'Equipe inválida.')
          target.team = data.team
          resetReady()
          break
        }
        case 'settings': {
          hostOnly()
          const { teams, events, seconds, mode } = { ...room.settings, ...data.settings }
          check(
            typeof teams === 'boolean' &&
              typeof events === 'boolean' &&
              [30, 60, 90, 120, 180, 300].includes(seconds),
            'Configuração inválida.',
          )
          check(['mission', 'world', 'quick'].includes(mode), 'Modo inválido.')
          room.settings = { teams, events, seconds, mode }
          resetReady()
          break
        }
        case 'start':
          hostOnly()
          check(
            room.players.length >= 2 && room.players.every((p) => p.ready),
            'São necessários de 2 a 6 jogadores, todos prontos.',
          )
          check(
            !room.settings.teams || new Set(room.players.map((p) => p.team)).size >= 2,
            'Escolha ao menos duas equipes.',
          )
          startGame(room)
          room.botAt = Date.now() + 1800
          break
        default:
          check(false, 'Ação desconhecida.')
      }
    }
  }
  room.revision++
  return { me: me.id, ...(joining && { token: me.token }) }
}
