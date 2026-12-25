import sharp from 'sharp'
const w = 640,
  h = 360
let data,
  seed = 691
const r = (n = 1) => ((seed = (seed * 16807) % 2147483647) / 2147483647) * n
const start = () => (data = Buffer.alloc(w * h * 4))
function rgb(c) {
  return typeof c === 'string' ? c.match(/../g).map((i) => parseInt(i, 16)) : c
}
function mix(a, b, t) {
  return rgb(a).map((v, i) => v + (rgb(b)[i] - v) * Math.min(1, Math.max(0, t)))
}
function dot(x, y, c, alpha = 255) {
  x = Math.round(x)
  y = Math.round(y)
  if (x < 0 || x >= w || y < 0 || y >= h) return
  let i = (x + y * w) * 4
  let [a, b, d] = rgb(c)
  data[i] = a
  data[i + 1] = b
  data[i + 2] = d
  data[i + 3] = alpha
}
function box(x, y, u, v, c) {
  c = rgb(c)
  for (let i = 0; i < u; i++) for (let j = 0; j < v; j++) dot(x + i, y + j, c)
}
function oval(x, y, u, v, c) {
  for (let j = -Math.floor(v); j <= v; j++) {
    let dx = Math.round(Math.sqrt(1 - (j * j) / (v * v)) * u)
    box(x - dx, y + j, 2 * dx + 1, 1, c)
  }
}
function line(x, y, a, b, c, bend = 0) {
  let n = Math.ceil(Math.max(Math.abs(a - x), Math.abs(b - y)) * 1.3)
  for (let i = 0; i <= n; i++) {
    let t = i / n
    dot(x + (a - x) * t, y + (b - y) * t + bend * 4 * t * (1 - t), c)
  }
}
async function save(name) {
  await sharp(data, { raw: { width: w, height: h, channels: 4 } })
    .png()
    .toFile('samples/' + name + '.png')
}
let pal = ['28276b', '5351ae', '8b75dc', 'd097e6', 'ff9cad', 'ffb689', 'ffe791']
start()
for (let y = 0; y < h; y++)
  for (let x = 0; x < w; x++) {
    let t = Math.min(y / 36, 5.99),
      v = Math.floor(t)
    let c = mix(pal[v], pal[v + 1], t - v)
    dot(x, y, mix(c, 'ffce80', Math.max(0, 1 - Math.hypot(x - 387, (y - 191) * 1.5) / 178) ** 2))
  }
for (let i = 0; i < 340; i++) {
  let x = r(w),
    y = r(143)
  let col = mix('938bed', 'ffffff', r())
  dot(x, y, col)
  if (i % 32 === 1) {
    line(x - 1, y, x + 1, y, 'ffe4dc')
    line(x, y - 2, x, y + 2, 'fff9e7')
  }
}
for (let k = 0; k < 3; k++) {
  let x = [336, 472, 235][k],
    y = [52, 22, 83][k]
  for (let i = 0; i < 60; i++) dot(x + i, y - 0.38 * i, 'fffbea', 255 - i * 4)
}
await save('sky')
start()
for (let rad = 75; rad >= 23; rad--) {
  for (let i = 0; i < rad * 12; i++)
    dot(387 + rad * Math.cos(i / 12), 187 + rad * Math.sin(i / 12), 'fff995', 130 * (1 - rad / 76))
}
oval(387, 187, 23, 23, 'fffdda')
await save('sun')
start()
function cloud(x, y, size, dark) {
  let pieces = []
  for (let i = 0; i < 65; i++) {
    let a = r(2) - 1,
      u = size * (0.05 + r(0.16)),
      v = u * (0.3 + r(0.55)),
      b = (1 - a * a) * size
    pieces.push([x + a * size, y - (r(0.4) + 0.03) * b, u, v])
  }
  let base = dark ? '6654b7' : 'd77fd4'
  for (let [x, y, u, v] of pieces) oval(x, y + 3, u + 1, v + 1, 'ffbdab')
  for (let [xx, yy, u, v] of pieces) oval(xx, yy, u, v, mix('ff95bc', base, ((y - yy) / size) * 4))
  for (let [xx, yy, u, v] of pieces)
    oval(xx - 2, yy - 2, u, v, mix(base, dark ? '423c98' : 'a06dd6', ((y - yy) / size) * 2))
  for (let i = 0; i < 115; i++) {
    let xx = x + (r(2.4) - 1.2) * size
    box(xx, y + r(8), r(size * 0.4), r(1.4), r() > 0.5 ? 'ffb3a6' : 'ff93ae')
  }
}
for (let i = 0; i < 70; i++) {
  let x = r(w),
    y = 95 + r(104)
  box(x, y, r(50), r(2), y > 160 ? 'ffcea0' : 'fa9ec2')
}
cloud(120, 164, 125, false)
cloud(253, 177, 51, false)
cloud(604, 161, 120, false)
cloud(32, 118, 135, true)
cloud(141, 119, 52, false)
cloud(211, 131, 35, false)
cloud(575, 107, 99, true)
cloud(657, 72, 90, true)
cloud(477, 130, 45, false)
cloud(316, 100, 27, false)
cloud(278, 95, 13, false)
cloud(60, 44, 83, true)
await save('cloud')
start()
for (let y = 214; y < 360; y++) {
  let c = mix('f89cb7', '4947ac', (y - 214) / 65)
  box(0, y, w, 1, c)
  for (let i = 0; i < 37; i++) {
    let x = r(w)
    box(x, y, r(30), 1, mix(c, r() > 0.52 ? 'c379db' : '5047a1', r()))
  }
  for (let i = 0; i < 12; i++) {
    let d = (r() - 0.5) * (y - 170) * 1.75
    box(387 + d - r(12), y, r(22), 1, mix('fffcc1', 'ff8f99', (Math.abs(d) / (y - 170)) * 1.7))
  }
}
for (let i = 0; i < 3; i++) {
  let noise = 0
  for (let x = 0; x < w; x++) {
    noise = noise * 0.95 + r(2) - 1
    let y =
      216 +
      14 * i -
      (Math.abs(x - 380) * 0.18 + 12 * Math.sin(x / 45 + i) + 6 * Math.sin(x / 19 - i * 4) + noise)
    let c = ['ce78b3', '955fb0', '614699'][i]
    box(x, y, 1, 219 + 9 * i - y, c)
  }
}
for (let i = 0; i < 700; i++) {
  let x = r(w),
    y = 241 - Math.abs(x - 380) * 0.08 + r(17),
    a = 2 + r(10),
    b = 3 + r(14)
  if (x > 270 && x < 515) continue
  let c = mix('423689', '9c61b3', r())
  box(x, y - b, a, b, c)
  box(x, y - b, a, 1, 'ed92a9')
  if (r() > 0.83) box(x + 2, y - b - 5, 1, 5, c)
  for (let j = 1; j < b - 1; j += 3)
    for (let k = 1; k < a - 1; k += 3)
      if (r() > 0.43) box(x + k, y - j, 2, 1, r() > 0.4 ? 'ffbf91' : 'ff778e')
}
for (let x = 0; x < w; x++) {
  let y = 293 - Math.abs(x - 380) * 0.13 + Math.sin(x / 34) * 6 + r(4)
  box(x, y, 1, 360 - y, '302963')
}
for (let i = 0; i < 460; i++) {
  let x = r(w),
    y = 299 - Math.abs(x - 380) * 0.13 + Math.sin(x / 34) * 6 + r(30)
  let c = mix('24205a', '493481', r())
  box(x, y - 20, 10 + r(22), 40, c)
  box(x - 1, y - 21, 22, 2, '201d51')
  for (let j = 0; j < 5; j++) box(x + 2 + r(13), y - 16 + r(12), 3, 2, r() > 0.6 ? 'ffb281' : '9660a5')
}
await save('sea')
start()
let ink = '171537',
  light = '352756'
for (let x = 0; x < w; x += 24) box(x, 276, 3, 51, ink)
for (let y of [275, 282, 307]) {
  box(0, y, w, 3, ink)
  box(0, y, w, 1, '975180')
}
box(0, 319, w, 42, ink)
box(0, 320, w, 2, '734272')
box(0, 325, w, 6, light)
for (let i = 0; i < 180; i++) {
  box(r(w), 334 + r(26), r(29), 1, '2c204a')
}
function pole(x, y, n) {
  box(x, y, 7 * n, h, ink)
  box(x + 5 * n, y, 1, h, '57305e')
  for (let i of [12, 38, 87, 114, 145]) {
    let yy = y + i * n
    box(x - 2, yy, 7 * n + 4, 3, light)
    if (i > 87) continue
    box(x - 21 * n, yy, 48 * n, n * 4, ink)
    line(x - 19 * n, yy, x + 3 * n, yy + 22 * n, ink)
    line(x + 24 * n, yy, x, yy + 22 * n, ink)
    for (let j = -17; j < 30; j += 11) {
      box(x + j * n, yy - 7 * n, 3 * n, 7 * n, ink)
      box(x + j * n - 1, yy - 5 * n, 4 * n, 2, light)
    }
  }
  box(x - 12 * n, y + 53 * n, 12 * n, 26 * n, ink)
  box(x - 14 * n, y + 52 * n, n * 16, 3, light)
  line(x + 4 * n, y + 100 * n, x + 46 * n, y + 86 * n, ink)
  box(x + 43 * n, y + 85 * n, 14 * n, 4, ink)
  box(x + 45 * n, y + 89 * n, 10 * n, 2, 'fff7af')
}
pole(94, 19, 1.1)
pole(566, 133, 0.62)
pole(637, 151, 0.46)
for (let i of [0, 8, 34, 37, 45, 85, 91]) {
  line(-4, i + 2, 94, i + 26, ink, 6)
  line(94, 26 + i, 566, 137 + i * 0.57, ink, 23 + i * 0.14)
  line(566, 137 + i * 0.57, 660, 163 + i * 0.45, ink, 8)
}
line(98, 121, -3, 294, ink)
line(98, 118, -3, 290, ink)
for (let i = 0; i < 7; i++) {
  let x = r(167) + 257,
    y = 128 + r(40),
    s = 2 + r(4)
  line(x - s, y - 2, x, y, ink, -0.5)
  line(x, y, x + s, y - 3, ink, -1)
}
for (let i = 0; i < 1200; i++) {
  let x = r(w),
    y = 324 - r(21) - Math.max(0, Math.abs(x - 320) - 210) * r(0.75)
  if (x > 178 && x < 499 && r() > 0.05) continue
  let c = r() > 0.45 ? ink : '211944'
  line(x, y, x + 6, 330, c, 2)
  oval(x, y, 1 + r(3), r(4), c)
  if (r() > 0.91) dot(x, y - 3, 'ff96a9')
}
await save('rail')
