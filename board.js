/* War Season · tabuleiro 3D. Peças modeladas no código, sem imagens. Usa THREE r158 (assets/three). */
(function () {
const T = THREE, V = (x, y, z) => new T.Vector3(x, y, z), PI = Math.PI
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const rnd = (a, b) => a + Math.random() * (b - a)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const mixc = (a, b, k) => '#' + new T.Color(a).lerp(new T.Color(b), k).getHexString()
const ease = { io: t => t < .5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2, out: t => 1 - (1 - t) ** 3, in: t => t * t, lin: t => t,
  bounce: t => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + .75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + .9375; return n * (t -= 2.625 / d) * t + .984375 },
  back: t => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2 }

/* ---------- geometria ---------- */
function merge(list) {
  const P = [], N = []
  for (let g of list) { if (g.index) g = g.toNonIndexed(); P.push(g.attributes.position.array); N.push(g.attributes.normal.array) }
  const join = a => { const o = new Float32Array(a.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length } return o }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(join(P), 3)); g.setAttribute('normal', new T.BufferAttribute(join(N), 3)); return g
}
const at = (g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s) => { const m = new T.Matrix4().compose(V(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), Array.isArray(s) ? V(...s) : V(s || 1, s || 1, s || 1)); g = g.clone(); g.applyMatrix4(m); return g }
function limb(a, b, r, r2) {
  const A = V(...a), B = V(...b), d = B.clone().sub(A), l = d.length()
  const g = r2 === undefined ? new T.CapsuleGeometry(r, l, 5, 12) : new T.CylinderGeometry(r2, r, l, 14)
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())); const m = A.add(B).multiplyScalar(.5); g.translate(m.x, m.y, m.z); return g
}
function rbox(w, h, d, r = .05) {
  const s = 4, g = new T.BoxGeometry(w, h, d, s, s, s), p = g.attributes.position, n = g.attributes.normal, v = V(), c = V()
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i)
    // aproxima os vértices das quinas para o arredondamento ficar só na borda
    const q = (x, L) => { const H = L / 2, k = Math.round((x / L + .5) * s); return [-H, -H + r * .6, 0, H - r * .6, H][k] }
    v.set(q(v.x, w), q(v.y, h), q(v.z, d)); c.set(clamp(v.x, -w / 2 + r, w / 2 - r), clamp(v.y, -h / 2 + r, h / 2 - r), clamp(v.z, -d / 2 + r, d / 2 - r))
    const o = v.clone().sub(c); if (o.lengthSq() > 1e-9) o.normalize(); p.setXYZ(i, c.x + o.x * r, c.y + o.y * r, c.z + o.z * r); n.setXYZ(i, o.x, o.y, o.z) }
  return g
}
const cyl = (r, h, s = 20, r2 = r) => new T.CylinderGeometry(r, r2, h, s)
const ball = (r, a = 18, b = 14) => new T.SphereGeometry(r, a, b)
function prism(pts, depth, bevel = .05) { const s = new T.Shape(pts.map(p => new T.Vector2(...p))); const g = new T.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 10 }); g.translate(0, 0, -depth / 2); return g }

/* ---------- materiais ---------- */
const mats = new Map()
function plastic(color) { if (!mats.has(color)) mats.set(color, new T.MeshPhysicalMaterial({ color, roughness: .42, clearcoat: .55, clearcoatRoughness: .28, envMapIntensity: .75 })); return mats.get(color) }
const flat = (color, o = {}) => new T.MeshStandardMaterial({ color, roughness: .92, envMapIntensity: .35, ...o })
const mesh = (g, m, cast = true) => { const o = new T.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; return o }

/* ---------- miniaturas pintadas ---------- */
let grad, toonM, inkM
function toon() { if (toonM) return toonM; grad = new T.DataTexture(new Uint8Array([120, 120, 120, 255, 200, 200, 200, 255, 255, 255, 255, 255]), 3, 1); grad.minFilter = grad.magFilter = T.NearestFilter; grad.needsUpdate = true; return toonM = new T.MeshToonMaterial({ vertexColors: true, gradientMap: grad }) }
function ink() { if (inkM) return inkM; inkM = new T.MeshBasicMaterial({ color: '#17120d', side: T.BackSide }); inkM.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position + normalize(normal) * .024;') }; return inkM }
const paint = (hex, ...gs) => { const g = merge(gs), c = new T.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new T.BufferAttribute(a, 3)); return g }
const join = list => { const g = merge(list), a = new Float32Array(g.attributes.position.count * 3); let i = 0; for (const x of list) { const c = (x.index ? x.toNonIndexed() : x).attributes.color.array; a.set(c, i); i += c.length } g.setAttribute('color', new T.BufferAttribute(a, 3)); return g }

function soldierParts(color, run) {
  const coat = color, pants = mixc(color, '#15110c', .42), hat = mixc(color, '#15110c', .18), skin = '#f2b98a', leather = '#5a3418', dark = '#231a12', wood = '#8b5328', steel = '#59626b', bag = '#a58a52', gold = '#ffd35a', white = '#fff8ea'
  const out = [], add = (hex, ...g) => out.push(paint(hex, ...g))
  // pernas: curtas e grossas, botas grandes
  const legs = run ? [[[0, .72, .15], [.27, .48, .17], [.36, .17, .17]], [[0, .72, -.15], [-.19, .45, -.17], [-.47, .27, -.17]]] : [[[0, .72, .15], [.13, .44, .18], [.19, .17, .19]], [[0, .72, -.15], [-.11, .44, -.18], [-.17, .17, -.19]]]
  for (const [h, k, a] of legs) { add(pants, limb(h, k, .135), limb(k, a, .12)); add(leather, at(rbox(.36, .19, .23, .09), a[0] + .06, a[1] - .03, a[2]), at(cyl(.135, .12, 16), a[0], a[1] + .06, a[2])); add(dark, at(rbox(.38, .055, .245, .025), a[0] + .065, a[1] - .125, a[2])) }
  // tronco
  add(coat, at(rbox(.42, .56, .56, .19), 0, .99, 0), at(cyl(.29, .14, 22, .32), 0, .76, 0, 0, 0, 0, [.82, 1, 1.02]))
  add(leather, at(cyl(.3, .085, 22), 0, .82, 0, 0, 0, 0, [.82, 1, 1.04]), limb([.2, 1.24, .19], [.24, .86, .1], .028), limb([.2, 1.24, -.19], [.24, .86, -.1], .028))
  add(gold, at(rbox(.05, .09, .13, .02), .255, .82, 0), at(ball(.028), .225, 1.1, 0), at(ball(.028), .225, .98, 0))
  add(bag, at(rbox(.25, .42, .46, .1), -.3, 1.03, 0), limb([-.33, 1.29, -.2], [-.33, 1.29, .2], .085))
  add(leather, at(rbox(.03, .06, .4, .012), -.43, 1.08, 0))
  // cabeça grande, com rosto
  add(skin, at(ball(.3, 28, 22), .02, 1.54, 0), at(ball(.065), .315, 1.49, 0), at(ball(.07), 0, 1.5, .29), at(ball(.07), 0, 1.5, -.29))
  for (const z of [.115, -.115]) { add(white, at(ball(.062), .275, 1.555, z, 0, 0, 0, [.6, 1.15, 1])); add(dark, at(ball(.036), .312, 1.55, z * .96, 0, 0, 0, [.6, 1.2, 1]), limb([.29, 1.65, z * .55], [.275, 1.64, z * 1.45], .018)) }
  add('#c4604a', limb([.29, 1.4, .055], [.29, 1.4, -.055], .014))
  add(white, at(new T.TorusGeometry(.19, .055, 10, 26), .02, 1.28, 0, PI / 2, 0, 0))
  // capacete
  add(hat, at(new T.SphereGeometry(.355, 30, 16, 0, PI * 2, 0, PI * .5), -.01, 1.67, 0, 0, 0, .1, [1.04, .9, 1]), at(cyl(.405, .055, 34, .43), -.01, 1.665, 0, 0, 0, .1, [1.05, 1, 1]))
  add(gold, at(cyl(.075, .025, 5), .33, 1.8, 0, 0, 0, -PI / 2 + .45))
  // braços e fuzil
  const gun = (x, y, z, r) => { const T0 = g => at(g, x, y, z, 0, 0, r); add(wood, T0(at(rbox(.34, .15, .085, .035), -.24, -.05, 0, 0, 0, .16)), T0(at(rbox(.62, .1, .09, .035), .22, 0, 0))); add(steel, T0(limb([.5, .03, 0], [.92, .03, 0], .033, .033)), T0(at(rbox(.24, .13, .095, .025), .05, .01, 0)), T0(at(rbox(.04, .08, .03, .01), .86, .08, 0))) }
  const arm = (s, e, h) => { add(coat, limb(s, e, .1), limb(e, h, .088)); add(white, at(cyl(.096, .06, 14), h[0] - (h[0] - e[0]) * .16, h[1] - (h[1] - e[1]) * .16, h[2] - (h[2] - e[2]) * .16, 0, 0, PI / 2)); add(skin, at(ball(.092, 14, 12), ...h)) }
  if (run) { gun(.36, .98, .18, .22); arm([0, 1.18, .31], [-.12, .95, .42], [.18, .92, .24]); arm([.02, 1.18, -.31], [.3, .98, -.26], [.58, 1.04, .12]) }
  else { gun(.42, 1.19, .2, .04); arm([0, 1.18, .31], [.08, .93, .41], [.34, 1.11, .24]); arm([.02, 1.18, -.31], [.36, .97, -.2], [.68, 1.15, .18]) }
  return out
}
const SC = new Map()
function soldierGeo(color, run) { const key = color + !!run; if (!SC.has(key)) SC.set(key, join([paint(mixc(color, '#15110c', .5), at(cyl(.52, .1, 36, .57), 0, .05, 0)), ...soldierParts(color, run).map(g => at(g, 0, .06, 0))])); return SC.get(key) }
/* ---------- tanque ---------- */
let TG
function trackPath(u) { // contorno da esteira, u em 0..1
  const P = trackPath.p || (trackPath.p = new T.CatmullRomCurve3([[-1.45, .62], [-1.62, .42], [-1.38, .12], [-1, .055], [0, .05], [1, .055], [1.38, .14], [1.68, .46], [1.48, .68], [1, .72], [0, .7], [-1, .7]].map(p => V(p[0], p[1], 0)), true, 'catmullrom', .5)); return P.getPointAt(((u % 1) + 1) % 1) }
const TC = new Map()
function tankGeo(color) {
  if (TC.has(color)) return TC.get(color)
  const track = prism(Array.from({ length: 48 }, (_, i) => { const p = trackPath(i / 48); return [p.x, p.y] }), .3, .02), wheels = [], hubs = []
  for (const z of [-.99, .99]) for (let i = 0; i < 5; i++) { wheels.push(at(cyl(.225, .14, 22), -1 + i * .5, .33, z, PI / 2)); hubs.push(at(cyl(.09, .2, 14), -1 + i * .5, .33, z, PI / 2)) }
  for (const z of [-.99, .99]) for (const x of [-1.36, 1.42]) wheels.push(at(cyl(.16, .07, 18), x, .44, z, PI / 2))
  const hull = merge([prism([[-1.5, .5], [-1.52, .95], [-1.2, 1.08], [.72, 1.1], [1.62, .76], [1.42, .42], [-1.3, .4]], 1.2, .05), at(rbox(3.05, .09, .48, .04), -.02, .83, .82), at(rbox(3.05, .09, .48, .04), -.02, .83, -.82)])
  const dk = mixc(color, '#15110c', .35), tracks = paint('#2b2620', at(track, 0, 0, .8), at(track, 0, 0, -.8)), wh = paint('#8b857a', ...wheels), hb = paint(color, ...hubs)
  const extra = paint('#a58a52', at(rbox(.5, .24, .32, .06), -1.1, 1.0, .78), at(rbox(.42, .22, .3, .06), -1.15, .99, -.78), at(rbox(.6, .15, .3, .05), .15, .93, .82))
  const lamps = paint('#ffd35a', at(cyl(.1, .08, 16), 1.52, .8, .62, 0, 0, PI / 2), at(cyl(.1, .08, 16), 1.52, .8, -.62, 0, 0, PI / 2))
  const turret = merge([at(cyl(.62, .14, 30, .7), 0, .06, 0), at(ball(.7, 26, 16), -.04, .24, 0, 0, 0, 0, [1.05, .5, .92]), at(rbox(.55, .32, .85, .1), -.55, .3, 0), at(cyl(.24, .16, 22, .27), -.12, .62, .2), at(cyl(.2, .05, 20), -.12, .72, .2), at(rbox(.26, .38, .56, .1), .62, .26, 0), limb([-.5, .4, -.3], [-.62, 1.35, -.34], .014, .01), at(rbox(.18, .1, .12, .03), -.12, .78, .2)])
  const barrel = merge([limb([0, 0, 0], [.35, 0, 0], .12, .11), limb([.3, 0, 0], [1.5, 0, 0], .082, .07), limb([1.46, 0, 0], [1.72, 0, 0], .112, .112), at(new T.TorusGeometry(.085, .018, 8, 18), .82, 0, 0, 0, PI / 2)])
  const token = join([paint(color, hull), tracks, wh, hb, extra, lamps, paint(mixc(color, '#ffffff', .12), at(turret, -.1, 1.06, 0)), paint(dk, at(barrel, .58, 1.33, 0, 0, 0, .05)), paint('#fff8ea', at(cyl(.2, .02, 5), -.28, 1.33, .665, PI / 2), at(cyl(.2, .02, 5), -.28, 1.33, -.665, PI / 2))])
  TC.set(color, { token }); return TC.get(color)
}
const GC = new Map()
function gunGeo(color) {
  if (GC.has(color)) return GC.get(color)
  const wheel = merge([new T.TorusGeometry(.47, .065, 10, 30), at(cyl(.12, .16, 16), 0, 0, 0, PI / 2), ...Array.from({ length: 10 }, (_, i) => limb([Math.cos(i * PI / 5) * .1, Math.sin(i * PI / 5) * .1, 0], [Math.cos(i * PI / 5) * .45, Math.sin(i * PI / 5) * .45, 0], .028, .024))])
  const shield = prism([[-.62, -.36], [-.62, .3], [-.42, .52], [-.13, .52], [-.13, .1], [.13, .1], [.13, .52], [.42, .52], [.62, .3], [.62, -.36]], .05, .015)
  const car = merge([limb([0, .5, -.62], [0, .5, .62], .06, .06), limb([.05, .52, .14], [-1.75, .1, .5], .085, .06), limb([.05, .52, -.14], [-1.75, .1, -.5], .085, .06), at(rbox(.2, .26, .1, .03), -1.8, .12, .5, 0, 0, .5), at(rbox(.2, .26, .1, .03), -1.8, .12, -.5, 0, 0, .5), at(rbox(.42, .3, .4, .06), 0, .66, 0), at(new T.TorusGeometry(.13, .022, 8, 18), -.05, .78, .3)])
  const barrel = merge([limb([-.55, 0, 0], [.35, 0, 0], .13, .12), limb([.3, 0, 0], [1.55, 0, 0], .09, .072), limb([1.5, 0, 0], [1.68, 0, 0], .1, .1), limb([-.3, -.15, 0], [.85, -.13, 0], .06, .05), limb([-.3, .16, 0], [.6, .15, 0], .05, .045), at(rbox(.24, .32, .3, .05), -.55, 0, 0)])
  const token = join([paint(color, at(shield, .24, .98, 0, 0, PI / 2, -.13)), paint('#8b5328', car), paint('#3a2a1c', at(wheel, 0, .52, .56), at(wheel, 0, .52, -.56)), paint(mixc(color, '#15110c', .25), at(barrel, .02, .92, 0, 0, 0, .38)), paint('#ffd35a', at(cyl(.09, .06, 14), 0, .52, .66, PI / 2), at(cyl(.09, .06, 14), 0, .52, -.66, PI / 2))])
  GC.set(color, { token }); return GC.get(color)
}
const tokenGeo = (k, color, run) => k === 't' ? tankGeo(color).token : k === 'g' ? gunGeo(color).token : soldierGeo(color, run)
function piece(k, color, run) { const g = tokenGeo(k, color, run), m = mesh(g, toon()), o = new T.Mesh(g, ink()); o.raycast = () => {}; m.receiveShadow = false; m.add(o); return m }

/* ---------- palco ---------- */
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t }
function burst(a, b, cx = .5, cy = .62) { return canvasTex(1440, 900, (c, w, h) => { c.fillStyle = a; c.fillRect(0, 0, w, h); c.fillStyle = b; const n = 22, x = w * cx, y = h * cy; for (let i = 0; i < n; i++) { const p = (i + .25) / n * 2 * PI, q = p + PI / n; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(p) * 2000, y + Math.sin(p) * 2000); c.lineTo(x + Math.cos(q) * 2000, y + Math.sin(q) * 2000); c.fill() } }) }
function env(r) { const s = new T.Scene(); s.background = new T.Color('#9a9a96'); const add = (x, y, z, w, h, i) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(i, i, i * .96), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m) }; add(-4, 6, 4, 5, 4, 5); add(6, 4, 2, 2, 6, 2.6); add(0, 7, -5, 9, 2, 2.4); add(0, -6, 0, 14, 14, .35); const p = new T.PMREMGenerator(r), t = p.fromScene(s, .03).texture; p.dispose(); return t }
function stage(el, { fov = 30, sun = [-7, 13, 9], box = 14, light = 1 } = {}) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5))
  Object.assign(renderer.domElement.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block' }); renderer.domElement.setAttribute('aria-hidden', 'true'); el.appendChild(renderer.domElement)
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(fov, 1, .1, 400); scene.add(camera); scene.environment = env(renderer)
  scene.add(new T.HemisphereLight('#fff6e0', '#7a6a58', 1.05 * light)); const key = new T.DirectionalLight('#fff1d6', 2.5 * light); key.position.set(...sun); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -box, right: box, top: box, bottom: -box, near: .5, far: 90 }); key.shadow.bias = -.0006; key.shadow.normalBias = .03; key.shadow.radius = 4; scene.add(key, key.target)
  const S = { el, scene, camera, renderer, key, speed: 1, t: 0, tws: new Set(), ticks: new Set(), dead: false, shake: 0, look: V(0, 1, 0), pos: V(0, 4, 17), par: { x: 0, y: 0 }, fit: null }
  S.tween = (d, fn, e = 'io') => new Promise(ok => { if (calm.matches) { fn(1); return ok() } S.tws.add({ t: 0, d, fn, e: ease[e], ok }) })
  S.wait = d => S.tween(d, () => { }, 'lin')
  let W = 0, H = 0, px = 0, py = 0
  const size = () => { W = el.clientWidth; H = el.clientHeight; if (!W || !H) return; renderer.setSize(W, H, false); camera.aspect = W / H; if (S.fit) S.fit(W / H); camera.updateProjectionMatrix() }
  const ro = new ResizeObserver(() => { size(); draw(0) }); ro.observe(el)
  const move = e => { const r = el.getBoundingClientRect(); px = (e.clientX - r.left) / r.width - .5; py = (e.clientY - r.top) / r.height - .5 }; el.addEventListener('pointermove', move)
  let vis = true; const io = new IntersectionObserver(e => { vis = e.at(-1).isIntersecting }); io.observe(el)
  function draw(dt) { if (!W) return; const d = dt * S.speed; S.t += d
    for (const w of [...S.tws]) { w.t += d; const k = Math.min(1, w.t / w.d); w.fn(w.e(k), k); if (k >= 1) { S.tws.delete(w); w.ok() } }
    for (const f of [...S.ticks]) f(calm.matches ? 0 : d, calm.matches ? 0 : S.t)
    S.par.x += (px - S.par.x) * .06; S.par.y += (py - S.par.y) * .06; S.shake *= .9
    const a = S.parallax ?? 1; camera.position.set(S.pos.x + S.par.x * a + rnd(-1, 1) * S.shake, S.pos.y - S.par.y * a * .6 + rnd(-1, 1) * S.shake, S.pos.z); camera.lookAt(S.look); renderer.render(scene, camera) }
  let last = 0, raf; const loop = n => { raf = requestAnimationFrame(loop); if (!vis || document.hidden) { last = n; return } const dt = (n - last) / 1000; if (dt < 1 / 50) return; last = n; draw(Math.min(dt, .05)) }
  size(); S.start = () => { size(); draw(0); raf = requestAnimationFrame(loop) }; S.draw = draw
  S.dispose = () => { S.dead = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); el.removeEventListener('pointermove', move); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove() }
  return S
}

/* ---------- efeitos ---------- */
const cotton = () => flat('#fffdf6', { transparent: true, roughness: 1 })
function puff(S, p, n = 7, r = .5, up = 1.1, color) { for (let i = 0; i < n; i++) { const m = mesh(ball(1, 10, 8), cotton(), false); m.receiveShadow = false; if (color) m.material.color.set(color); const o = V(rnd(-r, r), rnd(-.1, r * .7), rnd(-r, r)), z = rnd(.16, .34) * r * 2; m.position.copy(p).add(o); S.scene.add(m); S.tween(rnd(.7, 1.5), (k) => { m.scale.setScalar(.01 + z * Math.sin(Math.min(1, k * 1.5) * PI / 2)); m.position.set(p.x + o.x * (1 + k), p.y + o.y + k * up, p.z + o.z * (1 + k)); m.material.opacity = 1 - k ** 3 }, 'out').then(() => { S.scene.remove(m); m.geometry.dispose(); m.material.dispose() }) } }
let starG; function flash(S, p, z = .5) { if (!starG) { const s = new T.Shape(); for (let i = 0; i < 16; i++) { const a = i / 16 * 2 * PI, r = i % 2 ? .42 : 1; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r) } starG = new T.ShapeGeometry(s) }
  for (const [c, k, d] of [['#e8391d', 1, 0], ['#ffd22e', .68, .02], ['#fffbe8', .36, .04]]) { const m = new T.Mesh(starG, new T.MeshBasicMaterial({ color: c, transparent: true, side: T.DoubleSide })); m.position.copy(p); m.quaternion.copy(S.camera.quaternion); m.translateZ(d + .05); m.rotateZ(rnd(0, 6)); S.scene.add(m); S.tween(.26, q => { m.scale.setScalar(z * k * (.3 + q)); m.material.opacity = 1 - q ** 4 }, 'out').then(() => S.scene.remove(m)) } }
function chips(S, p, color, n = 12) { const g = rbox(.13, .13, .13, .03), m = plastic(color); for (let i = 0; i < n; i++) { const o = mesh(g, m), v = V(rnd(-2.6, 2.6), rnd(3, 6), rnd(-2, 2)), w = V(rnd(-9, 9), rnd(-9, 9), 0), y0 = p.y; S.scene.add(o); S.tween(1.1, (_, k) => { const t = k * 1.1; o.position.set(p.x + v.x * t, Math.max(.07, y0 + v.y * t - 7.5 * t * t), p.z + v.z * t); o.rotation.set(w.x * t, w.y * t, 0); o.scale.setScalar(k > .8 ? (1 - k) * 5 : 1) }, 'lin').then(() => S.scene.remove(o)) } }
async function shot(S, a, b, big) { const m = new T.Mesh(big ? ball(.11, 10, 8) : new T.CapsuleGeometry(.03, .5, 3, 6), new T.MeshBasicMaterial({ color: big ? '#1d1b16' : '#fff3b0' })); m.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()); S.scene.add(m); const h = big === 'arc' ? 5 : 0; await S.tween(big === 'arc' ? .75 : .16, k => { m.position.lerpVectors(a, b, k); m.position.y += Math.sin(k * PI) * h }, 'lin'); S.scene.remove(m) }

/* ---------- regras (as do plano) ---------- */
const d6 = () => 1 + Math.floor(Math.random() * 6)
const army = o => [...Array(o.t || 0).fill('t'), ...Array(o.i || 0).fill('i'), ...Array(o.g || 0).fill('g')]
const victim = l => { for (const k of ['i', 'g', 't']) for (let j = l.length - 1; j >= 0; j--) if (l[j].k === k) return j; return -1 }
const rolls = (l, att) => l.slice(0, 3).map(u => { const d = d6(), b = att && u.k === 't' ? 1 : 0; return { d, b, v: d + b, k: u.k } }).sort((a, b) => b.v - a.v)
function odds(A, D, n = 3000) { let w = 0; for (let q = 0; q < n; q++) { const mk = o => army(o).map(k => ({ k, h: k === 't' ? 2 : 1 })), a = mk(A), d = mk(D), hit = l => { const j = victim(l); if (j >= 0 && --l[j].h <= 0) l.splice(j, 1) }; for (let s = 0; s < Math.min(3, A.g || 0) * 3; s++) if (d.length && d6() >= 5) hit(d); while (a.length && d.length) { const x = rolls(a, 1), y = rolls(d); for (let i = 0; i < Math.min(x.length, y.length); i++) x[i].v > y[i].v ? hit(d) : hit(a) } if (!d.length) w++ } return Math.round(100 * w / n) }

/* ---------- dados ---------- */
const PIP = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, 1], [-1, 1], [1, -1]], 5: [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]], 6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]] }
const FACE = { 1: [0, 0, 0], 6: [0, PI, 0], 2: [0, PI / 2, 0], 5: [0, -PI / 2, 0], 3: [-PI / 2, 0, 0], 4: [PI / 2, 0, 0] }; let DG, PG
function die(color) { DG ||= rbox(1, 1, 1, .17); PG ||= merge(Object.entries(FACE).flatMap(([n, r]) => PIP[n].map(([x, y]) => at(at(cyl(.095, .03, 16), x * .26, y * .26, .497, PI / 2), 0, 0, 0, ...r)))); const g = new T.Group(); g.add(mesh(DG, plastic(color)), mesh(PG, new T.MeshStandardMaterial({ color: '#fffdf4', roughness: .5 }), false)); return g }
const faceQ = n => new T.Quaternion().setFromEuler(new T.Euler(...FACE[n])).invert()

/* ---------- tabuleiro ---------- */
const MX = x => (x - 330) * .1, MZ = y => (y - 172) * .1
const near = (A, B) => { let b = [1e9]; for (const p of A.p.flat()) for (const q of B.p.flat()) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < b[0]) b = [d, p, q] } return b }
const SEA = new Map(); function sea(key, MAP) { return SEA.get(key) || SEA.set(key, canvasTex(2048, 1152, (c, w, h) => { c.fillStyle = '#23798a'; c.fillRect(0, 0, w, h); const k = w / 68, X = x => (MX(x) + 34) * k, Y = y => (MZ(y) + 19.1) * k; c.strokeStyle = '#ffffff1c'; c.lineWidth = 2; for (let i = 1; i < 14; i++) { c.beginPath(); c.moveTo(i * w / 14, 0); c.lineTo(i * w / 14, h); c.stroke() } for (let i = 1; i < 8; i++) { c.beginPath(); c.moveTo(0, i * h / 8); c.lineTo(w, i * h / 8); c.stroke() }
  c.lineJoin = 'round'; for (const [lw, cl] of [[46, '#2c8898'], [22, '#3a9aa8']]) { c.strokeStyle = cl; c.lineWidth = lw; for (const t of Object.values(MAP)) for (const p of t.p) { c.beginPath(); p.forEach((q, i) => c[i ? 'lineTo' : 'moveTo'](X(q[0]), Y(q[1]))); c.closePath(); c.stroke() } }
  c.strokeStyle = '#fff6da'; c.lineWidth = 5; c.setLineDash([4, 13]); c.lineCap = 'round'; for (const [a, t] of Object.entries(MAP)) for (const b of t.b) if (a < b) { const [d, p, q] = near(t, MAP[b]); if (d < 2.6) continue; if (d > 300) { for (const [r, s] of [[p, p[0] < 330 ? 0 : w], [q, q[0] < 330 ? 0 : w]]) { c.beginPath(); c.moveTo(X(r[0]), Y(r[1])); c.lineTo(s, Y(r[1]) - 14); c.stroke() } continue } c.beginPath(); c.moveTo(X(p[0]), Y(p[1])); c.quadraticCurveTo((X(p[0]) + X(q[0])) / 2, (Y(p[1]) + Y(q[1])) / 2 - d * .5, X(q[0]), Y(q[1])); c.stroke() }
  c.setLineDash([]); c.strokeStyle = '#fff6da'; c.lineWidth = 10; c.strokeRect(20, 20, w - 40, h - 40); c.lineWidth = 3; c.strokeRect(36, 36, w - 72, h - 72)
  c.translate(300, 900); c.lineWidth = 4; c.beginPath(); c.arc(0, 0, 74, 0, 7); c.stroke(); for (let i = 0; i < 8; i++) { const r = i % 2 ? 52 : 104; c.fillStyle = i % 2 ? '#ffc629' : '#fff6da'; c.beginPath(); c.moveTo(0, -r); c.lineTo(13, -14); c.lineTo(0, 0); c.lineTo(-13, -14); c.fill(); c.rotate(PI / 4) } })).get(key) }
let woodT; function wood() { if (woodT) return woodT; woodT = canvasTex(1024, 1024, (c, w, h) => { for (let r = 0; r < 4; r++) { const y = r * h / 4; c.fillStyle = ['#a9652f', '#b36f37', '#a35f2b', '#ae6a33'][r]; c.fillRect(0, y, w, h / 4); for (let i = 0; i < 60; i++) { c.strokeStyle = i % 3 ? '#7d431b2e' : '#e0a0602b'; c.lineWidth = rnd(1, 4); const q = y + rnd(4, h / 4 - 4); c.beginPath(); c.moveTo(0, q); c.bezierCurveTo(w * .3, q + rnd(-9, 9), w * .7, q + rnd(-9, 9), w, q); c.stroke() } c.fillStyle = '#5c2f1299'; c.fillRect(0, y, w, 4) } }); woodT.wrapS = woodT.wrapT = T.RepeatWrapping; woodT.repeat.set(3, 3); return woodT }
function badge(n, color) { const t = canvasTex(128, 128, c => { c.beginPath(); c.arc(64, 64, 56, 0, 7); c.fillStyle = '#1d1b16'; c.fill(); c.beginPath(); c.arc(64, 64, 49, 0, 7); c.fillStyle = '#fffdf4'; c.fill(); c.fillStyle = '#1d1b16'; c.font = '800 ' + (n > 9 ? 62 : 74) + 'px Oswald, "Arial Narrow", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(n, 64, 69) }); const s = new T.Sprite(new T.SpriteMaterial({ map: t, depthTest: false, transparent: true })); s.renderOrder = 20; return s }
function board(el, o) {
  const S = stage(el, { fov: 28, sun: [-16, 34, 14], box: 40, light: .95 }), T3 = {}, MAP = o.shapes, G = structuredClone(o.state), picks = []; S.parallax = .7
  const table = mesh(new T.PlaneGeometry(260, 260), new T.MeshStandardMaterial({ map: wood(), roughness: .62, envMapIntensity: .4 }), false); table.rotation.x = -PI / 2; table.position.y = -1.3; S.scene.add(table)
  const bd = mesh(rbox(68.6, .9, 38.9, .12), flat('#efe0bd')); bd.position.y = -.5; S.scene.add(bd); const oc = mesh(new T.PlaneGeometry(68, 38.25), new T.MeshStandardMaterial({ map: sea(o.key, MAP), roughness: .55, envMapIntensity: .5 }), false); oc.rotation.x = -PI / 2; oc.position.y = -.04; S.scene.add(oc)
  const view = { x: 0, z: .5, k: 1.04 }
  const aim = (w, a) => { const d = w / 2 / Math.tan(14 * PI / 180) / a, z = view.z + 1.2; S.look.set(view.x, 0, z); S.pos.set(view.x, d * .84, z + d * .545) }
  S.fit = a => { const tall = a < 1, w = Math.max((tall ? 30 : 68) / view.k, tall ? 0 : 40 / view.k * a * .92); aim(w, a) }
  const refit = () => { view.k = clamp(view.k, 1, 3.2); view.x = clamp(view.x, -30, 30); view.z = clamp(view.z, -15, 17); S.fit(S.camera.aspect) }
  for (const [code, t] of Object.entries(MAP)) { const g = new T.Group(), col = o.players[G[code].o].color, gs = t.p.map(p => { const s = new T.Shape(p.map(q => new T.Vector2(MX(q[0]), -MZ(q[1])))); const e = new T.ExtrudeGeometry(s, { depth: .42, bevelEnabled: true, bevelSize: .09, bevelOffset: -.12, bevelThickness: .09, bevelSegments: 2 }); e.rotateX(-PI / 2); return e }), top = flat(mixc(col, '#fff3d0', .22), { roughness: .8 }), side = flat(mixc(col, '#1d1b16', .3)); const ms = gs.map(e => { const m = mesh(e, [top, side]); m.userData.code = code; picks.push(m); g.add(m); return m }); S.scene.add(g); T3[code] = { g, top, side, ms, up: 0, want: 0, glow: 0, pieces: [], x: MX(t.c[0]), z: MZ(t.c[1]), r: t.c[2] * .1 }; fill(code) }
  function fill(code) { const q = T3[code], st = G[code], c = o.players[st.o].color; q.pieces.forEach(p => q.g.remove(p)); q.pieces = []; if (q.b) q.g.remove(q.b); const kinds = [st.t && 't', st.g && 'g', st.i && 'i'].filter(Boolean), room = q.r > 1.35 ? 3 : q.r > .95 ? 2 : 1, show = kinds.slice(0, room), s = clamp(q.r * .82, .62, 1.18), R = q.r * .62; if (show.length < room && st.i > 1 && room > 1) show.push('i')
    show.forEach((k, i) => { const m = piece(k, c, i === 2), n = show.length, off = n === 1 ? [0, 0] : n === 2 ? [(i ? 1 : -1) * R * .85, i ? .1 : -.25] : [[-R * .85, -R * .5], [R * .95, -R * .15], [-.05, R * .75]][i]; m.scale.setScalar(s * (k === 'i' ? 1.12 : .8)); m.position.set(q.x + off[0], .51, q.z + off[1]); m.rotation.y = -.35 + (i - 1) * .25; m.userData.k = k; q.g.add(m); q.pieces.push(m) }); setBadge(code) }
  function setBadge(code) { const q = T3[code], st = G[code]; if (q.b) { q.g.remove(q.b); q.b.material.map.dispose() } const b = q.b = badge(st.i + st.t + st.g, o.players[st.o].color); const z = el.clientWidth < 700 ? 1.5 : 1.75; b.scale.set(z, z, 1); b.position.set(q.x + (q.r < .7 ? .85 : q.r * .45), .8, q.z + Math.min(1.3, .75 + q.r * .42)); q.g.add(b) }
  function recolor(code) { const c = o.players[G[code].o].color; T3[code].top.color.set(mixc(c, '#fff3d0', .22)); T3[code].side.color.set(mixc(c, '#1d1b16', .3)) }
  const off = new AbortController(); let sel = null, tg = new Set(), hov = null; S.ticks.add((dt, t) => { for (const [c, q] of Object.entries(T3)) { const w = c === sel ? .75 : tg.has(c) ? .28 + Math.sin(t * 4) * .13 : c === hov ? .3 : 0; q.up += (w - q.up) * .16; q.g.position.y = q.up + (q.sq || 0); const gl = c === sel ? .38 : tg.has(c) ? .2 + Math.sin(t * 4) * .14 : c === hov ? .14 : 0; q.glow += (gl - q.glow) * .2; q.top.emissive.set('#ffd23a'); q.top.emissiveIntensity = q.glow; const k = (sel || tg.size) && o.dim !== false && !(c === sel || tg.has(c)) ? 1 : 0; q.dm = (q.dm || 0) + (k - (q.dm || 0)) * .12 } })
  const ray = new T.Raycaster(), P2 = new T.Vector2(), hit = e => { const r = el.getBoundingClientRect(); P2.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(P2, S.camera); return ray.intersectObjects(picks, false)[0]?.object.userData.code || null }
  const ptr = new Map(); let moved = 0
  const perPx = () => (S.pos.y / .84) * 2 * Math.tan(14 * PI / 180) / Math.max(1, el.clientHeight)
  el.addEventListener('pointerdown', e => { if (e.target !== S.renderer.domElement) return; ptr.set(e.pointerId, [e.clientX, e.clientY]); if (ptr.size === 1) moved = 0 })
  addEventListener('pointerup', e => ptr.delete(e.pointerId), { signal: off.signal }); addEventListener('pointercancel', e => ptr.delete(e.pointerId), { signal: off.signal })
  el.addEventListener('pointermove', e => {
    const p = ptr.get(e.pointerId)
    if (p) { const dx = e.clientX - p[0], dy = e.clientY - p[1]
      if (ptr.size === 2) { const other = [...ptr].find(([id]) => id !== e.pointerId)[1], before = Math.hypot(p[0] - other[0], p[1] - other[1]), now = Math.hypot(e.clientX - other[0], e.clientY - other[1]); view.k *= now / Math.max(1, before); moved += 99 }
      else { moved += Math.abs(dx) + Math.abs(dy); if (moved > 8) { view.x -= dx * perPx(); view.z -= dy * perPx() * 1.2 } }
      ptr.set(e.pointerId, [e.clientX, e.clientY]); refit(); return }
    const h = e.target === S.renderer.domElement ? hit(e) : null; if (h !== hov) { hov = h; el.style.cursor = h ? 'pointer' : 'grab'; o.onHover && o.onHover(h) } })
  el.addEventListener('pointerleave', () => { hov = null; o.onHover && o.onHover(null) })
  el.addEventListener('wheel', e => { e.preventDefault(); view.k *= Math.exp(-e.deltaY * .0012); refit() }, { passive: false })
  el.addEventListener('click', e => { if (e.target !== S.renderer.domElement || moved > 8) return; const h = hit(e); if (h && o.onPick) o.onPick(h) })
  let arr; function arrow(a, b, color = '#e0331f') { if (arr) { S.scene.remove(arr); arr = null } if (!a) return; const A = V(T3[a].x, 1, T3[a].z), B = V(T3[b].x, 1, T3[b].z), d = A.distanceTo(B), dir = B.clone().sub(A).normalize(), s = A.clone().addScaledVector(dir, Math.min(1.3, d * .2)), e = B.clone().addScaledVector(dir, -Math.min(1.5, d * .24)), mid = s.clone().lerp(e, .5); mid.y += 1.2 + d * .24; const cv = new T.QuadraticBezierCurve3(s, mid, e), n = 40, pos = [], uv = [], ix = [], sd = V(-dir.z, 0, dir.x); for (let i = 0; i <= n; i++) { const u = i / n * .86, p = cv.getPoint(u), w = .28 + .3 * u; for (const k of [-1, 1]) { pos.push(p.x + sd.x * w * k, p.y, p.z + sd.z * w * k); uv.push(u * d * .28, k * .5 + .5) } if (i < n) { const j = i * 2; ix.push(j, j + 1, j + 2, j + 1, j + 3, j + 2) } } const hd = cv.getPoint(.85), tp = cv.getPoint(1), q = pos.length / 3; for (const [p, k] of [[hd, -1.15], [hd, 1.15], [tp, 0]]) { pos.push(p.x + sd.x * k, p.y, p.z + sd.z * k); uv.push(.25, .5) } ix.push(q, q + 1, q + 2); const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(ix); const tx = canvasTex(64, 16, c => { c.fillStyle = color; c.fillRect(0, 0, 64, 16); c.fillStyle = mixc(color, '#ffffff', .4); c.beginPath(); c.moveTo(34, 0); c.lineTo(46, 8); c.lineTo(34, 16); c.lineTo(46, 16); c.lineTo(58, 8); c.lineTo(46, 0); c.fill() }); tx.wrapS = T.RepeatWrapping; arr = new T.Mesh(g, new T.MeshBasicMaterial({ map: tx, side: T.DoubleSide, depthTest: false, transparent: true })); arr.renderOrder = 15; arr.castShadow = true; S.scene.add(arr); arr.tick ||= (dt, t) => { tx.offset.x = -t * .9 }; S.ticks.add(arr.tick) }
  async function drop(code, k) { const q = T3[code]; G[code][k]++; const m = piece(k, o.players[G[code].o].color), s = clamp(q.r * .82, .62, 1.18) * (k === 'i' ? 1.12 : .8); m.scale.setScalar(s); m.rotation.y = rnd(-.6, .2); const x = q.x + rnd(-.2, .2), z = q.z + rnd(-.2, .2); S.scene.add(m); await S.tween(.62, (e, r) => { m.position.set(x, .51 + q.up + 11 * (1 - e), z); m.rotation.z = (1 - e) * .5 }, 'bounce'); puff(S, V(x, .6 + q.up, z), 6, .8, .3); S.tween(.3, k => { q.sq = -Math.sin(k * PI) * .3 }); S.scene.remove(m); fill(code) }
  async function march(a, b, n, each) { const A = T3[a], B = T3[b], c = o.players[G[a].o].color, list = army(n), js = []; list.forEach((k, i) => { G[a][k]--; const m = piece(k, c, true), s = k === 'i' ? 1.12 : .82, dx = B.x - A.x, dz = B.z - A.z, L = Math.hypot(dx, dz), hop = Math.max(3, Math.round(L / 1.25)), lane = ((i % 3) - 1) * .75; m.scale.setScalar(s); m.rotation.y = -Math.atan2(dz, dx); m.visible = false; S.scene.add(m); js.push(S.wait(i * .3 + .01).then(() => { m.visible = true; return S.tween(L * .13 + .7, (_, u) => { const h = u * hop % 1; m.position.set(A.x + dx * u - dz / L * lane, .55 + A.up * (1 - u) + (k === 'i' ? Math.sin(h * PI) * .62 : Math.sin(h * PI) * .07), A.z + dz * u + dx / L * lane); m.rotation.z = k === 'i' ? Math.sin(u * hop * PI) * .13 : 0 }, 'lin') }).then(() => { S.scene.remove(m); puff(S, m.position.clone(), 4, .5, .3); G[b][k]++; fill(b); each && each() })) }); fill(a); await Promise.all(js) }

  /* combate no próprio tabuleiro */
  const sc = k => k === 'i' ? 1.12 : .82
  let dz = []
  const clearDice = () => { dz.forEach(d => S.scene.remove(d)); dz = [] }
  async function roll(x, y, ca, cd, spot) { clearDice(); const js = []; for (const [l, row, c] of [[x, 0, ca], [y, 1, cd]]) l.forEach((r, i) => { const g = die(c); g.scale.setScalar(1.9); const end = V(spot[0] + (i - (l.length - 1) / 2) * 2.9, .95, spot[1] + row * 3); const q = new T.Quaternion().setFromEuler(new T.Euler(-PI / 2, 0, 0)).multiply(faceQ(r.d)); const yaw = new T.Quaternion().setFromAxisAngle(V(0, 1, 0), rnd(-.35, .35)); const ax = V(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize(); S.scene.add(g); dz.push(g); js.push(S.tween(.9 + i * .12, (_, k) => { const e = ease.out(k), b = ease.bounce(k); g.position.set(end.x - 9 * (1 - e), end.y + 9 * (1 - b), end.z + 5 * (1 - e)); g.quaternion.setFromAxisAngle(ax, (1 - e) * 14).multiply(yaw).multiply(q) }, 'lin')) }); await Promise.all(js) }
  const sfx = (n, opt) => o.sfx && o.sfx(n, opt)
  const colorOf = id => o.players[id].color
  const at3 = code => V(T3[code].x, 1.3 + T3[code].up, T3[code].z)
  const count = q => q.i + q.t + q.g
  // Os dados rolam no trecho de mar aberto mais distante de qualquer território.
  let open_ = null
  const oceanSpot = () => { if (!open_) { let best = -1; for (let x = -20; x <= 20; x += 2) for (let z = 4; z <= 13; z += 1.5) { const d = Math.min(...Object.values(T3).map(t => Math.hypot((t.x - x) * .7, t.z - z))); if (d > best) { best = d; open_ = [x, z] } } } return open_ }
  async function gunfire(from, to, kind) { const big = kind !== 'i'; sfx(kind === 'g' ? 'artillery' : big ? 'cannon' : 'rifle'); flash(S, from, big ? 1.5 : .8); if (big) { S.shake = .12; puff(S, from, 6, .6, .6) } if (kind === 'g') sfx('incoming', { delay: .15 }); await shot(S, from, to, kind === 'g' ? 'arc' : big ? 1 : 0); flash(S, to, big ? 1.7 : .9); puff(S, to, big ? 8 : 4, big ? .9 : .5, .6); if (big) sfx('explosion') }
  async function topple(code, k, at) { const q = G[code]; if (q[k] > 0) q[k]--; fill(code); const m = piece(k, colorOf(q.o)); m.scale.setScalar(sc(k)); const p = at || at3(code).add(V(rnd(-.9, .9), -.8, rnd(-.9, .9))); m.position.copy(p); S.scene.add(m); sfx(k === 't' ? 'tankHit' : 'hit'); chips(S, p.clone().add(V(0, 1, 0)), colorOf(q.o), 9); await S.tween(.65, t => { m.rotation.x = t * PI / 2; m.position.y = p.y + Math.sin(t * PI) * 1.2 }, 'out'); S.scene.remove(m) }
  async function barrage(ev) { const from = at3(ev.from), to = at3(ev.to).add(V(rnd(-.7, .7), -.3, rnd(-.7, .7))); if (!ev.hit) to.add(V(rnd(1.2, 2.2), -.6, rnd(1.2, 2.2))); await gunfire(from, to, 'g'); if (ev.lost) await topple(ev.to, ev.lost); else if (ev.damaged) sfx('tankHit') }
  async function dice(ev) {
    const A = T3[ev.from], B = T3[ev.to], ca = colorOf(ev.player), cd = colorOf(ev.defender ?? G[ev.to].o), dx = B.x - A.x, dz = B.z - A.z, L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L, far = L > 30
    const force = ev.a.map(d => d.k); force.forEach(k => { if (G[ev.from][k] > 0) G[ev.from][k]-- }); fill(ev.from)
    const reach = far ? 0 : .55
    const sq = force.map((k, i) => { const m = piece(k, ca, true), lane = (i - (force.length - 1) / 2) * 1.5, fx = A.x + ux * L * reach - uz * lane, fz = A.z + uz * L * reach + ux * lane; m.scale.setScalar(sc(k)); m.rotation.y = -Math.atan2(dz, dx); m.position.set(A.x, .55 + A.up, A.z); S.scene.add(m); return { k, m, fx, fz } })
    sfx(force.includes('t') ? 'tankMove' : 'march')
    await Promise.all(sq.map((u, i) => S.wait(i * .12 + .01).then(() => S.tween(.95, (_, t) => { const h = t * 4 % 1; u.m.position.set(A.x + (u.fx - A.x) * t, .55 + A.up * (1 - t) + Math.sin(h * PI) * (u.k === 'i' ? .55 : .06), A.z + (u.fz - A.z) * t); u.m.rotation.z = u.k === 'i' ? Math.sin(t * 4 * PI) * .14 : 0 }, 'lin'))))
    await Promise.all(sq.map((u, i) => S.wait(i * .14).then(() => gunfire(u.m.position.clone().add(V(ux, 1.2, uz)), at3(ev.to).add(V(rnd(-.6, .6), 0, rnd(-.6, .6))), u.k))))
    sfx('dice'); await roll(ev.a, ev.d, ca, cd, oceanSpot()); o.onDice && o.onDice(ev)
    await S.wait(.45)
    for (const k of ev.lostA) { let j = sq.findIndex(u => u.k === k); const src = at3(ev.to); if (j < 0) { await topple(ev.from, k); continue } const u = sq.splice(j, 1)[0], p = u.m.position.clone(); await gunfire(src, p.clone().add(V(0, 1, 0)), 'i'); S.scene.remove(u.m); G[ev.from][k]++; await topple(ev.from, k, p) }
    for (const k of ev.lostD) { const src = sq[0] ? sq[0].m.position.clone().add(V(0, 1.2, 0)) : at3(ev.from); const p = at3(ev.to).add(V(rnd(-.9, .9), -.8, rnd(-.9, .9))); await gunfire(src, p.clone().add(V(0, 1, 0)), sq[0]?.k || 'i'); await topple(ev.to, k, p) }
    await Promise.all(sq.map(u => { const p = u.m.position.clone(); return S.tween(.55, (_, t) => u.m.position.set(p.x + (A.x - p.x) * t, p.y, p.z + (A.z - p.z) * t), 'lin').then(() => { S.scene.remove(u.m); G[ev.from][u.k]++ }) })); fill(ev.from)
  }
  async function walk(from, to, units) { if (!units || !count(units)) return; sfx(units.t ? 'tankMove' : 'march'); const shown = { i: Math.min(4, units.i), t: Math.min(2, units.t), g: Math.min(2, units.g) }; for (const k of ['i', 't', 'g']) { const rest = units[k] - shown[k]; G[from][k] -= rest; G[to][k] += rest } await march(from, to, shown) }
  async function play(ev) {
    if (S.dead) return
    if (ev.type === 'place') { for (let n = 0; n < Math.min(3, ev.count); n++) { sfx('place_' + ev.unit, { delay: .4 }); await drop(ev.to, ev.unit) } G[ev.to][ev.unit] += Math.max(0, ev.count - 3); fill(ev.to) }
    else if (ev.type === 'barrage') await barrage(ev)
    else if (ev.type === 'dice') await dice(ev)
    else if (ev.type === 'conquer') { clearDice(); G[ev.to] = { ...G[ev.to], o: ev.player, i: 0, t: 0, g: 0 }; recolor(ev.to); fill(ev.to); sfx('conquer'); chips(S, at3(ev.to), colorOf(ev.player), 24); chips(S, at3(ev.to), '#ffd22e', 18); await walk(ev.from, ev.to, ev.units) }
    else if (ev.type === 'move' || ev.type === 'transfer') { clearDice(); await walk(ev.from, ev.to, ev.units) }
    else if (ev.type === 'world') { sfx('event'); if (ev.territory && T3[ev.territory]) { S.shake = .3; puff(S, at3(ev.territory), 24, 2.4, 2) } await S.wait(.8) }
    else if (ev.type === 'turn') clearDice()
  }
  function sync(state) { for (const [code, q] of Object.entries(state)) { const p = G[code]; if (p.o === q.o && p.i === q.i && p.t === q.t && p.g === q.g) continue; const owner = p.o !== q.o; G[code] = { ...q }; if (owner) recolor(code); fill(code) } }
  const zoom = f => { view.k *= f; refit() }
  const center = () => { view.x = 0; view.z = .5; view.k = 1.04; refit() }
  S.start(); if (document.fonts) document.fonts.load('600 60px Oswald').then(() => { if (!S.dead) for (const c in T3) setBadge(c) }).catch(() => { })
  return { S, G, play, sync, zoom, center, clearDice, setSpeed(v) { S.speed = v }, select(c, t) { sel = c; tg = new Set(t || []) }, arrow, fill, dispose() { off.abort(); S.dispose() } }
}

function stills(list, w = 420, h = 360) { const el = document.createElement('div'); Object.assign(el.style, { position: 'fixed', left: '-9999px', width: w + 'px', height: h + 'px' }); document.body.appendChild(el); const S = stage(el, { box: 6 }); S.renderer.setPixelRatio(1); S.renderer.setSize(w, h, false); S.camera.aspect = w / h; S.camera.fov = 26; S.camera.updateProjectionMatrix(); const out = list.map(([k, c]) => { const u = { root: new T.Group() }; u.root.add(piece(k, c)); u.root.rotation.y = k === 'i' ? -.85 : -.55; const b = new T.Box3().setFromObject(u.root), m = b.getCenter(V()), z = b.getSize(V()); S.scene.add(u.root); const d = Math.max(z.y * 1.12, (z.x * .95 + z.z * .2) * h / w) / 2 / Math.tan(13 * PI / 180) + z.z * .4; S.camera.position.set(m.x, m.y + d * .16, m.z + d); S.camera.lookAt(m); S.renderer.render(S.scene, S.camera); const r = S.renderer.domElement.toDataURL('image/png'); S.scene.remove(u.root); return r }); S.dispose(); el.remove(); return out }
window.WS = { board, stills, odds, calm }
})()
