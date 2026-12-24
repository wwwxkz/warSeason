// Efeitos sonoros do War Season, todos sintetizados com a Web Audio API (nenhum arquivo).
// Uso: unlock() num gesto do usuário; depois sfx('cannon', { delay: 0.2, volume: 0.8 }).

let ctx, bus, verb, hiss, musicBus, musicTimer, master
let muted = false
let wantMusic = false
const lastPlayed = new Map()

const clamp = (v, min, max) => Math.min(max, Math.max(min, v))
const rand = (min, max) => min + Math.random() * (max - min)

// Volumes de 0 a 1, guardados no aparelho.
const volumes = { master: 0.7, effects: 0.8, drums: 0.2 }
try {
  const saved = JSON.parse(globalThis.localStorage?.getItem('volumes') || '{}')
  for (const k of Object.keys(volumes)) if (saved[k] >= 0 && saved[k] <= 1) volumes[k] = saved[k]
} catch {}
const DRUMS = 0.45
export const getVolumes = () => ({ ...volumes })
export function setVolume(name, value) {
  if (!Object.hasOwn(volumes, name)) return
  volumes[name] = clamp(Number(value) || 0, 0, 1)
  try {
    globalThis.localStorage?.setItem('volumes', JSON.stringify(volumes))
  } catch {}
  try {
    if (name === 'master' && master) master.gain.setTargetAtTime(volumes.master, ctx.currentTime, 0.02)
    if (name === 'drums' && musicTimer) {
      musicBus.gain.cancelScheduledValues(ctx.currentTime)
      musicBus.gain.setTargetAtTime(DRUMS * volumes.drums, ctx.currentTime, 0.05)
    }
  } catch {}
}

export function isMuted() {
  try {
    const saved = globalThis.localStorage?.getItem('sound')
    if (saved) return saved === 'off'
  } catch {}
  return muted
}

export function setMuted(value) {
  muted = !!value
  try {
    globalThis.localStorage?.setItem('sound', muted ? 'off' : 'on')
  } catch {}
  try {
    if (muted) {
      // Derruba o barramento: corta o que está tocando e o que já foi agendado.
      stopLoop()
      bus?.disconnect()
      bus = verb = undefined
    } else if (wantMusic) startLoop()
  } catch {}
}

function context() {
  if (ctx && ctx.state !== 'closed') return ctx
  const Context = globalThis.AudioContext || globalThis.webkitAudioContext
  if (!Context) return
  ctx = new Context()
  bus = verb = hiss = undefined
  return ctx
}

export function unlock() {
  try {
    if (!context()) return
    if (ctx.state !== 'running') ctx.resume()?.catch(() => {})
    if (wantMusic && !isMuted()) startLoop()
  } catch {}
}

// sons -> bus -> compressor -> ganho -> limitador suave (nunca passa de 0.95) -> saída
function output() {
  if (bus) return bus
  bus = ctx.createGain()
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -16
  comp.knee.value = 10
  comp.ratio.value = 5
  comp.attack.value = 0.003
  comp.release.value = 0.2
  const trim = ctx.createGain()
  trim.gain.value = 0.8
  const limiter = ctx.createWaveShaper()
  const curve = new Float32Array(2049)
  for (let i = 0; i < curve.length; i++) {
    const x = i / 1024 - 1
    const a = Math.abs(x)
    curve[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25))
  }
  limiter.curve = curve
  bus.connect(comp).connect(trim).connect(limiter)
  master = ctx.createGain()
  master.gain.value = volumes.master
  limiter.connect(master).connect(ctx.destination)

  // Ambiência curta de sala, gerada com ruído decaindo.
  const length = Math.floor(ctx.sampleRate * 1.3)
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate)
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel)
    for (let i = 0; i < length; i++) data[i] = rand(-1, 1) * (1 - i / length) ** 3
  }
  verb = ctx.createConvolver()
  verb.buffer = impulse
  const wet = ctx.createGain()
  wet.gain.value = 0.35
  verb.connect(wet).connect(bus)
  return bus
}

function noiseBuffer() {
  if (hiss) return hiss
  hiss = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const data = hiss.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = rand(-1, 1)
  return hiss
}

// Envelope: ataque linear, sustentação opcional e queda exponencial.
function envelope(out, t, { gain = 0.3, attack = 0.004, hold = 0, dur = 0.2, rev = 0 }) {
  const node = ctx.createGain()
  const top = t + attack + hold
  node.gain.setValueAtTime(0, t)
  node.gain.linearRampToValueAtTime(gain, t + attack)
  node.gain.setValueAtTime(gain, top)
  node.gain.exponentialRampToValueAtTime(0.0005, Math.max(t + dur, top + 0.01))
  node.gain.linearRampToValueAtTime(0, Math.max(t + dur, top + 0.01) + 0.01)
  node.connect(out)
  if (rev && verb) {
    const send = ctx.createGain()
    send.gain.value = rev
    node.connect(send).connect(verb)
  }
  return node
}

function filter(type, t, f, f2, dur, q = 0.8) {
  const node = ctx.createBiquadFilter()
  node.type = type
  node.Q.value = q
  node.frequency.setValueAtTime(f, t)
  if (f2) node.frequency.exponentialRampToValueAtTime(f2, t + dur)
  return node
}

function noise(out, t, opts) {
  const { type = 'lowpass', f = 1000, f2, q, dur = 0.2 } = opts
  const source = ctx.createBufferSource()
  source.buffer = noiseBuffer()
  source.loop = true
  source
    .connect(filter(type, t, f, f2, dur, q))
    .connect(envelope(out, t, opts))
  source.start(t, rand(0, 1.9))
  source.stop(t + Math.max(dur, (opts.attack || 0) + (opts.hold || 0)) + 0.05)
}

function tone(out, t, opts) {
  const { type = 'sine', f = 440, f2, dur = 0.2, lp, vibrato, detune = 0 } = opts
  const end = t + Math.max(dur, (opts.attack || 0) + (opts.hold || 0)) + 0.05
  const oscillator = ctx.createOscillator()
  oscillator.type = type
  oscillator.detune.value = detune
  oscillator.frequency.setValueAtTime(f, t)
  if (f2) oscillator.frequency.exponentialRampToValueAtTime(f2, t + dur)
  if (vibrato) {
    const lfo = ctx.createOscillator()
    const depth = ctx.createGain()
    lfo.frequency.value = vibrato[0]
    depth.gain.value = vibrato[1]
    lfo.connect(depth).connect(oscillator.frequency)
    lfo.start(t)
    lfo.stop(end)
  }
  const target = envelope(out, t, opts)
  if (lp) oscillator.connect(filter('lowpass', t, lp * 0.35, lp, 0.06)).connect(target)
  else oscillator.connect(target)
  oscillator.start(t)
  oscillator.stop(end)
}

// Metais (corneta): duas serras levemente desafinadas com o filtro abrindo no ataque.
function brass(out, t, f, dur, gain = 0.16) {
  for (const detune of [-7, 7])
    tone(out, t, {
      type: 'sawtooth',
      f,
      detune,
      gain,
      attack: 0.025,
      hold: dur * 0.65,
      dur,
      lp: f * 5,
      vibrato: [5.5, f * 0.006],
      rev: 0.4,
    })
}

// Chapa de metal: parciais inarmônicas.
function metal(out, t, f, dur, gain) {
  ;[1, 1.48, 2.21, 2.93, 4.07].forEach((ratio, i) =>
    tone(out, t, { type: 'triangle', f: f * ratio, dur: dur / (1 + i * 0.35), gain: gain / (1 + i * 0.3), rev: 0.3 }),
  )
}

function bell(out, t, f, dur, gain = 0.2) {
  tone(out, t, { f, dur, gain, rev: 0.4 })
  tone(out, t, { f: f * 2.76, dur: dur * 0.4, gain: gain * 0.35 })
}

function thud(out, t, gain = 0.5, f = 130) {
  tone(out, t, { f, f2: f * 0.4, dur: 0.14, gain })
}

function snare(out, t, gain = 0.3) {
  noise(out, t, { type: 'bandpass', f: 2200, q: 0.7, dur: 0.11, gain, rev: 0.2 })
  tone(out, t, { type: 'triangle', f: 210, f2: 150, dur: 0.07, gain: gain * 0.6 })
}

function timpani(out, t, gain = 0.5, f = 90) {
  tone(out, t, { f: f * 1.25, f2: f * 0.8, dur: 0.6, gain, rev: 0.3 })
  noise(out, t, { f: 500, f2: 120, dur: 0.18, gain: gain * 0.6 })
}

function boom(out, t, size) {
  tone(out, t, { f: 150 / size, f2: 28, dur: 0.5 * size, gain: 0.85, rev: 0.3 })
  noise(out, t, { f: 3200 / size, f2: 90, dur: 0.55 * size, gain: 0.7, rev: 0.5 })
  noise(out, t, { type: 'highpass', f: 1800, dur: 0.05, gain: 0.45 })
}

const recipes = {
  click(out, t) {
    noise(out, t, { type: 'bandpass', f: 3200, q: 3, dur: 0.025, gain: 0.5, attack: 0.001 })
    tone(out, t, { f: 1300, f2: 700, dur: 0.045, gain: 0.18, attack: 0.001 })
  },
  error(out, t) {
    for (const at of [0, 0.14]) {
      tone(out, t + at, { type: 'square', f: 155, hold: 0.07, dur: 0.11, gain: 0.2, lp: 1100 })
      tone(out, t + at, { type: 'square', f: 164, hold: 0.07, dur: 0.11, gain: 0.16, lp: 1100 })
    }
  },
  turn(out, t) {
    // Toque de corneta: sol dó mi SOL.
    brass(out, t, 392, 0.14)
    brass(out, t + 0.15, 523.25, 0.14)
    brass(out, t + 0.3, 659.25, 0.14)
    brass(out, t + 0.45, 783.99, 0.6, 0.19)
    snare(out, t, 0.18)
    timpani(out, t + 0.45, 0.35, 130)
  },
  otherTurn(out, t) {
    tone(out, t, { type: 'triangle', f: 330, dur: 0.18, gain: 0.2, rev: 0.3 })
    tone(out, t + 0.13, { type: 'triangle', f: 262, dur: 0.28, gain: 0.18, rev: 0.3 })
  },
  place_i(out, t) {
    // Peça pequena de plástico/madeira pousando no tabuleiro.
    noise(out, t, { type: 'bandpass', f: 1900, q: 2, dur: 0.04, gain: 0.55, attack: 0.001 })
    thud(out, t, 0.25, 320)
  },
  place_t(out, t) {
    thud(out, t, 0.55, 150)
    noise(out, t, { type: 'bandpass', f: 800, q: 1.5, dur: 0.09, gain: 0.45 })
    metal(out, t + 0.02, 520, 0.16, 0.07)
  },
  place_g(out, t) {
    thud(out, t, 0.7, 95)
    noise(out, t, { f: 600, dur: 0.16, gain: 0.45, rev: 0.3 })
    metal(out, t + 0.04, 300, 0.4, 0.11)
    metal(out, t + 0.17, 340, 0.3, 0.07)
  },
  march(out, t) {
    for (let i = 0; i < 6; i++) {
      const at = t + i * 0.19 + rand(0, 0.012)
      const gain = i % 2 ? 0.34 : 0.46
      noise(out, at, { type: 'bandpass', f: rand(550, 750), q: 1.1, dur: 0.085, gain, rev: 0.15 })
      noise(out, at + 0.025, { type: 'highpass', f: 2500, dur: 0.045, gain: gain * 0.25 })
      thud(out, at, gain * 0.6, 110)
    }
  },
  tankMove(out, t) {
    const body = { attack: 0.18, hold: 0.75, dur: 1.2 }
    tone(out, t, { ...body, type: 'sawtooth', f: 43, f2: 58, gain: 0.3, lp: 260, vibrato: [17, 5] })
    noise(out, t, { ...body, f: 180, gain: 0.55 })
    for (let at = 0.08; at < 1.1; at += 0.095) {
      noise(out, t + at, { type: 'bandpass', f: rand(1400, 2300), q: 6, dur: 0.035, gain: 0.42 })
      tone(out, t + at, { type: 'triangle', f: rand(230, 290), dur: 0.035, gain: 0.08 })
    }
  },
  rifle(out, t) {
    noise(out, t, { type: 'highpass', f: 1100, dur: 0.07, gain: 0.75, attack: 0.001 })
    noise(out, t, { f: 3500, f2: 300, dur: 0.22, gain: 0.45, rev: 0.6 })
    thud(out, t, 0.4, 220)
  },
  cannon(out, t) {
    noise(out, t, { type: 'highpass', f: 900, dur: 0.05, gain: 0.7, attack: 0.001 })
    boom(out, t, 1)
    metal(out, t + 0.02, 180, 0.3, 0.09)
  },
  artillery(out, t) {
    boom(out, t, 1.9)
    tone(out, t, { f: 62, f2: 24, dur: 1.3, gain: 0.7 })
    noise(out, t + 0.12, { f: 260, f2: 60, attack: 0.08, dur: 1.4, gain: 0.55, rev: 0.6 })
  },
  incoming(out, t) {
    tone(out, t, { f: 2100, f2: 520, attack: 0.5, hold: 0.3, dur: 0.95, gain: 0.22, vibrato: [11, 18] })
    noise(out, t, { type: 'bandpass', f: 3000, f2: 700, q: 9, attack: 0.7, dur: 0.95, gain: 0.35 })
  },
  explosion(out, t) {
    boom(out, t, 1.35)
    noise(out, t + 0.04, { type: 'bandpass', f: 700, f2: 160, q: 0.6, dur: 0.8, gain: 0.5, rev: 0.4 })
    for (let i = 0; i < 14; i++)
      noise(out, t + 0.15 + rand(0, 0.7), { type: 'bandpass', f: rand(900, 4500), q: 4, dur: 0.035, gain: rand(0.08, 0.25) })
  },
  hit(out, t) {
    // Soldadinho caindo: impacto, gemido descendente e tombo com quique.
    noise(out, t, { type: 'bandpass', f: 1300, q: 1.2, dur: 0.07, gain: 0.55 })
    tone(out, t + 0.02, { type: 'sawtooth', f: 250, f2: 110, dur: 0.22, gain: 0.16, lp: 900 })
    thud(out, t + 0.22, 0.6, 170)
    noise(out, t + 0.22, { f: 900, dur: 0.08, gain: 0.35 })
    noise(out, t + 0.34, { type: 'bandpass', f: 1800, q: 3, dur: 0.04, gain: 0.25 })
  },
  tankHit(out, t) {
    noise(out, t, { type: 'highpass', f: 1500, dur: 0.06, gain: 0.6, attack: 0.001 })
    metal(out, t, 410, 0.9, 0.28)
    thud(out, t, 0.6, 120)
  },
  dice(out, t) {
    // Chacoalhar e depois os dados quicando até parar.
    for (const at of [0, 0.05, 0.09, 0.15, 0.2, 0.24, 0.31, 0.38, 0.47, 0.57, 0.7, 0.86]) {
      const when = t + at + rand(0, 0.015)
      const gain = 0.55 - at * 0.35
      noise(out, when, { type: 'bandpass', f: rand(2000, 3800), q: 5, dur: 0.03, gain: gain * 1.4, attack: 0.001 })
      tone(out, when, { type: 'triangle', f: rand(600, 950), dur: 0.035, gain: gain * 0.35, attack: 0.001 })
    }
  },
  defend(out, t) {
    for (let i = 0; i < 4; i++) {
      const f = i % 2 ? 466 : 622
      tone(out, t + i * 0.2, { type: 'square', f, hold: 0.14, dur: 0.19, gain: 0.17, lp: 2600, rev: 0.25 })
    }
    timpani(out, t, 0.45)
    timpani(out, t + 0.4, 0.45)
  },
  conquer(out, t) {
    brass(out, t, 523.25, 0.13, 0.13)
    brass(out, t + 0.12, 659.25, 0.13, 0.13)
    for (const f of [523.25, 659.25, 783.99, 1046.5]) brass(out, t + 0.25, f, 0.65, 0.075)
    timpani(out, t + 0.25, 0.5, 110)
    noise(out, t + 0.25, { type: 'highpass', f: 5000, dur: 0.6, gain: 0.22, rev: 0.3 })
  },
  lost(out, t) {
    brass(out, t, 311.13, 0.26, 0.13)
    brass(out, t + 0.27, 261.63, 0.26, 0.13)
    brass(out, t + 0.54, 207.65, 0.6, 0.15)
    timpani(out, t + 0.54, 0.45, 70)
  },
  card(out, t) {
    noise(out, t, { type: 'bandpass', f: 900, f2: 5000, q: 1.2, attack: 0.09, dur: 0.17, gain: 0.55 })
    noise(out, t + 0.17, { type: 'highpass', f: 2500, dur: 0.035, gain: 0.45, attack: 0.001 })
  },
  trade(out, t) {
    // Três cartas batidas na mesa e moedas.
    for (const at of [0, 0.09, 0.18])
      noise(out, t + at, { type: 'bandpass', f: 2600, q: 1.5, dur: 0.05, gain: 0.4 })
    bell(out, t + 0.3, 1318.5, 0.3, 0.17)
    bell(out, t + 0.39, 1760, 0.3, 0.17)
    bell(out, t + 0.48, 2093, 0.55, 0.19)
  },
  alliance(out, t) {
    ;[392, 493.88, 587.33, 783.99].forEach((f, i) =>
      tone(out, t + i * 0.09, { type: 'triangle', f, attack: 0.08, hold: 0.35, dur: 1.1 - i * 0.09, gain: 0.11, rev: 0.6 }),
    )
    bell(out, t + 0.36, 1567.98, 0.8, 0.09)
  },
  event(out, t) {
    // Gongo.
    ;[1, 1.19, 1.71, 2.13, 2.74, 3.46].forEach((ratio, i) =>
      tone(out, t, {
        f: 98 * ratio,
        attack: 0.01 + i * 0.03,
        dur: 2.2 - i * 0.22,
        gain: 0.34 / (1 + i * 0.45),
        vibrato: [3 + i, ratio * 0.8],
        rev: 0.5,
      }),
    )
    noise(out, t, { type: 'bandpass', f: 1400, f2: 500, q: 0.8, attack: 0.02, dur: 1.2, gain: 0.25, rev: 0.6 })
    thud(out, t, 0.6, 110)
  },
  tick(out, t) {
    noise(out, t, { type: 'bandpass', f: 4200, q: 8, dur: 0.02, gain: 0.7, attack: 0.001 })
    tone(out, t, { type: 'square', f: 1760, dur: 0.04, gain: 0.09, attack: 0.001 })
  },
  victory(out, t) {
    const notes = [
      [0, 523.25, 0.16],
      [0.18, 523.25, 0.12],
      [0.32, 523.25, 0.12],
      [0.46, 659.25, 0.4],
      [0.9, 587.33, 0.16],
      [1.08, 659.25, 0.16],
      [1.26, 783.99, 0.24],
    ]
    for (const [at, f, dur] of notes) {
      brass(out, t + at, f, dur, 0.14)
      snare(out, t + at, 0.22)
    }
    for (const f of [523.25, 659.25, 783.99, 1046.5]) brass(out, t + 1.55, f, 1.45, 0.075)
    for (let at = 1.2; at < 1.55; at += 0.05) snare(out, t + at, 0.1 + (at - 1.2) * 0.5)
    timpani(out, t + 1.55, 0.6, 130)
    noise(out, t + 1.55, { type: 'highpass', f: 4500, dur: 1.4, gain: 0.25, rev: 0.4 })
  },
  defeat(out, t) {
    ;[
      [0, 293.66, 0.4],
      [0.45, 277.18, 0.4],
      [0.9, 220, 1.1],
    ].forEach(([at, f, dur]) => {
      brass(out, t + at, f, dur, 0.12)
      brass(out, t + at, f / 2, dur, 0.1)
      timpani(out, t + at, 0.4, 65)
    })
  },
  eliminated(out, t) {
    // Rufar, golpe e queda grave.
    for (let at = 0; at < 0.5; at += 0.04) snare(out, t + at, 0.08 + at * 0.35)
    boom(out, t + 0.52, 1.2)
    tone(out, t + 0.52, { type: 'sawtooth', f: 220, f2: 49, hold: 0.3, dur: 1.1, gain: 0.25, lp: 900, rev: 0.5 })
    metal(out, t + 0.55, 147, 1.0, 0.1)
  },
}

export const SOUNDS = Object.freeze(Object.keys(recipes))

// Sons curtos e filtrados saem baixos demais sem este reforço.
const BOOST = { click: 3, tick: 4, place_i: 2.6, place_t: 1.8, place_g: 1.7 }

function play(name, delay, volume) {
  const out = output()
  const t = ctx.currentTime + 0.01 + delay
  // Evita empilhar o mesmo som no mesmo instante (várias chamadas num só quadro).
  if (Math.abs(t - (lastPlayed.get(name) ?? -1)) < 0.025) return
  lastPlayed.set(name, t)
  const gain = ctx.createGain()
  gain.gain.value = volume * (BOOST[name] ?? 1)
  gain.connect(out)
  // As receitas mandam a reverberação direto para `verb`, então ela acompanha o volume.
  const room = verb
  if (volume < 1) {
    const send = ctx.createGain()
    send.gain.value = volume
    send.connect(room)
    verb = send
  }
  try {
    recipes[name](gain, t)
  } finally {
    verb = room
  }
}

export function sfx(name, opts) {
  try {
    if (!Object.hasOwn(recipes, name) || isMuted() || !context()) return
    const delay = Math.max(0, Number(opts?.delay) || 0)
    const volume = clamp(Number(opts?.volume ?? 1) || 0, 0, 1) * volumes.effects
    if (!volume) return
    if (ctx.state === 'running') return play(name, delay, volume)
    // Contexto suspenso: só toca se liberar logo, para não despejar sons atrasados depois.
    const asked = Date.now()
    ctx
      .resume()
      ?.then(() => {
        if (Date.now() - asked < 400 && !isMuted()) play(name, delay, volume)
      })
      .catch(() => {})
  } catch {}
}

// Ambiência: caixa e bumbo de marcha bem baixos, 92 bpm, compassos de 8 colcheias.
const STEP = 60 / 92 / 2
let nextStep = 0
let step = 0

function schedule() {
  try {
    if (ctx.state !== 'running' || isMuted()) return
    if (nextStep < ctx.currentTime) nextStep = ctx.currentTime + 0.05
    // Folga de 1,2 s porque abas em segundo plano limitam o setInterval a 1 Hz.
    for (; nextStep < ctx.currentTime + 1.2; nextStep += STEP, step = (step + 1) % 32) {
      const beat = step % 8
      const at = nextStep
      if (beat === 0 || beat === 4) tone(musicBus, at, { f: 78, f2: 45, dur: 0.22, gain: beat ? 0.55 : 0.8 })
      if ([0, 2, 3, 4, 6].includes(beat)) snare(musicBus, at, beat % 4 ? 0.22 : 0.34)
      // Rufo curto no fim de cada quarto compasso.
      if (step >= 28) snare(musicBus, at + STEP / 2, 0.14 + (step - 28) * 0.05)
    }
  } catch {}
}

function startLoop() {
  if (musicTimer || !context()) return
  musicBus = ctx.createGain()
  musicBus.gain.setValueAtTime(0, ctx.currentTime)
  musicBus.gain.linearRampToValueAtTime(DRUMS * volumes.drums, ctx.currentTime + 1.5)
  musicBus.connect(output())
  nextStep = 0
  step = 0
  musicTimer = setInterval(schedule, 200)
  schedule()
}

function stopLoop() {
  if (!musicTimer) return
  clearInterval(musicTimer)
  musicTimer = undefined
  const old = musicBus
  const now = ctx.currentTime
  old.gain.cancelScheduledValues(now)
  old.gain.setValueAtTime(old.gain.value, now)
  old.gain.linearRampToValueAtTime(0, now + 0.25)
  setTimeout(() => old.disconnect(), 350)
}

export function music(on) {
  wantMusic = !!on
  try {
    if (wantMusic && !isMuted()) {
      startLoop()
      if (ctx && ctx.state !== 'running') ctx.resume()?.catch(() => {})
    } else stopLoop()
  } catch {}
}
