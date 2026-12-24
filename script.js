import { maps } from './maps.js'
import { findTrade, validTrade, squadOf, BOOST, BOOST_AT } from './engine.js'
import { shapes } from './mapshapes.js'
import * as local from './rooms.js'
import { sfx, setMuted, isMuted, unlock, music, getVolumes, setVolume } from './audio.js'

const $ = (s) => document.querySelector(s)
const top_ = $('#top'), side = $('#side'), dock = $('#dock'), panel = $('#panel'), modal = $('#modal'), hud = $('#hud'), stage = $('#stage')
const icon = (n) => `<svg aria-hidden="true" class="icon"><use href="assets/icons.svg#${n}"></use></svg>`
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const button = (action, label, cls = '', attrs = '') => `<button type="button" class="${cls}" data-action="${action}" ${attrs}>${label}</button>`
const square = (action, symbol, label, cls = '') => button(action, icon(symbol), 'square ' + cls, `title="${label}" aria-label="${label}"`)
const off = (when) => (when ? 'disabled' : '')
const chip = (p) => `<i class="chip" style="--pc:${esc(p.color)}"></i>`

const UNITS = {
  i: { name: 'Soldado', many: 'Soldados', cost: 1, role: 'Segura território', stats: [1, 3], rows: [['Vida', '1 golpe'], ['Movimento', '1 território'], ['Combate', 'defende bem']] },
  t: { name: 'Tanque', many: 'Tanques', cost: 3, role: 'Rompe a linha', stats: [3, 2], rows: [['Vida', '2 golpes'], ['Movimento', '2 territórios'], ['Combate', '+1 ao atacar']] },
  g: { name: 'Artilharia', many: 'Artilharias', cost: 2, role: 'Ataca de longe', stats: [2, 1], rows: [['Vida', '1 golpe'], ['Movimento', '1 território'], ['Combate', '3 tiros antes da luta'], ['Limite', '3 peças disparam']] },
}
const KINDS = ['i', 't', 'g']
const shopKinds = () => (room?.settings.soldiersOnly ? ['i'] : KINDS)
const unitName = (k, n) => (n === 1 ? UNITS[k].name : UNITS[k].many)
const COLORS = ['Vermelho', 'Azul', 'Amarelo', 'Verde', 'Roxo', 'Rosa', 'Laranja', 'Turquesa']
const PHASES = ['reinforce', 'attack', 'move'], PHASE_NAMES = ['Reforçar', 'Atacar', 'Mover']
const stayed = (code) => Object.fromEntries(KINDS.map((k) => [k, land(code)[k] - (G().arrived?.[code]?.[k] || 0)]))

let room, me, token, clockDiff = 0, busy = false, solo = false
let board, boardKey, demoTimer, pictures = {}
let source, destination, selectionKey, qty = { i: 0, t: 0, g: 0 }, cardPick = []
let queue = [], playing = false, lastSeq = 0, skip = false, fast = localStorage.fast === 'on'
let mode = null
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
    setTimeout(loop, solo ? 250 : document.hidden ? 4000 : 600)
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
  music(false)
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
      board = window.WS.board(stage, { key: room.map, shapes: shapes[room.map], players: playerColors(), state: boardState(), onPick: choose, onHover: hover, sfx })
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
  if (source) code = null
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
  } else if (type === 'battle') {
    if (event.defender === me) {
      sfx('defend')
      showAlert(landName(event.to) + ' está sob ataque')
    }
    toast(`${landName(event.from)} ataca ${landName(event.to)}`)
  } else if (type === 'trade') {
    sfx('trade')
    toast(`${player(event.player)?.name} trocou cartas por ${event.value} reforços`)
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
// O que só pode ser contado depois da animação.
function conclude(event) {
  if (event.type === 'battle') {
    const lost = event.lostA.i + event.lostA.t + event.lostA.g
    toast(event.won ? `${player(event.player)?.name} conquistou ${landName(event.to)}` : `${landName(event.to)} resistiu`)
    if (event.defender === me && event.won) {
      sfx('lost')
      showAlert('Você perdeu ' + landName(event.to))
    } else if (event.player === me && !event.won) showAlert(`Ataque repelido: ${lost} ${lost === 1 ? 'tropa perdida' : 'tropas perdidas'}`)
  } else if (event.type === 'card') {
    if (event.player !== me) return toast(`${player(event.player)?.name} ganhou uma carta`)
    sfx('card')
    flash(`<div class="playcard" style="--head:${HEAD[event.card.kind]}">${cardFace(event.card, unitPictures(player(me).color))}</div>`)
  } else if (event.type === 'boost') {
    if (event.player !== me) return toast(`${player(event.player)?.name} ganhou uma carta de reforço`)
    sfx('card')
    flash(boostCard())
  } else if (event.type === 'boosted') {
    sfx('trade')
    toast(`${player(event.player)?.name} usou reforço: +${event.value} pontos`)
  }
}
const boostCard = () => `<div class="playcard boost" style="--head:#a86b00"><strong>Reforço</strong><span class="plus">+${BOOST}</span><span>pontos</span></div>`
function flash(html) {
  hud.querySelector('.newcard')?.remove()
  const el = document.createElement('div')
  el.className = 'newcard'
  el.innerHTML = html
  hud.append(el)
  setTimeout(() => el.remove(), 2000)
}
async function playQueue() {
  if (playing) return
  playing = true
  mode = destination = null
  renderDock()
  renderBoardUi()
  while (queue.length && board && boardKey.startsWith('game')) {
    const event = queue.shift()
    announce(event)
    // Uma fila longa acelera; só é cortada se ficar grande demais para acompanhar.
    if (skip || document.hidden || queue.length > 40) {
      conclude(event)
      continue
    }
    // Se a minha vez já chegou, o que falta passa depressa para não travar a jogada.
    const late = queue.some((e) => e.type === 'turn' && e.player === me)
    board.setSpeed(late ? 5 : queue.length > 4 ? 2.5 : fast ? 2.4 : 1)
    try {
      await board.play(event)
    } catch (error) {
      console.error(error)
    }
    conclude(event)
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
    ${square('volume', isMuted() ? 'volume-x' : 'volume-2', 'Volume')}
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
    <label class="option">Só soldados <input type="checkbox" id="soldiersOnly" ${off(!host())} ${s.soldiersOnly ? 'checked' : ''}></label>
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
      source = destination = mode = selectionKey = null
      music(getVolumes().drums > 0)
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
const near = (code) => mapDef().territories[code].neighbors
const attackTargets = (from) => (G().phase !== 'attack' || total(land(from)) < 2 ? [] : near(from).filter((to) => land(to).owner !== me && !allied(land(to).owner)))
function moveTargets(from) {
  if (total(land(from)) < 2 || !total(stayed(from))) return []
  const own = near(from).filter((to) => land(to).owner === me)
  if (!stayed(from).t) return own
  const far = own.flatMap(near).filter((c) => c !== from && land(c).owner === me)
  return [...new Set([...own, ...far])]
}
const targets = () => (!source || !mode ? [] : mode === 'attack' ? attackTargets(source) : moveTargets(source))
const isFar = () => source && destination && !near(source).includes(destination)
const canAct = () => mine() && !playing && G().phase !== 'finished' && owned(me).length > 0
const RED = '#ff3b24', GREEN = '#25e07c'
const squad = () => squadOf(land(source), total(land(source)) - 1)
// Quem pode agir nesta fase, para destacar antes mesmo da primeira escolha.
const mineCodes = () => Object.keys(G().territories).filter((c) => land(c).owner === me)
const ready = () => (G().phase === 'reinforce' ? [] : mineCodes().filter((c) => (G().phase === 'attack' ? attackTargets(c) : moveTargets(c)).length))
// Sem botões de modo: a fase diz se o toque no alvo ataca ou move.
const setMode = () => (mode = source && G().phase !== 'reinforce' ? (G().phase === 'move' ? 'move' : 'attack') : null)
function attackNow() {
  const go = { type: 'attack', from: source, to: destination }
  // A origem continua escolhida para atacar de novo.
  destination = null
  refresh()
  return act(go)
}
function choose(code) {
  const g = G()
  if (g.phase === 'finished') return
  if (!mine() || playing) return toast(describe(code))
  sfx('click')
  setMode()
  if (mode && targets().includes(code)) {
    destination = code
    if (mode === 'attack') {
      // Só soldados: ataca direto, sem janela de confirmação.
      const force = squad()
      if (!force.t && !force.g) return attackNow()
    } else {
      const free = stayed(source), most = total(land(source)) - 1
      qty = { i: 0, t: isFar() ? Math.min(free.t, most) : 0, g: 0 }
      if (!isFar()) for (const k of KINDS) qty[k] = Math.min(free[k], most - total(qty))
    }
  } else if (code === source) source = destination = mode = null
  else if (land(code).owner === me) {
    source = code
    destination = mode = null
  } else return toast(describe(code))
  refresh()
}
function refresh() {
  setMode()
  selection()
  renderDock()
  renderBoardUi()
}
function selection() {
  if (!board) return
  const color = mode === 'move' ? GREEN : RED
  if (!source && canAct()) return board.select(null, ready(), '#ffd23a'), board.arrow()
  board.select(source, destination ? [destination] : targets(), color)
  if (source && destination) board.arrow(source, destination, color)
  else board.arrow()
}
function limits() {
  const t = land(source)
  return isFar() ? { i: 0, t: stayed(source).t, g: 0 } : stayed(source)
}
const stepper = (k) => `<div class="stepper"><span>${UNITS[k].many}</span>${button('less', '−', '', `data-kind="${k}" aria-label="Menos ${UNITS[k].many}"`)}<b>${qty[k]}</b>${button('more', '+', '', `data-kind="${k}" aria-label="Mais ${UNITS[k].many}"`)}</div>`
const side_ = (label, code, n, note) => `<div class="side"><small>${label}</small><b>${chip(player(land(code).owner))} ${esc(landName(code))}</b><span class="count">${n}</span><small>${note}</small></div>`
function confirmHtml() {
  if (mode === 'move') {
    const l = limits()
    return `<h3>Mover de ${esc(landName(source))} para ${esc(landName(destination))}?</h3>${KINDS.filter((k) => l[k]).map(stepper).join('')}
      <p class="muted">${isFar() ? 'Tão longe, só tanques. ' : ''}Cada tropa anda uma vez por turno.</p>
      <div class="row">${button('move', 'Sim, mover', 'green grow', off(!total(qty)))}${button('back', 'Voltar')}</div>`
  }
  const force = squad(), target = land(destination)
  const parts = (t) => KINDS.filter((k) => t[k]).map((k) => t[k] + ' ' + unitName(k, t[k]).toLowerCase()).join(', ')
  const chance = window.WS?.odds(force, target, 1500, !G().barraged.includes(source)) ?? '?'
  return `<h3>Confirmar ataque?</h3><div class="versus">${side_('Você ataca de', source, total(force), parts(force))}<b class="red">→</b>${side_('Defende', destination, total(target), parts(target))}</div>
    <p class="center">Chance de conquistar: <b class="big">${chance}%</b></p>
    <div class="row">${button('attack', 'Sim, atacar', 'go grow')}${button('back', 'Voltar')}</div>`
}
// Atacar/Mover, confirmação e etiquetas ficam sobre o próprio tabuleiro.
function renderBoardUi() {
  const bar = $('#actions'), box = $('#confirm'), tags = $('#tags')
  if (!bar) return
  const open_ = canAct() && G().phase !== 'reinforce'
  const move = G().phase === 'move'
  const goals = open_ && source && !destination ? targets() : []
  bar.hidden = !open_ || !!destination
  if (!bar.hidden) {
    const hint = !source
      ? (ready().length ? `Toque num território seu destacado para ${move ? 'mover' : 'atacar'}` : move ? 'Nada para mover: encerre o turno' : 'Nenhum ataque possível: encerre os ataques')
      : goals.length
        ? `Agora toque no ${move ? 'destino ➜' : 'inimigo ⚔'}`
        : total(land(source)) < 2 ? 'Precisa de 2 tropas aqui' : move ? 'Daqui não dá para mover' : 'Nenhum inimigo vizinho'
    bar.innerHTML = `<span>${hint}</span>${source ? button('back', 'Cancelar') : ''}`
  }
  box.hidden = !open_ || !destination
  if (!box.hidden) box.innerHTML = confirmHtml()
  const marker = (code) => `<button type="button" class="tag hit ${mode}" data-action="target" data-at="${code}" data-code="${code}" aria-label="${mode === 'move' ? 'Mover para' : 'Atacar'} ${esc(landName(code))}" title="${esc(describe(code))}">${mode === 'move' ? '➜' : '⚔'}</button>`
  const html = open_ && source
    ? `<span class="tag own" data-at="${source}">SEU: ${esc(landName(source))}</span>${goals.map(marker).join('')}${destination ? `<span class="tag ${mode}" data-at="${destination}">${mode === 'attack' ? 'ALVO' : 'PARA'}: ${esc(landName(destination))}</span>` : ''}`
    : ''
  // Só redesenha quando muda, para o marcador não sumir debaixo do dedo.
  if (tags.dataset.html !== html) tags.innerHTML = tags.dataset.html = html
  placeTags()
}
function placeTags() {
  if (!board?.where) return
  for (const tag of document.querySelectorAll('#tags .tag')) {
    const [x, y] = board.where(tag.dataset.at)
    const at = `${Math.round(x)}px ${Math.round(y + (tag.classList.contains('own') ? -52 : tag.classList.contains('hit') ? 4 : 22))}px`
    if (tag.style.translate !== at) tag.style.translate = at
  }
}
function renderDock() {
  const g = G()
  if (!g) return
  setMode()
  const stats = g.players[me]
  const small = `<span class="only-small row">${button('mission', 'Missão')}${button('cards', 'Cartas ' + (stats.cards.length + stats.boosts), 'gold')}${button('more_', 'Mais')}</span>`
  let html
  if (playing) html = `<span class="headline grow">Batalha em andamento</span>${solo ? button('fast', fast ? 'Velocidade normal' : 'Acelerar') + button('skip', 'Pular animação', 'gold') : ''}`
  else if (g.phase === 'finished') html = `<span class="headline grow">Vitória de ${g.winners.map(nick).join(' e ')}</span>${host() ? button('rematch', 'Nova partida', 'go') : '<span>Aguardando o anfitrião</span>'}`
  else if (!owned(me).length) html = '<span class="headline grow">Você foi eliminado. Acompanhe a partida.</span>'
  else if (!mine()) html = `<span class="headline grow">Vez de ${nick(g.turn)}</span>`
  else if (g.phase === 'reinforce') {
    const canUnit = (k) => button('place', `${UNITS[k].name} · ${UNITS[k].cost}`, k === 'i' ? 'go' : '', `data-kind="${k}" ${off(!source || stats.reserve < UNITS[k].cost)}`)
    html = `<span class="headline">${source ? esc(landName(source)) : 'Toque num território seu'}<br><span class="red">${stats.reserve} pontos de reforço</span></span>
      ${shopKinds().map(canUnit).join('')}${shopKinds().length > 1 ? button('placeAll', 'Tudo em soldados', '', off(!source || !stats.reserve)) : ''}<span class="grow"></span>
      ${stats.boosts ? button('boost', 'Usar reforço +' + BOOST, 'gold') : ''}${findTrade(stats.cards) ? button('cards', 'Troca disponível: +' + g.tradeValue, 'gold ready') : ''}${button('undo', 'Desfazer')}${button('next', g.round === 1 ? 'Encerrar turno' : 'Ir para o ataque', 'gold', off(stats.cards.length >= 5))}`
  } else if (g.phase === 'attack') {
    html = `<span class="headline grow">${destination ? 'Confirme o ataque' : 'Ataque quantas vezes quiser'}</span>${button('next', 'Encerrar ataques', 'gold')}`
  } else {
    html = `<span class="headline grow">${destination ? 'Confirme o movimento' : 'Mova suas tropas'}</span>${button('next', 'Encerrar turno', 'gold')}`
  }
  dock.innerHTML = html + (canAct() ? picker() : '') + small
}
// Alternativa ao toque no mapa, para teclado e leitor de tela.
function picker() {
  const codes = [...new Set([...targets(), ...mineCodes()])]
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
  return `${button('cards', 'Cartas na mão: ' + (g.players[me].cards.length + g.players[me].boosts), 'gold')}
    ${button('alliances', 'Alianças' + (offers ? ' (' + offers + ')' : ''), offers ? 'go' : '')}
    ${button('units', 'Tropas e atributos')}${button('log', 'Diário de guerra')}${solo ? '' : chatButton()}`
}
function renderGame() {
  const g = G()
  const turnKey = [g.turn, g.round, g.phase].join()
  if (selectionKey !== turnKey) {
    source = destination = mode = null
    qty = { i: 0, t: 0, g: 0 }
    selectionKey = turnKey
  }
  if (source && land(source).owner !== me) source = destination = mode = null
  if (destination && !targets().includes(destination)) destination = null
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
    hud.innerHTML = `<div class="card phases"></div><div class="card tip" hidden></div><div id="tags"></div><div class="card" id="actions" hidden></div><div class="card" id="confirm" hidden></div><div class="tools">${button('zoomIn', '+', 'square', 'aria-label="Aproximar"')}${button('zoomOut', '−', 'square', 'aria-label="Afastar"')}${button('center', icon('globe'), 'square', 'aria-label="Ver o mapa todo"')}</div>`
    phases = hud.querySelector('.phases')
  }
  phases.innerHTML = `<span class="round">Rodada ${g.round}</span>${PHASES.map((k, i) => `<span class="${g.phase === k ? 'active' : ''}">${PHASE_NAMES[i]}</span>`).join('')}`
  side.innerHTML = `${g.contenders.length && g.phase !== 'finished' ? `<div class="card red">Vitória iminente: ${g.contenders.map(nick).join(', ')}</div>` : ''}
    ${missionCard()}${continentCard()}${g.event ? `<div class="card">${esc(g.event)}</div>` : ''}${sideButtons()}`
  renderDock()
  renderBoardUi()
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
function volume() {
  const v = getVolumes()
  const row = (id, label) => `<label class="slide"><span>${label}</span><input type="range" min="0" max="100" value="${Math.round(v[id] * 100)}" data-volume="${id}"><b>${Math.round(v[id] * 100)}%</b></label>`
  open('volume', 'Volume', `<div class="col">${row('master', 'Geral')}${row('effects', 'Efeitos')}${row('drums', 'Tambores')}${button('mute', icon(isMuted() ? 'volume-2' : 'volume-x') + (isMuted() ? 'Ligar o som' : 'Silenciar tudo'), isMuted() ? 'gold' : '')}</div>`)
}
// O livrinho: uma página por assunto.
let page = 0
function help() {
  const img = unitPictures(room && me ? player(me).color : '#d6301f'), only = room?.settings.soldiersOnly
  const unit = (k, text) => `<div class="lesson-unit"><img src="${img[k] || ''}" alt=""><p><b>${UNITS[k].name}</b><br>${text}</p></div>`
  const pages = [
    ['Seu objetivo', '<p>Cada jogador tem uma <b>missão secreta</b>, mostrada ao lado do mapa com o seu progresso.</p><p>Cumpra a missão e segure até o <b>fim da rodada</b>. Os outros ainda têm esse tempo para impedir você.</p>'],
    ['1 · Reforçar', `<p>No começo da vez você ganha pontos: metade dos seus territórios (no mínimo 3), e mais se dominar um continente inteiro. Na <b>primeira rodada</b> ninguém ataca.</p><p>Toque num <b>território seu</b>, escolha as tropas com − e + e confirme em <b>Colocar tropas</b>. Errou? Use <b>Desfazer</b>.</p><p>Pontos que sobram ficam guardados.</p>`],
    ['2 · Atacar', '<p>Toque num território seu e depois no <b class="red">⚔</b> do inimigo. Ataque <b>quantas vezes quiser</b> e toque em <b>Encerrar ataques</b>.</p><p>Com tanque ou artilharia aparece uma confirmação com a chance de conquistar; só com soldados o ataque sai direto. Todas as tropas disponíveis lutam até vencer ou cair.</p><p><b>Venceu:</b> os sobreviventes ocupam o território.<br><b>Perdeu:</b> quem ficou em casa está salvo.</p><p>Uma tropa sempre fica para guardar a origem.</p>'],
    ['3 · Mover', `<p>Depois dos ataques, toque num território seu e no <b class="green">➜</b> do destino. Mova quantas vezes quiser; cada tropa anda <b>uma vez</b> por turno.</p><p>Termine em <b>Encerrar turno</b>.${only ? '' : ' Só tanques andam dois territórios.'}</p>`],
    ['Cartas de troca', `<p>A <b>primeira conquista</b> do turno joga o dado, e ele decide a carta:</p>${only ? '<p>Nesta partida todas são de <b>Soldado</b>.</p>' : '<p>1 ou 2: Soldado · 3 ou 4: Artilharia<br>5: Tanque · 6: Coringa</p>'}<p>Junte <b>três iguais ou três diferentes</b> e troque no reforço. Cada troca da partida vale mais: 4, 6, 8, 10, 12, 15…</p><p>Se a carta for de um território seu, ele ganha 2 soldados. Com 5 cartas, trocar é obrigatório.</p>`],
    ['Cartas de reforço', `<p>Conquiste <b>${BOOST_AT} territórios no mesmo turno</b> para ganhar uma.</p><p>Use quando quiser, na hora de reforçar: ela vale <b class="gold-text">+${BOOST} pontos</b> na hora. Fica em <b>Cartas</b>.</p>`],
    ['As peças', only ? unit('i', 'Custa 1. Nesta partida só existem soldados.') : unit('i', 'Custa 1. A melhor para defender.') + unit('g', 'Custa 2. Até 3 peças atiram antes da luta. Defende mal.') + unit('t', 'Custa 3. Aguenta 2 golpes, ataca com +1 e anda 2 territórios.')],
    ['Alianças e tela', '<p>Em <b>Alianças</b>, proponha uma trégua de 1 a 3 rodadas. Aliados não se atacam.</p><p>Arraste o mapa para mover. Use a roda do mouse ou dois dedos para aproximar.</p><p>Toque em qualquer território para ver as tropas dele. O volume fica no alto-falante do topo.</p>'],
  ]
  page = Math.max(0, Math.min(pages.length - 1, page))
  const last = page === pages.length - 1
  open('help', pages[page][0], `<div class="lesson">${pages[page][1]}</div><div class="row spread">${button('pagePrev', 'Voltar', '', off(!page))}<span class="muted">${page + 1} de ${pages.length}</span>${last ? button('close', 'Jogar', 'gold') : button('pageNext', 'Próximo', 'gold')}</div>`)
}
function units() {
  const color = room && me ? player(me).color : '#d6301f'
  const img = unitPictures(color)
  const pips = (n) => '<span class="pips">' + [1, 2, 3].map((i) => `<i class="${i <= n ? 'f' : ''}"></i>`).join('') + '</span>'
  open('units', 'Cada peça tem um trabalho', `<div class="units">${shopKinds().map((k) => {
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
  const boosts = g.players[me].boosts
  const extra = `<h3>Cartas de reforço: ${boosts}</h3><div class="row">${boosts ? boostCard() : ''}<div><p>Valem +${BOOST} pontos na hora do reforço. Conquiste ${BOOST_AT} territórios no mesmo turno para ganhar uma.</p>${boosts ? button('boost', 'Usar agora', 'gold', off(!mine() || g.phase !== 'reinforce' || playing)) : ''}</div></div>`
  open('cards', `Próxima troca vale ${g.tradeValue} reforços`, `<div class="hand">${list || '<p>Nenhuma carta ainda. Conquiste um território para rolar o dado e ganhar uma.</p>'}</div>
    <p>Marque três cartas iguais ou três diferentes. O coringa substitui qualquer uma. Território da carta que já é seu ganha +2 soldados.</p><div class="row wrap">${button('bestCards', 'Marcar o melhor trio', '', off(!findTrade(hand)))}${button('trade', 'Trocar as 3 marcadas', 'go', off(!can))}</div>${extra}`, true)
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
  if (el.dataset.volume) return sfx('place_i')
  if (el.dataset.team) request({ type: 'team', id: el.dataset.team, team: el.value })
  if (['teams', 'events', 'seconds', 'mode', 'soldiersOnly'].includes(el.id)) request({ type: 'settings', settings: { [el.id]: el.id === 'seconds' ? Number(el.value) : el.id === 'mode' ? el.value : el.checked } })
})
document.addEventListener('input', (e) => {
  const el = e.target
  if (!el.dataset.volume) return
  setVolume(el.dataset.volume, el.value / 100)
  el.nextElementSibling.textContent = el.value + '%'
  if (el.dataset.volume === 'drums') music(!!room?.game && getVolumes().drums > 0)
})
const act = async (action) => {
  if (playing) return
  await request(action)
}
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-action]')
  if (!btn) return
  const { action, id, map, color, code, kind, n } = btn.dataset
  if (!['less', 'more'].includes(action)) sfx('click')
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
    case 'volume': return volume()
    case 'mute':
      setMuted(!isMuted())
      sfx('click')
      document.querySelector('#top [data-action=volume]').outerHTML = square('volume', isMuted() ? 'volume-x' : 'volume-2', 'Volume')
      return volume()
    case 'close': return modal.close()
    case 'help':
      page = 0
      return help()
    case 'pageNext':
    case 'pagePrev':
      page += action === 'pageNext' ? 1 : -1
      return help()
    case 'boost':
      modal.close()
      return act({ type: 'boost' })
    case 'target': return choose(code)
    case 'back':
      if (destination) destination = null
      else source = null
      return refresh()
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
      const next = qty[kind] + (action === 'more' ? 1 : -1)
      if (next < 0 || (action === 'more' && (next > limits()[kind] || total(qty) >= total(land(source)) - 1))) return
      qty[kind] = next
      sfx('click')
      return renderBoardUi()
    }
    case 'place': return act({ type: 'place', to: source, unit: kind, count: 1 })
    case 'placeAll': return act({ type: 'place', to: source, unit: 'i', count: G().players[me].reserve })
    case 'undo': return act({ type: 'undo' })
    case 'next': return act({ type: 'next' })
    case 'attack': return attackNow()
    case 'move': {
      const go = { type: 'move', from: source, to: destination, units: { ...qty } }
      source = destination = mode = null
      refresh()
      return act(go)
    }
  }
})
// A velocidade acelerada por "Pular" volta ao normal quando a fila termina.
setInterval(() => {
  updateClock()
  if (!playing) board?.setSpeed(fast ? 2.4 : 1)
}, 500)

// As etiquetas acompanham o território quando o mapa se move.
;(function follow() {
  placeTags()
  requestAnimationFrame(follow)
})()

addEventListener('load', () => {
  const code = codeFromURL()
  home()
  if (code && sessionStorage[key(code)]) request({ type: 'state', code, token: sessionStorage[key(code)] })
  loop()
})
