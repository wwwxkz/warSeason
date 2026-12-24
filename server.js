import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { readFileSync, mkdirSync, readdirSync, writeFileSync, renameSync, unlinkSync } from 'node:fs'
import { extname, join } from 'node:path'
import { advance, apply, createRoom, newCode, view } from './rooms.js'

const dataDir = process.env.DATA_DIR || './data'
const rooms = new Map()
const visits = new Map()
mkdirSync(dataDir, { recursive: true })
for (const name of readdirSync(dataDir)) {
  if (!/^[A-Z0-9]{6}\.json$/.test(name)) continue
  const room = JSON.parse(readFileSync(join(dataDir, name), 'utf8'))
  rooms.set(room.code, room)
}

// Create a new file for each attempt. A failed write or rename leaves the old save intact.
function atomicWrite(path, content) {
  const temp = path + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(temp, content, { mode: 0o600, flag: 'wx', flush: true })
    renameSync(temp, path)
  } catch (error) {
    if (error.code !== 'EEXIST') {
      try {
        unlinkSync(temp)
      } catch (cleanupError) {
        if (cleanupError.code !== 'ENOENT') console.error('Limpeza de gravação:', cleanupError.code)
      }
    }
    throw error
  }
}

let nextProbe = 0
function checkStorage() {
  // Bound disk traffic even when several monitors query the endpoint at once.
  if (Date.now() < nextProbe) return
  const probe = join(dataDir, '.probe-' + randomUUID())
  atomicWrite(probe, 'warseason')
  unlinkSync(probe)
  nextProbe = Date.now() + 5000
}

function save(room) {
  const path = join(dataDir, room.code + '.json')
  try {
    if (room.host) {
      atomicWrite(path, JSON.stringify(room))
      rooms.set(room.code, room)
    } else {
      unlinkSync(path)
      rooms.delete(room.code)
    }
  } catch (error) {
    nextProbe = 0
    throw error
  }
}

function storageFailure(error) {
  if (['ENOSPC', 'EDQUOT'].includes(error.code)) {
    return 'O servidor está sem espaço para salvar a sala. Avise o administrador.'
  }
  if (['EACCES', 'EPERM', 'EROFS'].includes(error.code)) {
    return 'O servidor não tem permissão para salvar a sala. Verifique o volume de partidas.'
  }
  if (error.syscall) return 'O armazenamento das salas está indisponível. Tente novamente.'
}

// A single process serializes all changes. A rejected action never reaches disk.
function command(body) {
  let code = body.code
  if (body.type === 'create') {
    do {
      code = newCode()
    } while (rooms.has(code))
  }
  const current = body.type === 'create' ? createRoom(code) : rooms.get(code)
  if (!current) return [404, { error: 'Sala não encontrada. Confira o código.' }]
  const room = structuredClone(current)
  if (advance(room)) save(structuredClone(room))
  let result
  try {
    result = apply(room, body)
  } catch (err) {
    if (err instanceof TypeError) return [400, { error: 'Ação inválida.' }]
    return [err.status || 400, { error: err.message }]
  }
  if (body.type !== 'state') {
    room.updated = Date.now()
    save(room)
  }
  if (result.left) return [200, result]
  return [
    200,
    {
      ...result,
      now: Date.now(),
      room: body.type === 'state' && body.revision === room.revision ? null : view(room, result.me),
    },
  ]
}

setInterval(() => {
  for (const current of rooms.values()) {
    try {
      if (Date.now() - current.updated > 7 * 86400000) {
        save({ code: current.code, host: null })
      } else if (
        current.game &&
        current.game.phase !== 'finished' &&
        (current.players.find((p) => p.id === current.game.turn)?.bot
          ? current.botAt
          : current.game.deadline) <= Date.now()
      ) {
        const room = structuredClone(current)
        if (advance(room)) save(room)
      }
    } catch (error) {
      console.error('Falha ao atualizar sala', current.code, error)
    }
  }
}, 500).unref()
setInterval(() => visits.clear(), 60000).unref()

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain',
}
const server = createServer(async (req, res) => {
  const json = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(data))
  }
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  )
  try {
    const path = req.url.split('?')[0]
    if (path === '/health') {
      checkStorage()
      return json(200, { ok: true })
    }
    if (req.method === 'POST' && path === '/api') {
      if (req.headers['content-type']?.split(';')[0] !== 'application/json')
        return json(415, { error: 'Use JSON.' })
      let raw = ''
      req.setEncoding('utf8')
      for await (const part of req) {
        raw += part
        if (raw.length > 4096) return json(413, { error: 'Requisição muito grande.' })
      }
      let data
      try {
        data = JSON.parse(raw)
      } catch {}
      if (typeof data?.type !== 'string') return json(400, { error: 'Pedido inválido.' })
      const key = req.socket.remoteAddress + (data.type === 'create' ? ':create' : '')
      const count = (visits.get(key) || 0) + 1
      visits.set(key, count)
      if (count > (data.type === 'create' ? 30 : 1800))
        return json(429, { error: 'Muitos pedidos. Aguarde um minuto.' })
      return json(...command(data))
    }
    const file = path === '/' ? 'index.html' : path.slice(1)
    if (
      req.method === 'GET' &&
      (['index.html', 'style.css', 'script.js', 'maps.js', 'mapshapes.js', 'board.js', 'audio.js', 'engine.js', 'rooms.js'].includes(file) ||
        (/^assets\/[a-zA-Z0-9_./-]+$/.test(file) && !file.includes('..'))) &&
      mime[extname(file)]
    ) {
      try {
        const content = readFileSync(new URL(file, import.meta.url))
        res.writeHead(200, {
          'Content-Type': mime[extname(file)],
          'Cache-Control': file.startsWith('assets/') ? 'public, max-age=3600' : 'no-cache',
        })
        return res.end(content)
      } catch (err) {
        if (err.code !== 'ENOENT') throw err
      }
    }
    json(404, { error: 'Não encontrado.' })
  } catch (err) {
    const message = storageFailure(err)
    if (message) {
      console.error('Armazenamento de salas:', err.syscall, err.code)
      if (!res.headersSent) json(503, { ok: false, error: message })
      return
    }
    console.error(err)
    if (!res.headersSent) json(500, { error: 'Não foi possível concluir a ação no servidor.' })
  }
})

server.listen(Number(process.env.PORT || 8080), '0.0.0.0', () => {
  console.log('War Season online na porta', server.address().port)
})
