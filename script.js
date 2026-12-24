import { maps } from './maps.js'
import { findTrade, validTrade } from './engine.js'
import { shapes } from './mapshapes.js'
import * as local from './rooms.js'
import { sfx, setMuted, isMuted, unlock, music } from './audio.js'

const $ = (s) => document.querySelector(s)
const top_ = $('#top'), side = $('#side'), dock = $('#dock'), panel = $('#panel'), modal = $('#modal'), hud = $('#hud'), stage = $('#stage')
const icon = (n) => `<svg aria-hidden="true" class="icon"><use href="assets/icons.svg#${n}"></use></svg>`
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const button = (action, label, cls = '', attrs = '') => `<button type="button" class="${cls}" data-action="${action}" ${attrs}>${label}</button>`
const square = (action, symbol, label, cls = '') => button(action, icon(symbol), 'square ' + cls, `title="${label}" aria-label="${label}"`)
const off = (when) => (when ? 'disabled' : '')
const chip = (p) => `<i class="chip" style="--pc:${esc(p.color)}"></i>`

const UNITS = {
  i: { name: 'Soldado', many: 'Soldados', cost: 1, role: 'Segura território', stats: [1, 3], rows: [['Vida', '1 golpe'], ['Movimento', '1 território'], ['Dado', 'normal']] },
  t: { name: 'Tanque', many: 'Tanques', cost: 3, role: 'Rompe a linha', stats: [3, 2], rows: [['Vida', '2 golpes'], ['Movimento', '2 territórios'], ['Dado', '+1 ao atacar']] },
  g: { name: 'Artilharia', many: 'Artilharias', cost: 2, role: 'Ataca de longe', stats: [2, 1], rows: [['Vida', '1 golpe'], ['Movimento', '1 território'], ['Dado', '3 tiros, acerta 5 ou 6'], ['Limite', '3 peças disparam']] },
}
const KINDS = ['i', 't', 'g']
const unitName = (k, n) => (n === 1 ? UNITS[k].name : UNITS[k].many)
const COLORS = ['Vermelho', 'Azul', 'Amarelo', 'Verde', 'Roxo', 'Rosa', 'Laranja', 'Turquesa']
const PHASES = ['reinforce', 'attack', 'move'], PHASE_NAMES = ['Reforçar', 'Atacar', 'Remanejar']

let room, me, token, clockDiff = 0, busy = false, solo = false
let board, boardKey, demoTimer, pictures = {}
let source, destination, selectionKey, qty = { i: 0, t: 0, g: 0 }, cardPick = []
let queue = [], playing = false, lastSeq = 0, skip = false, fast = localStorage.fast === 'on', ambient = false
let panelName, toastTimer, lastTick, diplomacy

const player = (id) => room.players.find((p) => p.id === id)
const nick = (id) => esc(player(id)?.name)
const host = () => room.host === me
const mapDef = () => maps[room.map]
const landName = (code) => mapDef().territories[code]?.name
const G = () => room.game
const land = (code) => G().territories[code]
const total = (t) => t.i + t.t + t.g
const mine = () => G().turn === me
const owned = (id) => Object.values(G().territories).filter((t) => t.owner === id)

function toast(message) {
  const el = $('#toast')
  el.textContent = message
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (el.hidden = true), 3200)
}
function fail(message) {
  sfx('error')
  if (modal.open && $('#modal-error')) $('#modal-error').textContent = message
  else toast(message)
}

/* ---------- salas: servidor ou modo solo no próprio navegador ---------- */
const key = (code) => 'warseason-' + code
let soloRoom
function soloSend(data) {
  if (data.type === 'create') soloRoom = local.createRoom(local.newCode())
  if (!soloRoom) return [404, { error: 'Sala não encontrada.' }]
  const next = structuredClone(soloRoom)
  local.advance(next)
  let result
  try {
    result = local.apply(next, data)
  } catch (error) {
    return [error.status || 400, { error: error.message }]
  }
  soloRoom = next
  if (result.left) {
    delete localStorage['warseason-solo']
    return [200, result]
  }
  saveSolo()
  return [200, { ...result, now: Date.now(), room: local.view(soloRoom, result.me) }]
}
function saveSolo() {
  try {
    localStorage['warseason-solo'] = JSON.stringify({ room: soloRoom, token })
  } catch {}
}
async function request(action, poll = false) {
  if (busy && !poll) return false
  if (!poll) busy = true
  const session = token
  const data = { code: room?.code, token, turn: room?.game?.deadline, ...action }
  try {
    let status, result
    if (solo) [status, result] = soloSend(data)
    else {
      const response = await fetch('api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), signal: AbortSignal.timeout(10000) })
      status = response.status
      result = await response.json()
    }
    if (poll && token !== session) return false
    if (status !== 200) {
      if (action.type === 'state' && [403, 404].includes(status)) {
        forget(data.code)
      } else fail(result.error)
      return false
    }
    if (result.left) {
      forget(room.code)
      return true
    }
    $('#offline').hidden = true
    clockDiff = result.now - Date.now()
    if (!result.room || (room && !['create', 'join'].includes(action.type) && room.revision >= result.room.revision)) return true
    const first = !room
    room = result.room
    me = result.me
    token = result.token || data.token
    if (solo) saveSolo()
    else if (first) {
      localStorage.playerName = player(me).name
      localStorage.lastRoom = room.code
      sessionStorage[key(room.code)] = localStorage[key(room.code)] = token
      history.replaceState(null, '', invite(room.code))
    }
    if (first && room.game) lastSeq = room.game.events.at(-1)?.seq ?? 0
    render()
    return true
  } catch (error) {
    console.error(error)
    if (room && poll) $('#offline').hidden = false
    else fail('Sem conexão com o servidor. Use “Jogar solo contra bots”.')
    return false
  } finally {
    if (!poll) busy = false
  }
}
async function loop() {
  try {
    if (room && !busy) {
      if (!solo) await request({ type: 'state', revision: room.revision }, true)
      else if (!playing && soloRoom) {
        const next = structuredClone(soloRoom)
        if (local.advance(next)) {
          soloRoom = next
          saveSolo()
          room = local.view(soloRoom, me)
          render()
        }
      }
    }
  } finally {
    setTimeout(loop, solo ? 250 : document.hidden ? 4000 : 1000)
  }
}
const invite = (code) => location.origin + location.pathname + '?sala=' + encodeURIComponent(code)
function forget(code) {
  if (!solo) {
    sessionStorage.removeItem(key(code))
    if (localStorage[key(code)] === token) localStorage.removeItem(key(code))
    if (localStorage.lastRoom === code) localStorage.removeItem('lastRoom')
  } else delete localStorage['warseason-solo']
  room = token = me = soloRoom = null
  solo = false
  queue = []
  lastSeq = 0
  modal.close()
  history.replaceState(null, '', location.pathname)
  home()
}

/* ---------- tabuleiro ---------- */
const playerColors = () => Object.fromEntries(room.players.map((p) => [p.id, { color: p.color }]))
const boardState = () => Object.fromEntries(Object.entries(G().territories).map(([c, t]) => [c, { o: t.owner, i: t.i, t: t.t, g: t.g }]))
function mountBoard(kind) {
  if (boardKey === kind) return
  board?.dispose()
  clearInterval(demoTimer)
  boardKey = kind
  if (!window.WS || !window.THREE) return
  try {
    if (kind.startsWith('game')) {
      board = window.WS.board(stage, { key: room.map, shapes: shapes[room.map], players: playerColors(), state: boardState(), onDice: showDice, onPick: choose, onHover: hover, sfx })
      board.setSpeed(fast ? 2.4 : 1)
    } else demoBoard(kind.split(':')[1] || 'world')
  } catch (error) {
    console.error(error)
    board = null
    stage.textContent = 'Seu navegador não conseguiu abrir o tabuleiro 3D (WebGL).'
  }
}
function demoBoard(map) {
  const colors = { a: { color: '#d6301f' }, b: { color: '#1f69d6' }, c: { color: '#219653' }, d: { color: '#8a4fd0' } }
  const codes = Object.keys(shapes[map])
  const state = Object.fromEntries(codes.map((c, n) => [c, { o: 'abcd'[(n * 7) % 4], i: 1 + (n % 3), t: n % 5 === 2 ? 1 : 0, g: n % 7 === 3 ? 1 : 0 }]))
  board = window.WS.board(stage, { key: map, shapes: shapes[map], players: colors, state })
  const demo = board
  demoTimer = setInterval(() => {
    if (document.hidden || window.WS.calm.matches || demo !== board) return
    const code = codes[Math.floor(Math.random() * codes.length)]
    if (state[code].i < 4) {
      state[code].i++
      demo.play({ type: 'place', to: code, unit: 'i', count: 1 })
    }
  }, 2200)
}
function unitPictures(color) {
  if (!pictures[color] && window.WS) {
    const list = window.WS.stills(KINDS.map((k) => [k, color]), 360, 300)
    pictures[color] = Object.fromEntries(KINDS.map((k, i) => [k, list[i]]))
  }
  return pictures[color] || {}
}
function hover(code) {
  const tip = $('#hud .tip')
  if (!tip) return
  tip.hidden = !code
  if (code) tip.textContent = describe(code)
}
function describe(code) {
  const t = land(code)
  const parts = KINDS.filter((k) => t[k]).map((k) => t[k] + ' ' + unitName(k, t[k]).toLowerCase())
  return `${landName(code)} · ${player(t.owner).name} · ${parts.join(', ')}${t.hurt ? ' (tanque avariado)' : ''}`
}

/* ---------- animações e sons dos acontecimentos ---------- */
function announce(event) {
  const type = event.type
  if (type === 'turn') {
    sfx(event.player === me ? 'turn' : 'otherTurn')
    toast(event.player === me ? 'Sua vez, rodada ' + event.round : 'Vez de ' + player(event.player)?.name)
  } else if (type === 'dice') {
    if (event.defender === me) {
      sfx('defend')
      showAlert(landName(event.to) + ' está sob ataque')
    }
    toast(`${landName(event.from)} ataca ${landName(event.to)}`)
  } else if (type === 'conquer') {
    if (event.prev === me) {
      sfx('lost')
      showAlert('Você perdeu ' + landName(event.to))
    }
    toast(`${player(event.player)?.name} conquistou ${landName(event.to)}`)
  } else if (type === 'trade') {
    sfx('trade')
    toast(`${player(event.player)?.name} trocou cartas por ${event.value} reforços`)
  } else if (type === 'card' && event.player === me) {
    sfx('card')
    showCard()
  } else if (type === 'eliminated') {
    sfx('eliminated')
    toast(`${player(event.player)?.name} foi eliminado`)
  } else if (type === 'world') showAlert(event.text)
  else if (type === 'victory') sfx(event.players.includes(me) ? 'victory' : 'defeat')
}
function showAlert(text) {
  hud.querySelector('.alert')?.remove()
  const el = document.createElement('div')
  el.className = 'card alert'
  el.textContent = text
  hud.append(el)
  setTimeout(() => el.remove(), 3600)
}
let diceTimer, shells = { hits: 0, shots: 0 }
function showDice(event) {
  hud.querySelector('.dicebox')?.remove()
  const die = (d, owner) => (d ? `<i class="die" style="--pc:${esc(player(owner)?.color)}">${d.d}${d.v > d.d ? '<small>+1</small>' : ''}</i>` : '<i></i>')
  const rows = Array.from({ length: Math.max(event.a.length, event.d.length) }, (_, i) => {
    const a = event.a[i], d = event.d[i]
    const won = a && d ? (a.v > d.v ? 'attack' : 'defend') : ''
    return `<div class="duel ${won}">${die(a, event.player)}<span>${won === 'attack' ? '▶ ataque' : won ? 'defesa ◀' : 'sem par'}</span>${die(d, event.defender)}</div>`
  }).join('')
  const lost = (list) => (list.length ? list.map((k) => '−1 ' + UNITS[k].name.toLowerCase()).join(', ') : 'sem baixas')
  const el = document.createElement('div')
  el.className = 'card dicebox'
  el.setAttribute('role', 'status')
  el.innerHTML = `<div class="duel head"><b>${esc(landName(event.from))}</b><span></span><b>${esc(landName(event.to))}</b></div>${rows}
    <div class="duel losses"><span>${lost(event.lostA)}</span><span></span><span>${lost(event.lostD)}</span></div>
    ${shells.shots ? `<p>Artilharia antes dos dados: ${shells.hits} de ${shells.shots} tiros acertaram</p>` : ''}`
  shells = { hits: 0, shots: 0 }
  $('#toast').hidden = true
  hud.append(el)
  clearTimeout(diceTimer)
  diceTimer = setTimeout(() => el.remove(), 6000)
}
function showCard() {
  const hand = G().players[me].cards
  if (!hand.length) return
  const el = document.createElement('div')
  el.className = 'newcard'
  el.innerHTML = `<b>Carta nova!</b><div class="playcard" style="--head:${HEAD[hand.at(-1).kind]}">${cardFace(hand.at(-1), unitPictures(player(me).color))}</div>`
  hud.append(el)
  setTimeout(() => el.remove(), 3200)
}
async function playQueue() {
  if (playing) return
  playing = true
  renderDock()
  while (queue.length && board && boardKey.startsWith('game')) {
    const event = queue.shift()
    announce(event)
    if (event.type === 'barrage') {
      shells.shots++
      if (event.hit) shells.hits++
    }
    // Uma fila longa acelera; só é cortada se ficar grande demais para acompanhar.
    if (skip || document.hidden || queue.length > 40) {
      if (event.type === 'dice') showDice(event)
      continue
    }
    board.setSpeed(queue.length > 14 ? 4 : fast ? 2.4 : 1)
    try {
      await board.play(event)
    } catch (error) {
      console.error(error)
    }
  }
  queue = []
  playing = skip = false
  if (room?.game) {
    board?.sync(boardState())
    renderGame()
  }
}

/* ---------- telas ---------- */
function screen(name) {
  document.body.dataset.screen = name
}
function topBar(players = '') {
  top_.innerHTML = `<span class="brand">WAR <b>SEASON</b></span><div class="players">${players}</div>
    ${room?.game && G().phase !== 'finished' ? '<span class="timer" id="timer"></span>' : ''}
    ${square('sound', isMuted() ? 'volume-x' : 'volume-2', isMuted() ? 'Ativar som' : 'Desativar som')}
    ${square('help', 'book-open', 'Como jogar')}
    ${room ? square('leave', 'log-out', 'Sair da sala') : ''}`
}
function home(join = !!codeFromURL(), code = codeFromURL(), name = localStorage.playerName || '') {
  screen('home')
  topBar()
  mountBoard('demo:world')
  hud.innerHTML = side.innerHTML = dock.innerHTML = ''
  panel.className = 'card'
  const saved = localStorage['warseason-solo'] ? button('resumeSolo', 'Continuar partida solo', 'link') : ''
  const last = localStorage.lastRoom && localStorage[key(localStorage.lastRoom)] ? button('resume', 'Voltar à sala ' + esc(localStorage.lastRoom), 'link', `data-code="${esc(localStorage.lastRoom)}"`) : ''
  panel.innerHTML = `<h1 class="brand">WAR <b>SEASON</b></h1>
    <p class="muted">Conquiste o tabuleiro com soldados, tanques e artilharia. De 2 a 6 comandantes.</p>
    <div class="row">${button('createTab', 'Criar sala', join ? '' : 'on')}${button('joinTab', 'Entrar na sala', join ? 'on' : '')}</div>
    <form id="entry" class="col">
      <label for="name">Seu nome</label>
      <div class="row"><input id="name" value="${esc(name)}" required maxlength="20" autocomplete="nickname" placeholder="Comandante">${square('dice', 'dices', 'Sortear nome')}</div>
      ${join ? `<label for="code">Código da sala</label><input id="code" value="${esc(code)}" required maxlength="6" autocomplete="off" placeholder="Ex. G7TK2A">` : ''}
      <button class="go" type="submit">${join ? 'Entrar na sala' : 'Criar sala'}</button>
    </form>
    ${button('solo', icon('bot') + 'Jogar solo contra bots', 'gold')}
    ${button('units', 'Conhecer as tropas')}
    ${saved}${last}`
  $('#entry').onsubmit = (e) => {
    e.preventDefault()
    const name = $('#name').value.trim()
    if (!name) return fail('Digite seu nome para jogar.')
    const code = $('#code')?.value.trim().toUpperCase()
    if (join && !/^[A-Z0-9]{6}$/.test(code)) return fail('Informe o código de seis caracteres.')
    solo = false
    request({ type: join ? 'join' : 'create', name, code })
  }
}
const codeFromURL = () => new URLSearchParams(location.search).get('sala')?.trim().toUpperCase().slice(0, 6) || ''
async function startSolo() {
  unlock()
  solo = true
  room = token = null
  if (!(await request({ type: 'create', name: $('#name').value.trim() || 'Comandante' }))) return
  await request({ type: 'bot' })
  await request({ type: 'bot' })
  await request({ type: 'bot' })
}
function chatButton() {
  return button('chat', icon('messages-square') + 'Chat' + (room.chat.length ? ' · ' + room.chat.length : ''))
}
function lobby() {
  const s = room.settings, my = player(me)
  const allReady = room.players.length >= 2 && room.players.every((p) => p.ready)
  const canStart = allReady && (!s.teams || new Set(room.players.map((p) => p.team)).size >= 2)
  topBar()
  mountBoard('demo:' + room.map)
  hud.innerHTML = side.innerHTML = dock.innerHTML = ''
  panel.className = 'card'
  const seats = room.players
    .map((p) => `<div class="card seat">${chip(p)}<b class="grow">${esc(p.name)}${p.id === me ? ' (você)' : ''}</b>
      ${s.teams ? `<select aria-label="Equipe de ${esc(p.name)}" data-team="${p.id}" ${off(p.id !== me && !(host() && p.bot))}>${['A', 'B', 'C'].map((t) => `<option value="${t}" ${p.team === t ? 'selected' : ''}>Equipe ${t}</option>`).join('')}</select>` : ''}
      <span class="${p.ready ? 'green' : 'muted'}">${p.ready ? 'Pronto' : 'Aguardando'}</span>
      ${host() && p.id !== me ? square('remove', 'x', 'Remover ' + esc(p.name)).replace('<button', `<button data-id="${p.id}"`) : ''}</div>`)
    .join('')
  const options = (values, current, label) => values.map((v) => `<option value="${v}" ${v === current ? 'selected' : ''}>${label(v)}</option>`).join('')
  panel.innerHTML = `<div class="row spread"><div><span class="muted">${solo ? 'Partida solo' : 'Código da sala'}</span><h2>${solo ? 'Contra bots' : room.code}</h2></div>${solo ? '' : button('invite', 'Copiar convite', 'gold')}</div>
    ${seats}
    ${room.players.length < 6 && host() ? button('bot', 'Adicionar bot') : ''}
    <h3>Sua cor</h3><div class="row wrap">${room.palette.map((c, i) => button('color', my.color === c ? icon('check') : '', 'swatch', `aria-label="${COLORS[i]}" data-color="${c}" style="--pc:${c}" ${off(room.players.some((p) => p.color === c && p.id !== me))}`)).join('')}</div>
    <h3>Vote no mapa</h3><div class="row wrap">${Object.entries(maps).map(([id, m]) => button('vote', `${m.name} · ${room.players.filter((p) => p.vote === id).length}`, id === room.map ? 'on' : '', `data-map="${id}"`)).join('')}</div>
    <p class="muted">${Object.keys(maps[room.map].territories).length} territórios em jogo</p>
    <h3>Regras</h3>
    <label class="option">Objetivo <select id="mode" ${off(!host())}>${options(['mission', 'quick', 'world'], s.mode, (v) => ({ mission: 'Missão secreta', quick: 'Ganhar 3 territórios', world: 'Dominar o mapa' })[v])}</select></label>
    <label class="option">Tempo por turno <select id="seconds" ${off(!host())}>${options([30, 60, 90, 120, 180, 300], s.seconds, (v) => v + ' s')}</select></label>
    <label class="option">Jogar em equipes <input type="checkbox" id="teams" ${off(!host())} ${s.teams ? 'checked' : ''}></label>
    <label class="option">Eventos mundiais <input type="checkbox" id="events" ${off(!host())} ${s.events ? 'checked' : ''}></label>
    <div class="actions"><div class="row wrap">${solo ? '' : chatButton()}${button('ready', my.ready ? 'Cancelar pronto' : 'Estou pronto', my.ready ? '' : 'gold')}${host() ? button('start', 'Começar a guerra', 'go', off(!canStart)) : ''}</div>
    <p class="muted">${!allReady ? 'Todos precisam marcar que estão prontos.' : !canStart ? 'Dividam-se em pelo menos duas equipes.' : host() ? 'Tudo pronto.' : 'Aguardando o anfitrião.'}</p></div>`
}
function render() {
  if (!room.game) {
    screen('lobby')
    queue = []
    lastSeq = 0
    lobby()
  } else {
    const fresh = document.body.dataset.screen !== 'game'
    if (fresh) {
      screen('game')
      panel.innerHTML = hud.innerHTML = ''
      modal.close()
      source = destination = selectionKey = null
    }
    mountBoard('game:' + room.map + ':' + room.code)
    const news = G().events.filter((e) => e.seq > lastSeq)
    lastSeq = G().events.at(-1)?.seq ?? lastSeq
    queue.push(...news)
    renderGame()
    if (queue.length) playQueue()
    else if (!playing) board?.sync(boardState())
  }
  if (modal.open && panelName === 'alliances') alliances()
  if (modal.open && panelName === 'chat') chat()
}

/* ---------- partida ---------- */
function allied(id) {
  return (room.settings.teams && player(id).team === player(me).team) || G().alliances.some((a) => [a.to, a.from].includes(me) && [a.to, a.from].includes(id))
}
function targets(from) {
  const g = G()
  if (!from || g.phase === 'reinforce' || total(land(from)) < 2) return []
  const near = mapDef().territories[from].neighbors
  if (g.phase === 'attack') return near.filter((to) => land(to).owner !== me && !allied(land(to).owner))
  const own = near.filter((to) => land(to).owner === me)
  if (!land(from).t) return own
  const far = own.flatMap((c) => mapDef().territories[c].neighbors).filter((c) => c !== from && land(c).owner === me)
  return [...new Set([...own, ...far])]
}
const isFar = () => source && destination && !mapDef().territories[source].neighbors.includes(destination)
function choose(code) {
  const g = G()
  if (g.phase === 'finished') return
  if (!mine() || g.pending || playing) return toast(describe(code))
  if (source === code) source = destination = null
  else if (targets(source).includes(code)) destination = code
  else if (land(code).owner === me) {
    if (total(land(code)) < 2 && g.phase !== 'reinforce') return toast('Deixe ao menos uma tropa na origem.')
    source = code
    destination = null
  } else return toast(describe(code))
  qty = { i: 0, t: 0, g: 0 }
  if (g.phase === 'move' && destination) {
    const t = land(source)
    if (isFar()) qty.t = Math.min(t.t, total(t) - 1)
    else qty = { i: Math.max(0, Math.min(t.i, total(t) - 1)), t: 0, g: 0 }
  }
  sfx('click')
  selection()
  renderDock()
}
function selection() {
  if (!board) return
  const g = G()
  board.select(source, destination ? [destination] : targets(source))
  if (source && destination) board.arrow(source, destination, g.phase === 'move' ? '#17743f' : player(me).color)
  else board.arrow()
}
function steppers(limit) {
  return KINDS.filter((k) => limit[k])
    .map((k) => `<div class="card stepper"><span>${UNITS[k].name}</span>${button('less', '−', '', `data-kind="${k}" aria-label="Menos ${UNITS[k].name}"`)}<b>${qty[k]}</b>${button('more', '+', '', `data-kind="${k}" aria-label="Mais ${UNITS[k].name}"`)}</div>`)
    .join('')
}
function limits() {
  const g = G()
  if (g.pending) return g.pending.max
  if (g.phase === 'move' && source) return { i: isFar() ? 0 : land(source).i, t: land(source).t, g: isFar() ? 0 : land(source).g }
  return { i: 0, t: 0, g: 0 }
}
const force = (t) => `<span>${KINDS.filter((k) => t[k]).map((k) => `<b>${t[k]}</b> ${unitName(k, t[k])}`).join(' · ')}</span>`
function renderDock() {
  const g = G()
  if (!g) return
  const stats = g.players[me]
  const small = `<span class="only-small row">${button('mission', 'Missão')}${button('cards', 'Cartas ' + stats.cards.length, 'gold')}${button('more_', 'Mais')}</span>`
  let html
  if (playing) html = `<span class="headline grow">Batalha em andamento</span>${button('fast', fast ? 'Velocidade normal' : 'Acelerar')}${button('skip', 'Pular animação', 'gold')}`
  else if (g.phase === 'finished') html = `<span class="headline grow">Vitória de ${g.winners.map(nick).join(' e ')}</span>${host() ? button('rematch', 'Nova partida', 'go') : '<span>Aguardando o anfitrião</span>'}`
  else if (!owned(me).length) html = '<span class="headline grow">Você foi eliminado. Acompanhe a partida.</span>'
  else if (!mine()) html = `<span class="headline grow">Vez de ${nick(g.turn)}</span>`
  else if (g.pending) {
    const { from, to } = g.pending
    html = `<span class="headline">Você conquistou ${esc(landName(to))}! Levar mais tropas de ${esc(landName(from))}?</span>${steppers(g.pending.max)}<span class="grow"></span>${button('all_units', 'Levar todas')}${button('transfer', 'Confirmar', 'go')}`
  } else if (g.phase === 'reinforce') {
    const canUnit = (k) => button('place', `${UNITS[k].name} · ${UNITS[k].cost}`, k === 'i' ? 'go' : '', `data-kind="${k}" ${off(!source || stats.reserve < UNITS[k].cost)}`)
    html = `<span class="headline">${source ? esc(landName(source)) : 'Toque num território seu'}<br><span class="red">${stats.reserve} pontos de reforço</span></span>
      ${KINDS.map(canUnit).join('')}${button('placeAll', 'Tudo em soldados', '', off(!source || !stats.reserve))}<span class="grow"></span>
      ${findTrade(stats.cards) ? button('cards', 'Troca disponível: +' + g.tradeValue, 'gold ready') : ''}${button('undo', 'Desfazer')}${button('next', 'Ir para o ataque', 'gold', off(stats.cards.length >= 5))}`
  } else if (g.phase === 'attack') {
    if (source && destination) {
      const a = { ...land(source) }
      const weakest = a.i ? 'i' : a.g ? 'g' : 't'
      a[weakest]--
      const chance = window.WS?.odds(a, land(destination), 1500)
      html = `<span class="headline">${esc(landName(source))} → ${esc(landName(destination))}<br>${force(land(source))} contra ${force(land(destination))}</span>
        <span class="headline red">${chance ?? '?'}% de conquista</span><span class="grow"></span>${button('attack', 'Atacar', 'go')}${button('attackAll', 'Até o fim')}${button('next', 'Remanejar', 'gold')}`
    } else html = `<span class="headline grow">${source ? 'Agora escolha um vizinho destacado' : 'Escolha de onde atacar'}</span>${button('next', 'Remanejar', 'gold')}`
  } else {
    html = source && destination
      ? `<span class="headline">${esc(landName(source))} → ${esc(landName(destination))}${isFar() ? '<br><small>Só tanques vão tão longe</small>' : ''}</span>${steppers(limits())}<span class="grow"></span>${button('move', 'Marchar', 'go', off(!total(qty)))}${button('next', 'Encerrar turno', 'gold')}`
      : `<span class="headline grow">${source ? 'Escolha o destino' : 'Mova tropas uma vez ou encerre o turno'}</span>${button('next', 'Encerrar turno', 'gold')}`
  }
  dock.innerHTML = html + (mine() && !playing && !g.pending && g.phase !== 'finished' ? picker() : '') + small
}
// Alternativa ao toque no mapa, para teclado e leitor de tela.
function picker() {
  const codes = Object.keys(G().territories).filter((c) => (source && targets(source).includes(c)) || c === source || (land(c).owner === me && (G().phase === 'reinforce' || total(land(c)) > 1)))
  return `<select class="picker" id="picker" aria-label="Escolher território"><option value="">Escolher na lista…</option>${codes.map((c) => `<option value="${c}">${esc(describe(c))}</option>`).join('')}</select>`
}
function missionCard() {
  const s = G().players[me]
  const percent = s.progress?.need ? Math.min(100, (100 * s.progress.have) / s.progress.need) : 0
  return `<div class="card"><span class="red">Sua missão</span><h3>${esc(s.goal)}</h3>${s.progress ? `<div class="meter"><i style="width:${percent}%"></i></div><span class="muted">${s.progress.have} de ${s.progress.need}</span>` : ''}</div>`
}
function continentCard() {
  const rows = Object.values(mapDef().continents || {}).map((c) => {
    const have = c.territories.filter((t) => land(t).owner === me).length
    return `<div class="row spread"><span>${esc(c.name)}</span><b class="${have === c.territories.length ? 'green' : ''}">+${c.bonus} · ${have === c.territories.length ? 'seu' : have + '/' + c.territories.length}</b></div>`
  })
  return `<div class="card"><span class="red">Bônus de continente</span>${rows.join('')}</div>`
}
function sideButtons() {
  const g = G(), offers = g.offers.filter((a) => a.to === me).length
  return `${button('cards', 'Cartas na mão: ' + g.players[me].cards.length, 'gold')}
    ${button('alliances', 'Alianças' + (offers ? ' (' + offers + ')' : ''), offers ? 'go' : '')}
    ${button('units', 'Tropas e atributos')}${button('log', 'Diário de guerra')}${solo ? '' : chatButton()}
    ${button('music', ambient ? 'Parar tambores' : 'Tambores de fundo')}`
}
function renderGame() {
  const g = G()
  const turnKey = [g.turn, g.round, g.phase, !!g.pending].join()
  if (selectionKey !== turnKey) {
    source = destination = null
    qty = { i: 0, t: 0, g: 0 }
    selectionKey = turnKey
  }
  if (destination && !targets(source).includes(destination)) destination = null
  if (source && land(source).owner !== me) source = destination = null
  topBar(room.players.map((p) => {
    const list = owned(p.id)
    const troops = list.reduce((n, t) => n + total(t), 0)
    return `<div class="player ${g.turn === p.id ? 'turn' : ''} ${list.length ? '' : 'out'}">${chip(p)}<b>${p.id === me ? 'Você' : esc(p.name)}</b>${room.settings.teams ? '<small>Eq. ' + p.team + '</small>' : ''}<small>${list.length} terr · ${troops} tropas</small><span class="hand-count" title="Cartas na mão">${g.players[p.id].cardCount} <span>${g.players[p.id].cardCount === 1 ? 'carta' : 'cartas'}</span></span></div>`
  }).join(''))
  // Proposta recebida ou trégua fechada comigo avisam com som.
  const pacts = [...g.offers.filter((a) => a.to === me), ...g.alliances.filter((a) => [a.to, a.from].includes(me))].map((a) => a.from + a.to + (a.until || '?'))
  if (diplomacy && pacts.some((k) => !diplomacy.includes(k))) sfx('alliance')
  diplomacy = pacts
  updateClock()
  let phases = hud.querySelector('.phases')
  if (!phases) {
    hud.innerHTML = `<div class="card phases"></div><div class="card tip" hidden></div><div class="tools">${button('zoomIn', '+', 'square', 'aria-label="Aproximar"')}${button('zoomOut', '−', 'square', 'aria-label="Afastar"')}${button('center', icon('globe'), 'square', 'aria-label="Ver o mapa todo"')}</div>`
    phases = hud.querySelector('.phases')
  }
  phases.innerHTML = `<span class="round">Rodada ${g.round}</span>${PHASES.map((k, i) => `<span class="${g.phase === k ? 'active' : ''}">${PHASE_NAMES[i]}</span>`).join('')}`
  side.innerHTML = `${g.contenders.length && g.phase !== 'finished' ? `<div class="card red">Vitória iminente: ${g.contenders.map(nick).join(', ')}</div>` : ''}
    ${missionCard()}${continentCard()}${g.event ? `<div class="card">${esc(g.event)}</div>` : ''}${sideButtons()}`
  renderDock()
  if (!playing) selection()
  if (g.phase === 'finished' && !playing && panelName !== 'victory') victory()
  if (g.phase !== 'finished' && panelName === 'victory') modal.close()
}
function updateClock() {
  const el = $('#timer')
  if (!el || !room?.game) return
  const left = Math.max(0, Math.ceil((G().deadline - Date.now() - clockDiff) / 1000))
  el.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0')
  el.classList.toggle('urgent', left <= 10)
  if (mine() && left <= 5 && left > 0 && lastTick !== left) sfx('tick')
  lastTick = left
}

/* ---------- janelas ---------- */
function open(name, title, html, wide = false) {
  panelName = name
  modal.className = wide ? 'wide' : ''
  modal.innerHTML = `<div class="row spread"><h2 id="modal-title">${title}</h2>${square('close', 'x', 'Fechar')}</div>${html}<p class="red" role="alert" id="modal-error"></p>`
  if (!modal.open) modal.showModal()
}
modal.onclose = () => (panelName = panelName === 'victory' ? 'victory' : null)
function help() {
  open('help', 'Como jogar', `
    <h3>1 · Reforçar</h3><p>Todo turno você recebe pontos (mínimo 3, mais bônus de continente). Soldado custa 1, artilharia 2, tanque 3. Pontos não usados ficam guardados.</p>
    <h3>2 · Atacar</h3><p>Escolha um território seu e um vizinho inimigo. Cada lado rola até 3 dados; empate é da defesa. O tanque soma +1 ao atacar e aguenta dois golpes. A artilharia bombardeia antes do primeiro dado (no máximo 3 peças por ataque).</p>
    <h3>3 · Remanejar</h3><p>Uma movimentação por turno. Só tanques andam dois territórios.</p>
    <h3>Cartas</h3><p>Quem conquista um território no turno ganha uma carta. Três iguais ou três diferentes valem reforços cada vez maiores: 4, 6, 8, 10, 12, 15… Com 5 cartas, a troca é obrigatória.</p>
    <h3>Vitória</h3><p>Cumpra sua missão e mantenha até o fim da rodada.</p>
    <h3>Tabuleiro</h3><p>Arraste para mover, use a roda do mouse ou dois dedos para aproximar.</p>`)
}
function units() {
  const color = room && me ? player(me).color : '#d6301f'
  const img = unitPictures(color)
  const pips = (n) => '<span class="pips">' + [1, 2, 3].map((i) => `<i class="${i <= n ? 'f' : ''}"></i>`).join('') + '</span>'
  open('units', 'Cada peça tem um trabalho', `<div class="units">${KINDS.map((k) => {
    const u = UNITS[k]
    return `<section class="card"><img src="${img[k] || ''}" alt="${u.name}"><h2>${u.name}</h2><p class="red">${u.role}</p><div class="stat"><span>Custo</span>${pips(u.cost)}</div><div class="stat"><span>Ataque</span>${pips(u.stats[0])}</div><div class="stat"><span>Defesa</span>${pips(u.stats[1])}</div>${u.rows.map(([a, b]) => `<div class="stat"><span>${a}</span><b>${b}</b></div>`).join('')}</section>`
  }).join('')}</div>`, true)
}
function landSvg(code) {
  const parts = shapes[room.map][code].p
  const xs = parts.flat().map((p) => p[0]), ys = parts.flat().map((p) => p[1])
  const x = Math.min(...xs), y = Math.min(...ys)
  return `<svg class="land" viewBox="${x - 2} ${y - 2} ${Math.max(...xs) - x + 4} ${Math.max(...ys) - y + 4}" aria-hidden="true"><path d="${parts.map((p) => 'M' + p.join('L') + 'Z').join('')}" fill="#ffd98a" stroke="#1d1b16" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`
}
const HEAD = { i: '#c92a1a', t: '#1d5fc4', g: '#17743f', x: '#1d1b16' }
function cardFace(c, img) {
  const art = c.kind === 'x' ? '<span class="row">' + KINDS.map((k) => `<img src="${img[k]}" alt="" style="width:36px;height:36px">`).join('') + '</span>' : `<img src="${img[c.kind]}" alt="">`
  return `<strong>${c.territory ? esc(landName(c.territory)) : 'Coringa'}</strong>${c.territory ? landSvg(c.territory) : '<span></span>'}${art}<span>${c.kind === 'x' ? 'Qualquer peça' : UNITS[c.kind].name}</span>`
}
// Prefere o trio que ainda dá +2 soldados num território seu e gasta menos coringas.
function bestTrade(hand) {
  let best = null
  for (let a = 0; a < hand.length; a++)
    for (let b = a + 1; b < hand.length; b++)
      for (let c = b + 1; c < hand.length; c++) {
        const trio = [hand[a], hand[b], hand[c]]
        if (!validTrade(trio)) continue
        const score = (trio.some((k) => k.territory && land(k.territory).owner === me) ? 10 : 0) - trio.filter((k) => k.kind === 'x').length
        if (!best || score > best.score) best = { score, picks: [a, b, c] }
      }
  return best?.picks || []
}
function cards() {
  const deal = panelName !== 'cards' || !modal.open
  const g = G(), hand = g.players[me].cards, img = unitPictures(player(me).color)
  cardPick = cardPick.filter((i) => i < hand.length)
  const list = hand.map((c, i) => button('pickCard', cardFace(c, img), deal ? 'playcard deal' : 'playcard', `data-n="${i}" aria-pressed="${cardPick.includes(i)}" style="--head:${HEAD[c.kind]};--n:${i}"`)).join('')
  const can = mine() && g.phase === 'reinforce' && cardPick.length === 3 && !playing
  open('cards', `Próxima troca vale ${g.tradeValue} reforços`, `<div class="hand">${list || '<p>Nenhuma carta ainda. Conquiste um território para ganhar uma no fim do turno.</p>'}</div>
    <p>Marque três cartas iguais ou três diferentes. O coringa substitui qualquer uma. Território da carta que já é seu ganha +2 soldados.</p><div class="row wrap">${button('bestCards', 'Marcar o melhor trio', '', off(!findTrade(hand)))}${button('trade', 'Trocar as 3 marcadas', 'go', off(!can))}</div>`, true)
}
function alliances() {
  const g = G(), rounds = $('#rounds')?.value || '2'
  const rows = room.players
    .filter((p) => p.id !== me && owned(p.id).length)
    .map((p) => {
      const offer = g.offers.find((a) => a.from === p.id && a.to === me)
      const pact = g.alliances.find((a) => [me, p.id].includes(a.from) && [me, p.id].includes(a.to))
      const attr = `data-id="${p.id}"`
      const state = pact ? 'Até a rodada ' + pact.until : allied(p.id) ? 'Sua equipe' : offer ? `${offer.rounds} rod. ${button('accept', 'Aceitar', 'gold', attr)}${button('reject', 'Recusar', '', attr)}` : g.offers.some((a) => a.from === me && a.to === p.id) ? 'Proposta enviada' : button('offer', 'Propor trégua', '', attr)
      return `<div class="card seat">${chip(p)}<b class="grow">${esc(p.name)}</b>${state}</div>`
    })
    .join('')
  open('alliances', 'Alianças', `<p>Aliados não se atacam durante o acordo.</p><label class="option">Duração <select id="rounds">${[1, 2, 3].map((n) => `<option ${n == rounds ? 'selected' : ''} value="${n}">${n} rodada(s)</option>`).join('')}</select></label><div class="col">${rows}</div>`)
}
function chat() {
  const value = $('#message')?.value || ''
  open('chat', 'Chat da sala', `<div id="messages">${room.chat.map((m) => `<p><b>${esc(m.name)}</b> ${esc(m.message)}</p>`).join('') || '<p class="muted">Ainda não há mensagens.</p>'}</div>
    <form class="row" id="send"><input id="message" value="${esc(value)}" maxlength="180" autocomplete="off" required aria-label="Mensagem"><button class="gold">Enviar</button></form>`)
  $('#messages').scrollTop = 1e6
  $('#message').focus()
  $('#send').onsubmit = (e) => {
    e.preventDefault()
    const message = $('#message').value.trim()
    $('#message').value = ''
    if (message) request({ type: 'chat', message })
  }
}
function victory() {
  const g = G()
  open('victory', g.winners.includes(me) ? 'Vitória!' : 'Fim da partida', `<p>${g.winners.map(nick).join(' e ')} venceu na rodada ${g.round}.</p>
    <div class="col">${room.players.map((p) => `<div class="card seat">${chip(p)}<b class="grow">${esc(p.name)}</b><span>${owned(p.id).length} territórios</span></div>`).join('')}</div>
    <div class="row wrap">${host() ? button('rematch', 'Nova partida', 'go') : ''}${button('close', 'Ver o tabuleiro')}</div>`)
}

/* ---------- controles ---------- */
document.addEventListener('pointerdown', unlock, { once: true })
document.addEventListener('change', (e) => {
  const el = e.target
  if (el.id === 'picker') return el.value && choose(el.value)
  if (el.dataset.team) request({ type: 'team', id: el.dataset.team, team: el.value })
  if (['teams', 'events', 'seconds', 'mode'].includes(el.id)) request({ type: 'settings', settings: { [el.id]: el.id === 'seconds' ? Number(el.value) : el.id === 'mode' ? el.value : el.checked } })
})
const act = async (action) => {
  if (playing) return
  await request(action)
}
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-action]')
  if (!btn) return
  const { action, id, map, color, code, kind, n } = btn.dataset
  if (!['sound', 'less', 'more'].includes(action)) sfx('click')
  switch (action) {
    case 'createTab':
    case 'joinTab':
      return home(action === 'joinTab', $('#code')?.value || codeFromURL(), $('#name').value)
    case 'dice': {
      const names = ['Corvo', 'Lince', 'Falcão', 'Tigre', 'Águia', 'Lobo', 'Leão', 'Raposa', 'Puma', 'Urso']
      $('#name').value = names[Math.floor(Math.random() * names.length)] + ' ' + Math.floor(10 + Math.random() * 90)
      return
    }
    case 'solo': return startSolo()
    case 'resume':
      solo = false
      return request({ type: 'state', code, token: localStorage[key(code)] })
    case 'resumeSolo': {
      try {
        const saved = JSON.parse(localStorage['warseason-solo'])
        soloRoom = saved.room
        solo = true
        return request({ type: 'state', code: soloRoom.code, token: saved.token })
      } catch {
        delete localStorage['warseason-solo']
        return home()
      }
    }
    case 'sound':
      setMuted(!isMuted())
      if (isMuted()) { ambient = false; music(false) } else sfx('click')
      btn.outerHTML = square('sound', isMuted() ? 'volume-x' : 'volume-2', isMuted() ? 'Ativar som' : 'Desativar som')
      return
    case 'music':
      ambient = !ambient
      music(ambient)
      return renderGame()
    case 'close': return modal.close()
    case 'help': return help()
    case 'units': return units()
    case 'invite':
      try {
        await navigator.clipboard.writeText(invite(room.code))
        toast('Link de convite copiado!')
      } catch {
        open('invite', 'Convide seus amigos', `<p>Código <b>${room.code}</b></p><input readonly value="${esc(invite(room.code))}" aria-label="Link">`)
      }
      return
    case 'leave':
      return open('leave', 'Sair da sala?', `<p>${room.game && G().phase !== 'finished' && !solo ? 'Um bot assume suas tropas. Para voltar depois, apenas feche a aba.' : 'Sua vaga será liberada.'}</p><div class="row">${button('close', 'Cancelar')}${button('confirmLeave', 'Sair da sala', 'go')}</div>`)
    case 'confirmLeave': return solo ? forget(room.code) : request({ type: 'leave' })
    case 'vote': return request({ type: 'vote', map })
    case 'color': return request({ type: 'color', color })
    case 'ready': return request({ type: 'ready', ready: !player(me).ready })
    case 'remove': return request({ type: 'remove', id })
    case 'bot':
    case 'start':
    case 'rematch':
      modal.close()
      return request({ type: action })
    case 'chat': return chat()
    case 'alliances': return alliances()
    case 'offer': return request({ type: 'offer', to: id, rounds: Number($('#rounds').value) })
    case 'accept':
    case 'reject': return request({ type: 'reply', from: id, accept: action === 'accept' })
    case 'log': return open('log', 'Diário de guerra', G().log.slice().reverse().map((l) => `<p>${esc(l)}</p>`).join(''))
    case 'mission': return open('mission', 'Missão e continentes', `<div class="col">${missionCard()}${continentCard()}</div>`)
    case 'more_': return open('more', 'Mais', `<div class="col">${sideButtons()}</div>`)
    case 'cards':
      cardPick = []
      return cards()
    case 'pickCard': {
      const i = Number(n)
      cardPick = cardPick.includes(i) ? cardPick.filter((c) => c !== i) : [...cardPick, i].slice(-3)
      return cards()
    }
    case 'bestCards':
      cardPick = bestTrade(G().players[me].cards)
      return cards()
    case 'trade':
      modal.close()
      return act({ type: 'trade', cards: cardPick })
    case 'zoomIn': return board?.zoom(1.35)
    case 'zoomOut': return board?.zoom(1 / 1.35)
    case 'center': return board?.center()
    case 'skip':
      skip = true
      return board?.setSpeed(30)
    case 'fast':
      fast = !fast
      localStorage.fast = fast ? 'on' : 'off'
      board?.setSpeed(fast ? 2.4 : 1)
      return renderDock()
    case 'less':
    case 'more': {
      const max = limits()
      const g = G()
      const room_ = total(land(g.pending ? g.pending.from : source)) - 1
      const next = qty[kind] + (action === 'more' ? 1 : -1)
      if (next < 0 || next > max[kind] || (action === 'more' && total(qty) >= room_)) return
      qty[kind] = next
      sfx('click')
      return renderDock()
    }
    case 'all_units': {
      let room_ = total(land(G().pending.from)) - 1
      for (const k of ['t', 'g', 'i']) {
        qty[k] = Math.min(G().pending.max[k], room_)
        room_ -= qty[k]
      }
      return renderDock()
    }
    case 'place': return act({ type: 'place', to: source, unit: kind, count: 1 })
    case 'placeAll': return act({ type: 'place', to: source, unit: 'i', count: G().players[me].reserve })
    case 'undo': return act({ type: 'undo' })
    case 'next': return act({ type: 'next' })
    case 'attack':
    case 'attackAll': return act({ type: 'attack', from: source, to: destination, all: action === 'attackAll' })
    case 'transfer': return act({ type: 'transfer', units: { ...qty } })
    case 'move': return act({ type: 'move', from: source, to: destination, units: { ...qty } })
  }
})
// A velocidade acelerada por "Pular" volta ao normal quando a fila termina.
setInterval(() => {
  updateClock()
  if (!playing) board?.setSpeed(fast ? 2.4 : 1)
}, 500)

addEventListener('load', () => {
  const code = codeFromURL()
  home()
  if (code && sessionStorage[key(code)]) request({ type: 'state', code, token: sessionStorage[key(code)] })
  loop()
})
