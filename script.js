import { maps } from './maps.js'

const $ = (selector) => document.querySelector(selector)
const app = $('#app'),
  modal = $('#modal')
const icon = (name) =>
  `<svg aria-hidden="true" class="icon"><use href="assets/icons.svg#${name}"></use></svg>`
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const button = (action, label, cls = '', options = '') =>
  `<button type="button" class="${cls}" data-action="${action}" ${options}>${label}</button>`
const square = (action, symbol, label) =>
  button(action, icon(symbol), 'square', `title="${label}" aria-label="${label}"`)
const player = (id) => room.players.find((p) => p.id === id)
const nick = (id) => esc(player(id)?.name)
const my = () => player(me)
const host = () => room.host === me
const chip = (p) => `<i class="chip" style="--pc:${p.color}"></i>`
const disabled = (when) => (when ? 'disabled' : '')
const codeFromURL = () =>
  new URLSearchParams(location.search).get('sala')?.trim().toUpperCase().slice(0, 6) || ''
const invite = (code) => location.origin + location.pathname + '?sala=' + encodeURIComponent(code)
let room,
  me,
  token,
  clockDiff = 0,
  busy = false,
  page,
  panel,
  noticeTimer,
  audio,
  vector,
  observer
let source,
  destination,
  selectionTurn,
  count = 1,
  sound = localStorage.sound !== 'off'
const key = (code) => 'warseason-' + code

function beep(high = false) {
  if (!sound || !window.AudioContext) return
  audio ??= new AudioContext()
  const oscillator = audio.createOscillator(),
    volume = audio.createGain()
  oscillator.frequency.value = high ? 660 : 310
  oscillator.connect(volume).connect(audio.destination)
  volume.gain.setValueAtTime(0.065, audio.currentTime)
  volume.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + (high ? 0.5 : 0.12))
  oscillator.start()
  oscillator.stop(audio.currentTime + 0.55)
}
function tools() {
  $('#tools').innerHTML =
    (room
      ? `<div class="smallLogo">WAR <span>SEASON</span></div>
    <button data-action="invite" class="roomCode" title="Copiar convite">${room.code} ${icon('copy')}</button>`
      : '') +
    `<div class="toolset">${button('help', icon('book-open') + '<span>Como jogar</span>', 'help', 'aria-label="Como jogar"')}
    ${square('sound', sound ? 'volume-2' : 'volume-x', sound ? 'Desativar som' : 'Ativar som')}
    ${room ? square('leave', 'log-out', 'Sair da sala') : ''}</div>`
}
function notice(message) {
  const el = $('#notice')
  el.textContent = message
  el.hidden = false
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => (el.hidden = true), 3600)
}
function openPanel(id, title, content) {
  panel = id
  modal.innerHTML = `<div class="row spread"><h2 id="modal-title">${title}</h2>${square('close', 'x', 'Fechar')}</div>${content}<div role="alert" id="modal-error"></div>`
  if (!modal.open) modal.showModal()
}
modal.onclose = () => {
  panel = null
}
function help() {
  openPanel(
    'help',
    icon('book-open') + ' Como jogar',
    `
    <h3>Prepare a partida</h3><p>Crie uma sala, copie o convite ou compartilhe o código. Jogue com 2 a 6 pessoas ou adicione bots. Cada jogador escolhe sua cor, vota no mapa e marca que está pronto. O anfitrião inicia a partida.</p>
    <h3>Missão e vitória</h3><p>Em equipe, todos têm o mesmo objetivo. O anfitrião escolhe entre missões secretas, conquistar três territórios além dos iniciais ou dominar todo o mapa. Mantenha a conquista até o fim da rodada, quando todos terão jogado. Fique de olho nos avisos de vitória iminente.</p>
    <h3>1 · Reforçar</h3><p>Selecione um território seu no mapa e distribua as tropas da reserva. Reforços não usados ficam guardados para o seu próximo turno. Antes de terminar os reforços, troque três cartas iguais ou uma de cada tipo por mais cinco tropas.</p>
    <h3>2 · Atacar</h3><p>Escolha uma origem com ao menos duas tropas e depois um inimigo vizinho. Ataque uma vez ou até conquistar ou ficar com uma tropa. No empate dos dados, a defesa vence. Ao conquistar, escolha quantas tropas extras enviar. Você pode atacar novamente.</p>
    <h3>3 · Remanejar</h3><p>Mova tropas uma vez entre territórios seus e vizinhos, deixando pelo menos uma na origem, ou encerre o turno. Conquiste ao menos um território para receber uma carta.</p>
    <h3>Diplomacia e eventos</h3><p>Combine alianças de 1 a 3 rodadas. Aliados não podem se atacar durante o acordo. Eventos, quando ativados, podem alterar os exércitos. Se a conexão cair, volte pelo mesmo navegador.</p>`,
  )
}
function home(join = false, code = '', name = localStorage.playerName || '') {
  page = 'home'
  document.body.className = page
  tools()
  app.innerHTML = `<div class="entry">
    <h1 aria-label="War Season">
      <span class="stars" aria-hidden="true"><i></i>★ <b>★</b> ★<i></i></span>
      <span class="war">WAR</span><span class="banner"><b>SEASON</b></span>
    </h1>
    <section class="box entryBox">
      <div class="tabs">
        ${button('createTab', icon('flag') + 'Criar sala', join ? '' : 'selected', 'aria-pressed="' + !join + '"')}
        ${button('joinTab', icon('log-in') + 'Entrar na sala', join ? 'selected' : '', 'aria-pressed="' + join + '"')}
      </div>
      <form id="entryForm">
        <label for="name">Seu nome</label>
        <div class="field">${icon('user')}<input id="name" name="name" value="${esc(name)}" required maxlength="20" autocomplete="nickname" placeholder="Digite seu nome">
          ${square('dice', 'dices', 'Sortear nome')}</div>
        ${
          join
            ? `<label for="code">Código da sala</label>
          <div class="field">${icon('shield')}<input id="code" value="${esc(code)}" required maxlength="6" autocomplete="off" placeholder="Ex. G7TK2A"></div>
          <details class="serverIP"><summary>Outro servidor por IP</summary>
            <input id="ip" aria-label="IP do servidor" autocomplete="off" placeholder="192.168.1.10:8080">
          </details>`
            : ''
        }
        <button class="primary big" type="submit">${join ? 'Entrar na sala' : 'Criar sala'} ${icon('arrow-right')}</button>
        <div id="resume"></div>
      </form>
      <div class="facts">${icon('users')} 2 a 6 jogadores <span>◆</span> ${icon('bot')} Bots disponíveis</div>
    </section>
  </div>`
  const resume = () => {
    const saved = $('#code')?.value.trim().toUpperCase() || localStorage.lastRoom
    $('#resume').innerHTML =
      saved && localStorage[key(saved)]
        ? button('resume', 'Voltar à sala ' + esc(saved), 'text', 'data-code="' + esc(saved) + '"')
        : ''
  }
  if ($('#code')) $('#code').oninput = resume
  resume()
  $('#entryForm').onsubmit = (e) => {
    e.preventDefault()
    const name = $('#name').value.trim()
    if (!name) return notice('Digite seu nome para jogar.')
    const code = $('#code')?.value.trim().toUpperCase()
    if (join && !/^[A-Z0-9]{6}$/.test(code)) return notice('Informe o código de seis caracteres.')
    const ip = $('#ip')?.value.trim()
    if (ip) {
      if (!/^(?:[0-9]{1,3}\.){3}[0-9]{1,3}(:[0-9]{1,5})?$/.test(ip))
        return notice('Informe um IPv4 e, se necessário, a porta.')
      try {
        const dest = new URL(location.protocol + '//' + ip)
        if (!ip.includes(':')) dest.port = location.port || (location.protocol === 'https:' ? '443' : '80')
        if (dest.origin !== location.origin) {
          dest.searchParams.set('sala', code)
          dest.hash = new URLSearchParams({ nome: name })
          location.assign(dest)
          return
        }
      } catch {
        return notice('Confira o endereço IP e a porta.')
      }
    }
    request({ type: join ? 'join' : 'create', name, code })
  }
}
function forget(code) {
  sessionStorage.removeItem(key(code))
  if (localStorage[key(code)] === token) localStorage.removeItem(key(code))
  if (localStorage.lastRoom === code && !localStorage[key(code)]) localStorage.removeItem('lastRoom')
  room = token = me = null
  $('#offline').hidden = true
  disposeMap()
  modal.close()
  history.replaceState(null, '', location.pathname)
  home()
}

async function request(action, poll = false) {
  if (busy && !poll) return
  const submit = $('#entryForm button[type=submit]')
  if (!poll) {
    busy = true
    if (submit) submit.disabled = true
  }
  const session = token
  const data = { code: room?.code, token, turn: room?.game?.deadline, ...action }
  try {
    const response = await fetch('/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(10000),
    })
    const result = await response.json()
    if (poll && token !== session) return
    if (!response.ok) {
      if (data.token && [403, 404].includes(response.status) && action.type === 'state') {
        token = data.token
        forget(data.code)
      }
      if (modal.open) $('#modal-error').textContent = result.error
      else notice(result.error)
      return
    }
    if (result.left) return forget(room.code)
    $('#offline').hidden = true
    clockDiff = result.now - Date.now()
    if (!result.room || (room && room.revision >= result.room.revision)) return
    const prev = room
    room = result.room
    me = result.me
    token = result.token || data.token
    if (!prev) {
      localStorage.playerName = my().name
      localStorage.lastRoom = room.code
      sessionStorage[key(room.code)] = localStorage[key(room.code)] = token
      history.replaceState(null, '', invite(room.code))
    }
    if (room.game?.turn === me && prev?.game?.turn !== me) beep(true)
    render()
  } catch (err) {
    console.error(err)
    if (room && poll) $('#offline').hidden = false
    else notice('Falha de conexão. Tente novamente.')
  } finally {
    if (!poll) {
      busy = false
      if (submit) submit.disabled = false
    }
  }
}
async function pollState() {
  if (room && !busy) await request({ type: 'state', revision: room.revision }, true)
  setTimeout(pollState, document.hidden ? 4000 : 1250)
}
function render() {
  const next = room.game ? 'game' : 'lobby'
  if (page !== next) {
    disposeMap()
    page = document.body.className = next
    modal.close()
    tools()
    app.innerHTML = ''
  }
  if (room.game) renderGame()
  else lobby()
  if (modal.open && panel === 'diplomacy') diplomacy()
  if (modal.open && panel === 'chat') chat()
}

const colors = ['Vermelho', 'Azul', 'Amarelo', 'Verde', 'Roxo', 'Rosa', 'Laranja', 'Turquesa']
function lobby() {
  const settings = room.settings
  const allReady = room.players.length >= 2 && room.players.every((p) => p.ready)
  const canStart = allReady && (!settings.teams || new Set(room.players.map((p) => p.team)).size >= 2)
  const seats = room.players
    .map(
      (p) => `
    <div class="seat">
      <span class="avatar" style="--pc:${p.color}">${icon(p.bot ? 'bot' : 'user')}</span>
      <div class="grow"><b>${esc(p.name)}</b> ${p.id === me ? '<small>(você)</small>' : ''}
        ${room.host === p.id ? icon('crown') : ''}
        <div class="${p.ready ? 'green' : 'muted'}">${p.ready ? 'Pronto' : 'Aguardando'}</div>
      </div>
      ${settings.teams ? `<select aria-label="Equipe de ${esc(p.name)}" data-team="${p.id}" ${disabled(p.id !== me && !(host() && p.bot))}>${['A', 'B', 'C'].map((t) => `<option value="${t}" ${p.team === t ? 'selected' : ''}>Equipe ${t}</option>`).join('')}</select>` : ''}
      ${host() && p.id !== me ? button('remove', icon('x'), 'square', `data-id="${p.id}" title="Remover jogador" aria-label="Remover ${esc(p.name)}"`) : ''}
    </div>`,
    )
    .join('')
  app.innerHTML = `<section class="box waiting">
    <div class="spread row lobbyTop"><div><div class="eyebrow">Código da sala</div><h2 class="code">${room.code}</h2></div>
      ${button('invite', icon('link') + 'Copiar convite', 'brass')}
    </div>
    <div class="columns">
      <div><div class="spread row"><h3>Jogadores · ${room.players.length}/6</h3>${host() && room.players.length < 6 ? button('bot', icon('plus') + 'Bot', 'outline') : ''}</div>
        ${seats}
        <div class="eyebrow">Sua cor</div>
        <div class="palette">${room.palette.map((c, i) => button('color', my().color === c ? icon('check') : '', 'swatch', `aria-label="${colors[i]}" title="${colors[i]}" data-color="${c}" style="--pc:${c}" ${disabled(room.players.some((p) => p.color === c && p.id !== me))}`)).join('')}</div>
      </div>
      <div><h3>Vote no mapa</h3>
        <div class="maps">${Object.entries(maps)
          .map(([id, m]) =>
            button(
              'vote',
              `<div class="thumbnail" id="map-${id}"></div>
          <b>${m.name}</b><span>${Object.keys(m.territories).length} territórios</span><strong>${room.players.filter((p) => p.vote === id).length} voto(s)</strong>`,
              'mapChoice ' + (id === my().vote ? 'chosen' : ''),
              `data-map="${id}"`,
            ),
          )
          .join('')}</div>
        <p class="muted">Mapa atual · <b>${maps[room.map].name}</b></p>
        <div class="row spread"><h3>Regras</h3><small>${host() ? 'Você é o anfitrião' : 'Definidas pelo anfitrião'}</small></div>
        <label class="option">Objetivo <select id="mode" ${disabled(!host())}>${Object.entries({
          mission: 'Missão secreta',
          quick: 'Ganhar 3 territórios',
          world: 'Dominar o mapa',
        })
          .map(
            ([v, text]) => `<option value="${v}" ${settings.mode === v ? 'selected' : ''}>${text}</option>`,
          )
          .join('')}</select></label>
        <label class="option">Tempo por turno <select id="seconds" ${disabled(!host())}>${[30, 60, 90, 120, 180, 300].map((s) => `<option value="${s}" ${s === settings.seconds ? 'selected' : ''}>${s} s</option>`).join('')}</select></label>
        <label class="option">Jogar em equipes<input type="checkbox" id="teams" ${disabled(!host())} ${settings.teams ? 'checked' : ''}></label>
        <label class="option">Eventos mundiais<input type="checkbox" id="events" ${disabled(!host())} ${settings.events ? 'checked' : ''}></label>
      </div>
    </div>
    <div class="row controls">
      ${chatButton()}
      ${button('ready', icon('check') + (my().ready ? 'Cancelar pronto' : 'Estou pronto'), my().ready ? 'outline' : 'brass')}
      ${host() ? button('start', 'Iniciar partida' + icon('swords'), 'primary', disabled(!canStart)) : ''}
    </div>
    <div class="hint">${!allReady ? 'São necessários ao menos dois jogadores, todos prontos.' : !canStart ? 'Dividam-se em pelo menos duas equipes.' : host() ? 'Todos prontos para começar!' : 'Aguardando o anfitrião iniciar.'}</div>
  </section>`
  // Thumbnails reuse jVectorMap's paths without attaching interactive map listeners.
  for (const [id, m] of Object.entries(maps)) {
    const def = jvm.Map.maps[m.vector]
    $('#map-' + id).innerHTML =
      `<svg viewBox="0 0 ${def.width} ${def.height}" aria-hidden="true">${Object.values(def.paths)
        .map((p) => `<path d="${p.path}"/>`)
        .join('')}</svg>`
  }
}
function chatButton() {
  return button(
    'chat',
    icon('messages-square') + 'Chat' + (room.chat.length ? ' · ' + room.chat.length : ''),
    'outline',
  )
}
function chat() {
  const value = $('#message')?.value || ''
  openPanel(
    'chat',
    'Chat da sala',
    `<div id="messages">${room.chat.map((m) => `<p><b>${esc(m.name)}</b> ${esc(m.message)}</p>`).join('') || '<p class="muted">Ainda não há mensagens.</p>'}</div>
    <form class="row" id="send"><input id="message" value="${esc(value)}" maxlength="180" autocomplete="off" placeholder="Escreva uma mensagem" required>
    <button aria-label="Enviar" class="brass">${icon('send')}</button></form>`,
  )
  $('#messages').scrollTop = $('#messages').scrollHeight
  $('#message').focus()
  $('#send').onsubmit = (e) => {
    e.preventDefault()
    const message = $('#message').value.trim()
    if (message) {
      $('#message').value = ''
      request({ type: 'chat', message })
    }
  }
}
function allied(id) {
  return (
    (room.settings.teams && player(id).team === my().team) ||
    room.game.alliances.some((a) => [a.to, a.from].includes(me) && [a.to, a.from].includes(id))
  )
}
function diplomacy() {
  const g = room.game
  const rounds = $('#rounds')?.value || '2'
  openPanel(
    'diplomacy',
    'Alianças',
    `
    <p>Durante um acordo, nenhum dos dois pode atacar o outro. A rodada atual já conta.</p>
    <label class="option">Duração <select id="rounds">${[1, 2, 3].map((n) => `<option ${n == rounds ? 'selected' : ''} value="${n}">${n} rodada(s)</option>`).join('')}</select></label>
    ${room.players
      .filter((p) => p.id !== me && territoryCount(p.id))
      .map((p) => {
        const offer = g.offers.find((a) => a.from === p.id && a.to === me)
        const pact = g.alliances.find((a) => [me, p.id].includes(a.from) && [me, p.id].includes(a.to))
        const attr = 'data-id="' + p.id + '"'
        return `<div class="row seat">${chip(p)}<b class="grow">${esc(p.name)}</b>${
          pact
            ? 'Até a rodada ' + pact.until
            : allied(p.id)
              ? 'Sua equipe'
              : offer
                ? offer.rounds +
                  ' rod. ' +
                  button('accept', 'Aceitar', 'brass', attr) +
                  button('reject', icon('x'), 'outline', attr + ' aria-label="Recusar"')
                : g.offers.some((a) => a.from === me && a.to === p.id)
                  ? 'Enviada'
                  : button('offer', 'Propor', 'outline', attr)
        }</div>`
      })
      .join('')}
    ${g.alliances.length ? '<h3>Acordos ativos</h3>' + g.alliances.map((a) => `<p>${nick(a.from)} e ${nick(a.to)} · até a rodada ${a.until}</p>`).join('') : ''}`,
  )
}

const territoryCount = (id) => Object.values(room.game.territories).filter((t) => t.owner === id).length
const territoryName = (id) => maps[room.map].territories[id]?.name
const phaseNames = {
  reinforce: 'Reforços',
  attack: 'Ataque',
  move: 'Remanejamento',
  finished: 'Fim da partida',
}
function disposeMap() {
  observer?.disconnect()
  vector?.remove()
  observer = vector = source = destination = selectionTurn = null
}
function mountGame() {
  delete app.dataset.victory
  app.innerHTML = `<section class="board box"><div id="turn"></div><div id="map"></div><div id="orders"></div></section>
    <aside class="box"><div id="stats"></div><div id="log"></div></aside>`
  const def = maps[room.map]
  vector = new jvm.Map({
    container: window.jQuery('#map'),
    map: def.vector,
    backgroundColor: 'transparent',
    zoomOnScroll: false,
    zoomMax: 6,
    regionStyle: {
      initial: { stroke: '#142434', 'stroke-width': room.map === 'classic' ? 3 : 1, 'stroke-opacity': 1 },
      hover: { 'fill-opacity': 0.76, cursor: 'pointer' },
    },
    labels: { regions: { render: (code) => String(room.game.territories[code].troops) } },
    regionLabelStyle: {
      initial: { fill: '#fff4da', 'font-size': '15', 'font-family': 'Source', 'font-weight': '800' },
    },
    onRegionTipShow: (event, tip, code) => {
      const t = room.game.territories[code]
      tip.text(territoryName(code) + ' · ' + player(t.owner).name + ' · ' + t.troops + ' tropa(s)')
    },
  })
  let down
  const map = $('#map')
  map.addEventListener('pointerdown', (e) => {
    down = e
  })
  map.addEventListener('pointerup', (e) => {
    const code = e.target.dataset.code
    if (
      code &&
      down?.pointerId === e.pointerId &&
      Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 7
    )
      choose(code)
    down = null
  })
  map.addEventListener('keydown', (e) => {
    if (e.target.dataset.code && ['Enter', ' '].includes(e.key)) {
      e.preventDefault()
      choose(e.target.dataset.code)
    }
  })
  // During a viewport change the grid can briefly collapse. jVectorMap divides by
  // the preceding base scale, so even a single zero-size update breaks future zooms.
  const instance = vector
  window.jQuery(window).off('resize', instance.onResize)
  observer = new ResizeObserver(() => {
    if (instance !== vector || !map.clientWidth || !map.clientHeight) return
    if (instance.container.width() > 0 && instance.container.height() > 0) instance.updateSize()
  })
  observer.observe(map)
}
function targets(from) {
  const g = room.game
  if (!from || g.phase === 'reinforce' || g.territories[from].troops < 2) return []
  return maps[room.map].territories[from].neighbors.filter((to) => {
    const id = g.territories[to].owner
    return g.phase === 'move' ? id === me : id !== me && !allied(id)
  })
}
function choose(id) {
  const g = room.game,
    t = g.territories[id]
  if (g.phase === 'finished') return
  if (g.turn !== me || g.pending)
    return notice(territoryName(id) + ' · ' + player(t.owner).name + ' · ' + t.troops + ' tropa(s)')
  if (source === id) source = destination = null
  else if (targets(source).includes(id)) destination = id
  else if (t.owner === me) {
    if (t.troops < 2 && g.phase !== 'reinforce') return notice('Deixe ao menos uma tropa na origem.')
    source = id
    destination = null
  } else
    return notice(
      g.phase === 'reinforce'
        ? 'Escolha um território seu.'
        : 'Escolha primeiro a origem e depois um vizinho destacado.',
    )
  count = g.phase === 'reinforce' ? g.players[me].reserve : 1
  orders()
}
function updateClock() {
  if (!$('#timer') || !room?.game) return
  const time = Math.max(0, Math.ceil((room.game.deadline - Date.now() - clockDiff) / 1000))
  $('#timer').textContent = Math.floor(time / 60) + ':' + String(time % 60).padStart(2, '0')
  $('#timer').classList.toggle('urgent', time <= 10)
}
function quantity(min, max) {
  count = Math.max(min, Math.min(count, max))
  return `<div class="quantity">${square('less', 'minus', 'Diminuir')}<input aria-label="Quantidade de tropas" type="number" id="amount" min="${min}" max="${max}" value="${count}">${square('more', 'plus', 'Aumentar')}${button('max', 'Máx.', 'text')}</div>`
}
function orders() {
  const g = room.game,
    mine = g.turn === me,
    moves = targets(source)
  for (const [code, region] of Object.entries(vector.regions)) {
    const t = g.territories[code]
    region.element.setStyle('fill', player(t.owner).color)
    region.element.label.node.textContent = t.troops
    const shape = region.element.shape.node
    shape.setAttribute('tabindex', '0')
    shape.setAttribute('role', 'button')
    shape.setAttribute(
      'aria-label',
      territoryName(code) + ' · ' + player(t.owner).name + ' · ' + t.troops + ' tropas',
    )
    shape.classList.toggle(
      'dim',
      !!source && g.phase !== 'reinforce' && !moves.includes(code) && source !== code,
    )
    shape.classList.toggle('chosen', source === code || destination === code)
  }
  const stats = g.players[me]
  let text = '',
    controls = ''
  if (g.phase === 'finished') {
    text = 'Vitória de ' + g.winners.map(nick).join(' e ')
    controls = host() ? button('rematch', 'Nova partida', 'brass') : 'Aguardando o anfitrião'
  } else if (!territoryCount(me)) {
    text = 'Você foi eliminado. Acompanhe a partida.'
  } else if (!mine) {
    text = 'Aguarde o turno de ' + nick(g.turn) + '.'
  } else if (g.pending) {
    text = 'Território conquistado!'
    controls = button('transferPanel', 'Enviar tropas', 'brass')
  } else if (g.phase === 'reinforce') {
    text = source ? territoryName(source) : 'Escolha um território seu para reforçar.'
    controls =
      `<b>Reserva · ${stats.reserve}</b>` +
      (source ? quantity(1, stats.reserve) + button('place', 'Reforçar', 'primary') : '')
  } else {
    const attack = g.phase === 'attack'
    text = !source
      ? 'Escolha uma origem com duas ou mais tropas.'
      : territoryName(source) +
        (destination
          ? ' → ' + territoryName(destination)
          : moves.length
            ? ' · Escolha um vizinho destacado.'
            : ' · Sem vizinhos disponíveis.')
    if (destination)
      controls = attack
        ? button('attack', icon('dices') + 'Atacar', 'primary') + button('all', 'Até o fim', 'outline')
        : quantity(1, g.territories[source].troops - 1) + button('move', 'Mover e encerrar', 'primary')
    controls += button('next', (attack ? 'Remanejar' : 'Fim do turno') + icon('chevron-right'), 'brass')
  }
  $('#orders').innerHTML = `<div class="orderText">${text}</div><div class="row wrap">${controls}</div>`
}
function transferPanel() {
  const p = room.game.pending
  count = 0
  openPanel(
    'transfer',
    'Território conquistado!',
    `<p>${territoryName(p.from)} → ${territoryName(p.to)}</p>
    <p>Uma tropa já ocupou o território. Quantas tropas extras deseja mover?</p>
    <div class="row wrap">${quantity(0, p.max)}${button('transfer', 'Confirmar', 'primary')}</div>`,
  )
}
function renderGame() {
  const g = room.game,
    mine = g.turn === me,
    finished = g.phase === 'finished'
  if (!vector) mountGame()
  const turnKey = [g.turn, g.round, g.phase, !!g.pending].join()
  if (selectionTurn !== turnKey) {
    source = destination = null
    selectionTurn = turnKey
    if (panel === 'transfer') modal.close()
  }
  if (destination && !targets(source).includes(destination)) destination = null
  $('#turn').innerHTML = `<div class="row spread wrap">
    <div><div class="eyebrow">Rodada ${g.round} · ${maps[room.map].name}</div>
      <h2>${finished ? 'Fim da partida' : chip(player(g.turn)) + (mine ? 'Sua vez' : 'Vez de ' + nick(g.turn))}</h2>
    </div>
    <div class="row phases">${['reinforce', 'attack', 'move'].map((k, i) => `<span class="${k === g.phase ? 'active' : ''}">${i + 1}. ${phaseNames[k]}</span>`).join('')}</div>
    ${finished ? '' : '<div class="row timer">' + icon('clock') + '<b id="timer"></b></div>'}</div>
    ${g.contenders.length && !finished ? `<div class="alert">Vitória iminente · ${g.contenders.map(nick).join(', ')}</div>` : ''}
    ${g.event ? `<div class="event">${esc(g.event)}</div>` : ''}`
  updateClock()
  orders()
  const stats = g.players[me],
    offers = g.offers.filter((a) => a.to === me).length
  $('#stats').innerHTML = `<h3>${icon('target')} Sua missão</h3><p>${esc(stats.goal)}</p>
    <div class="row spread"><h3>Jogadores</h3><small title="Territórios e tropas no mapa">Terr. / Tropas</small></div>
    ${room.players
      .map((p) => {
        const list = Object.values(g.territories).filter((t) => t.owner === p.id)
        return `<div class="row score ${list.length ? '' : 'out'} ${g.turn === p.id ? 'active' : ''}">${chip(p)}
        <b class="grow">${esc(p.name)} ${p.id === me ? '(você)' : ''} ${p.bot ? icon('bot') : ''}</b>
        ${room.settings.teams ? 'Eq. ' + p.team : ''}
        <span>${list.length} / ${list.reduce((n, t) => n + t.troops, 0)}</span>
      </div>`
      })
      .join('')}
    <div class="row wrap sideActions">${button('cards', icon('layers') + 'Cartas · ' + stats.cards.length, 'outline')}
    ${button('diplomacy', icon('handshake') + 'Alianças' + (offers ? ' (' + offers + ')' : ''), offers ? 'brass' : 'outline')}
    ${chatButton()}</div><h3>Diário de guerra</h3>`
  $('#log').innerHTML = g.log
    .slice()
    .reverse()
    .map((l) => `<div>${esc(l)}</div>`)
    .join('')
  if (mine && g.pending && !modal.open) transferPanel()
  if (finished && !modal.open && !app.dataset.victory) {
    app.dataset.victory = 'true'
    openPanel(
      'victory',
      icon('trophy') + ' Vitória!',
      `<p>${g.winners.map(nick).join(' e ')} · Rodada ${g.round}</p>${host() ? button('rematch', 'Nova partida', 'primary') : button('close', 'Ver tabuleiro', 'brass')}`,
    )
  }
}

document.addEventListener('change', (e) => {
  const el = e.target
  if (el.dataset.team) request({ type: 'team', id: el.dataset.team, team: el.value })
  if (['teams', 'events', 'seconds', 'mode'].includes(el.id)) {
    request({
      type: 'settings',
      settings: {
        [el.id]: el.id === 'seconds' ? Number(el.value) : el.id === 'mode' ? el.value : el.checked,
      },
    })
  }
  if (el.id === 'amount') amount(0)
})
function amount(delta) {
  const el = $('#amount')
  if (el) el.value = count = Math.max(+el.min, Math.min(+el.max, Math.trunc(Number(el.value)) + delta))
}
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('button')
  if (!btn) return
  const { action, id, map, color, code } = btn.dataset
  if (action !== 'sound') beep()
  switch (action) {
    case 'createTab':
    case 'joinTab':
      home(action === 'joinTab', $('#code')?.value || codeFromURL(), $('#name').value)
      break
    case 'dice': {
      const names = ['Corvo', 'Lince', 'Falcão', 'Tigre', 'Águia', 'Lobo', 'Leão', 'Raposa', 'Puma', 'Urso']
      $('#name').value =
        names[Math.floor(Math.random() * names.length)] + ' ' + Math.floor(10 + Math.random() * 90)
      break
    }
    case 'resume':
      return request({ type: 'state', code, token: localStorage[key(code)] })
    case 'sound':
      sound = !sound
      localStorage.sound = sound ? 'on' : 'off'
      beep()
      tools()
      break
    case 'close':
      modal.close()
      break
    case 'help':
      help()
      break
    case 'invite': {
      const url = invite(room.code)
      try {
        await navigator.clipboard.writeText(url)
        notice('Link de convite copiado!')
      } catch {
        openPanel(
          'invite',
          'Convide seus amigos',
          `<p>Compartilhe o código <b>${room.code}</b> ou copie o link.</p><input id="url" value="${esc(url)}" readonly>`,
        )
        $('#url').select()
        if (document.execCommand('copy')) {
          modal.close()
          notice('Link de convite copiado!')
        }
      }
      break
    }
    case 'leave':
      openPanel(
        'leave',
        'Sair da sala?',
        `<p>${room.game && room.game.phase !== 'finished' ? 'Um bot assumirá suas tropas. Para voltar depois, apenas feche a aba.' : 'Sua vaga será liberada.'}</p>
      <div class="row">${button('close', 'Cancelar', 'outline')}${button('confirmLeave', 'Sair da sala', 'primary')}</div>`,
      )
      break
    case 'confirmLeave':
      return request({ type: 'leave' })
    case 'vote':
      return request({ type: 'vote', map })
    case 'color':
      return request({ type: 'color', color })
    case 'ready':
      return request({ type: 'ready', ready: !my().ready })
    case 'remove':
      return request({ type: 'remove', id })
    case 'chat':
      chat()
      break
    case 'diplomacy':
      diplomacy()
      break
    case 'offer':
      return request({ type: 'offer', to: id, rounds: Number($('#rounds').value) })
    case 'accept':
    case 'reject':
      return request({ type: 'reply', from: id, accept: action === 'accept' })
    case 'cards': {
      const g = room.game,
        cards = g.players[me].cards
      openPanel(
        'cards',
        'Suas cartas',
        `<p>${cards.map(esc).join(' · ') || 'Nenhuma carta ainda.'}</p>
        <p>Conquiste um território para ganhar uma carta ao fim do turno. Troque três iguais ou três diferentes por cinco tropas durante os reforços.</p>
        ${button('trade', 'Trocar cartas', 'brass', disabled(g.turn !== me || g.phase !== 'reinforce' || cards.length < 3))}`,
      )
      break
    }
    case 'trade':
      modal.close()
      return request({ type: action })
    case 'less':
      amount(-1)
      break
    case 'more':
      amount(1)
      break
    case 'max':
      amount(Infinity)
      break
    case 'transferPanel':
      transferPanel()
      break
    case 'transfer':
    case 'place':
    case 'move':
      amount(0)
      return request({ type: action, count, from: source, to: action === 'place' ? source : destination })
    case 'attack':
    case 'all':
      return request({ type: 'attack', from: source, to: destination, all: action === 'all' })
    case 'next':
    case 'bot':
    case 'start':
    case 'rematch':
      return request({ type: action })
  }
})
const initial = codeFromURL()
const suggestedName = new URLSearchParams(location.hash.slice(1)).get('nome')
home(!!initial, initial, suggestedName?.slice(0, 20) || undefined)
if (suggestedName) history.replaceState(null, '', location.pathname + location.search)
if (initial && sessionStorage[key(initial)])
  request({ type: 'state', code: initial, token: sessionStorage[key(initial)] })
setInterval(updateClock, 500)
pollState()
