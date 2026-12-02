import { mkdirSync, writeFileSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'

const root = new URL('../public/', import.meta.url)
mkdirSync(root, { recursive: true })
const points = [
  [0.24, 0.51],
  [0.38, 0.51],
  [0.44, 0.35],
  [0.55, 0.66],
  [0.62, 0.49],
  [0.77, 0.49],
]
function color(x, y, scale) {
  x = (x - 0.5) / scale + 0.5
  y = (y - 0.5) / scale + 0.5
  for (let index = 1; index < points.length; index++) {
    const [ax, ay] = points[index - 1]
    const dx = points[index][0] - ax
    const dy = points[index][1] - ay
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
    if (Math.hypot(x - ax - t * dx, y - ay - t * dy) < 0.025) return [15, 43, 33]
  }
  return Math.hypot(Math.max(Math.abs(x - 0.5) - 0.21, 0), Math.max(Math.abs(y - 0.5) - 0.21, 0)) < 0.15
    ? [133, 235, 190]
    : [16, 28, 29]
}
function uint(number) {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32BE(number)
  return buffer
}
function chunk(kind, value) {
  const content = Buffer.concat([Buffer.from(kind), value])
  return Buffer.concat([uint(value.length), content, uint(crc32(content))])
}
for (const [name, size, scale] of [
  ['icon-192', 192, 1],
  ['icon-512', 512, 1],
  ['icon-maskable', 512, 0.8],
  ['apple-touch-icon', 180, 1],
]) {
  const pixels = Buffer.alloc(size * (size * 3 + 1))
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const samples = [
        [0.25, 0.25],
        [0.75, 0.25],
        [0.25, 0.75],
        [0.75, 0.75],
      ].map(([sx, sy]) => color((x + sx) / size, (y + sy) / size, scale))
      for (let channel = 0; channel < 3; channel++) {
        pixels[y * (size * 3 + 1) + x * 3 + channel + 1] = Math.round(
          samples.reduce((sum, sample) => sum + sample[channel], 0) / samples.length,
        )
      }
    }
  }
  const header = Buffer.concat([uint(size), uint(size), Buffer.from([8, 2, 0, 0, 0])])
  writeFileSync(
    new URL(name + '.png', root),
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(pixels)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  )
}
