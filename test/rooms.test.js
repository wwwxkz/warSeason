import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { chmod, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('HTTP · convite, autenticação, votação, prontidão, sigilo, retorno e saída', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'warseason-'))
  let url, server
  async function boot() {
    server = spawn(process.execPath, ['server.js'], {
      env: { ...process.env, PORT: 0, DATA_DIR: dir },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    const [message] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(10000) })
    const port = message.toString().trim().match(/porta (\d+)$/)?.[1]
    assert.ok(port, 'O servidor deve anunciar a porta selecionada pelo sistema')
    url = 'http://127.0.0.1:' + port
  }
  async function stop() {
    const exit = once(server, 'exit')
    server.kill()
    await exit
  }
  t.after(async () => {
    if (server && server.exitCode === null && !server.killed) await stop()
    await rm(dir, { force: true, recursive: true })
  })
  await boot()
  let code
  async function post(type, token, params = {}, fail = false) {
    const response = await fetch(url + '/api', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, type, token, ...params }),
    })
    const body = await response.json()
    assert.equal(response.ok, !fail, type + ' ' + response.status + ' ' + body.error)
    return body
  }
  assert.equal((await fetch(url + '/health')).status, 200)
  await post('create', null, { name: '   ' }, true)
  const alice = await post('create', null, { name: 'Alice' })
  const a = alice.token
  code = alice.room.code
  assert.match(code, /^[A-Z0-9]{6}$/)
  assert.equal((await fetch(url + '/data/' + code + '.json')).status, 404)
  assert.equal((await fetch(url + '/?sala=' + code)).status, 200)
  await post('join', null, { name: 'alice' }, true)
  const bob = await post('join', null, { name: 'Beto' })
  const b = bob.token
  assert.notEqual(a, b)
  assert.ok(!JSON.stringify(bob).includes(a))
  assert.notEqual(bob.room.players[0].color, bob.room.players[1].color)
  await post('color', b, { color: bob.room.players[0].color }, true)
  await post('state', alice.me, {}, true)
  await post('bot', b, {}, true)
  await post('settings', b, { settings: { seconds: 30 } }, true)
  await post('settings', a, { settings: { seconds: 60 } })
  await post('start', a, {}, true)
  await post('vote', a, { map: 'americas' })
  await post('vote', b, { map: 'classic' })
  await post('bot', a)
  await post('ready', a, { ready: true })
  await post('start', a, {}, true)
  await post('ready', b, { ready: true })
  await post('start', b, {}, true)
  const { room } = await post('start', a)
  assert.equal(room.map, 'americas')
  assert.equal(Object.keys(room.game.territories).length, 13)
  assert.equal(room.game.players[bob.me].goal, undefined)
  assert.ok(room.game.players[alice.me].goal)
  assert.ok(!JSON.stringify(room).includes(b))
  await post('join', null, { name: 'Eve' }, true)
  await post('place', b, { to: 'BR', unit: 'i', count: 1 }, true)
  await post('chat', a, { message: 'Olá' })
  assert.equal((await post('state', b)).room.chat[0].message, 'Olá')
  await stop()
  await boot()
  const restored = await post('state', b)
  assert.deepEqual(restored.room.game.territories, room.game.territories)
  assert.equal(restored.me, bob.me)
  assert.equal(restored.room.game.players[alice.me].goal, undefined)
  assert.ok(restored.room.game.players[bob.me].goal)
  await post('leave', a)
  assert.equal((await post('state', b)).room.host, bob.me)
  await post('state', a, {}, true)
  await post('leave', b)
  await post('state', b, {}, true)
})

test('Capacidade de seis, validade das escolhas, revogação da prontidão e revanche', async () => {
  const { apply, createRoom } = await import('../rooms.js')
  const room = createRoom('ABCDEF')
  const { token } = apply(room, { type: 'create', name: 'Luísa' })
  const run = (type, data = {}) => apply(room, { type, token, ...data })
  for (let i = 0; i < 5; i++) run('bot')
  assert.throws(() => run('bot'))
  assert.throws(() => run('vote', { map: 'constructor' }))
  assert.throws(() => run('vote', { map: ['classic'] }))
  run('vote', { map: 'classic' })
  assert.equal(new Set(room.players.map((p) => p.color)).size, 6)
  run('ready', { ready: true })
  run('settings', { settings: { teams: true, mode: 'world' } })
  assert.throws(() => run('start'))
  run('ready', { ready: true })
  run('start')
  assert.equal(room.game.players[room.host].progress.need, 42)
  assert.throws(() => run('rematch'))
  room.game.phase = 'finished'
  run('rematch')
  assert.equal(room.game, null)
  assert.ok(room.players.every((p) => p.vote === null && p.ready === p.bot))
})

test('HTTP · volume sem escrita sinaliza falha, mantém a sala salva e se recupera sem reiniciar', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'warseason-volume-'))
  // Running tests as root would bypass chmod. Run the child unprivileged in that case.
  const childUser = process.getuid?.() === 0 ? { uid: 1000, gid: 1000 } : {}
  if (childUser.uid) {
    const { chown } = await import('node:fs/promises')
    await chown(dir, childUser.uid, childUser.gid)
  }
  const child = spawn(process.execPath, ['server.js'], {
    ...childUser, env: { ...process.env, PORT: 0, DATA_DIR: dir }, stdio: ['ignore', 'pipe', 'pipe'],
  })
  t.after(async () => {
    if (child.exitCode === null && !child.killed) {
      const exit = once(child, 'exit')
      child.kill()
      await exit
    }
    await chmod(dir, 0o700)
    await rm(dir, { force: true, recursive: true })
  })
  const [ready] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(10000) })
  const base = 'http://127.0.0.1:' + ready.toString().trim().split(' ').pop()
  const post = (body) => fetch(base + '/api', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const create = { type: 'create', name: 'Ana' }
  const first = await (await post(create)).json()
  const auth = { token: first.token, code: first.room.code }
  const file = join(dir, auth.code + '.json')
  const before = await readFile(file, 'utf8')
  assert.equal((await fetch(base + '/health')).status, 200)
  await chmod(dir, 0o500)
  const failure = await post(create)
  assert.equal(failure.status, 503)
  assert.match((await failure.json()).error, /permissão/)
  assert.equal((await post({ ...auth, type: 'bot' })).status, 503)
  assert.equal((await fetch(base + '/health')).status, 503)
  assert.equal(await readFile(file, 'utf8'), before)
  const state = await (await post({ ...auth, type: 'state' })).json()
  assert.equal(state.room.players.length, 1)
  await chmod(dir, 0o700)
  assert.equal((await fetch(base + '/health')).status, 200)
  assert.equal((await post(create)).status, 200)
  assert.equal((await post({ type: 'join', code: auth.code, name: 'Beto' })).status, 200)
  assert.equal((await readdir(dir)).length, 2)
})

test('Ações da sala: passos de bot ritmados, sigilo de cartas e salas antigas', async () => {
  const { apply, createRoom, advance, view } = await import('../rooms.js')
  const room = createRoom('ABCDEF')
  const { token, me } = apply(room, { type: 'create', name: 'Ana' })
  apply(room, { type: 'bot', token })
  apply(room, { type: 'ready', token, ready: true })
  apply(room, { type: 'start', token })
  const bot = room.players[1].id
  apply(room, { type: 'next', token })
  apply(room, { type: 'next', token })
  apply(room, { type: 'next', token })
  assert.equal(room.game.turn, bot)
  const before = room.seq
  assert.equal(advance(room, room.botAt - 1), false)
  let now = room.botAt
  assert.equal(advance(room, now), true)
  assert.equal(room.game.events.filter((e) => e.seq > before).length, 1)
  const wait = room.botAt - now
  assert.ok(wait >= 900 && wait <= 2500)
  for (let i = 0; i < 200 && room.game.turn === bot; i++) {
    now = room.botAt
    const seq = room.seq
    assert.equal(advance(room, now), true)
    const rolled = room.game.events.some((e) => e.seq > seq && e.type === 'dice')
    if (rolled) assert.equal(room.botAt - now, 2500)
    else assert.ok(room.botAt - now >= 900 && room.botAt - now <= 1400)
  }
  assert.equal(room.game.turn, me)
  room.game.players[bot].cards = [{ territory: null, kind: 'x' }]
  const seen = view(room, me).game
  assert.equal(seen.players[bot].cardCount, 1)
  for (const key of ['cards', 'goal', 'progress', 'mission']) assert.equal(seen.players[bot][key], undefined)
  assert.ok(seen.players[me].goal && seen.players[me].progress)
  assert.equal(seen.deck, undefined)
  assert.equal(seen.discard, undefined)
  delete room.game.events
  assert.equal(advance(room), true)
  assert.equal(room.game, null)
})
