import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const iconSrc = fileURLToPath(new URL('../public/brand/app-icon-FINAL.jpg', import.meta.url))
const logoSrc = fileURLToPath(new URL('../assets/wordmark-source.png', import.meta.url))

mkdirSync(new URL('../public/icons', import.meta.url), { recursive: true })

const RED = { r: 153, g: 10, b: 20 }

/** The final icon is a red rounded tile on a white field. Fill that white so home-screen corners stay red. */
async function fullBleed(size) {
  const { data, info } = await sharp(iconSrc).resize(size, size, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true })
  for (let i = 0; i < data.length; i += info.channels) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    if (r > 236 && g > 236 && b > 236) {
      data[i] = RED.r
      data[i + 1] = RED.g
      data[i + 2] = RED.b
    }
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } }).png()
}

async function writeIcon(size, relative) {
  const image = await fullBleed(size)
  await image.toFile(fileURLToPath(new URL(`../${relative}`, import.meta.url)))
}

await writeIcon(512, 'public/icons/icon-512.png')
await writeIcon(192, 'public/icons/icon-192.png')
await writeIcon(180, 'public/icons/apple-touch-icon.png')
await writeIcon(32, 'public/favicon-32.png')

await sharp({
  create: { width: 512, height: 512, channels: 3, background: RED },
})
  .composite([{ input: await (await fullBleed(400)).toBuffer(), gravity: 'centre' }])
  .png()
  .toFile(fileURLToPath(new URL('../public/icons/icon-maskable-512.png', import.meta.url)))

/** Drop a white page behind line art. Solid ink stays opaque; pale edges become the ink color at partial alpha so cream shows through with no white box. */
function removeWhiteMatte(data) {
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 250) continue
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    const maxD = Math.max(255 - r, 255 - g, 255 - b)
    const chroma = Math.max(r, g, b) - Math.min(r, g, b)
    if (maxD <= 8) {
      data[i] = 0
      data[i + 1] = 0
      data[i + 2] = 0
      data[i + 3] = 0
      continue
    }
    const solid = chroma < 36 ? maxD >= 120 : maxD >= 155
    if (solid) {
      data[i + 3] = 255
      continue
    }
    const alpha = maxD
    const af = alpha / 255
    data[i] = clamp((r - 255 * (1 - af)) / af)
    data[i + 1] = clamp((g - 255 * (1 - af)) / af)
    data[i + 2] = clamp((b - 255 * (1 - af)) / af)
    data[i + 3] = alpha
  }
  return data
}

function clamp(n) {
  return Math.max(0, Math.min(255, Math.round(n)))
}

async function transparentPng(pipeline, maxWidth) {
  const { data, info } = await pipeline.ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  removeWhiteMatte(data)
  let image = sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
  if (maxWidth) image = image.resize({ width: maxWidth, withoutEnlargement: true })
  return image.png({ compressionLevel: 9, effort: 10 })
}

await (await transparentPng(sharp(logoSrc).extract({ left: 80, top: 640, width: 1800, height: 660 }))).toFile(
  fileURLToPath(new URL('../public/brand/wordmark.png', import.meta.url)),
)
await (await transparentPng(sharp(logoSrc).extract({ left: 80, top: 650, width: 1800, height: 500 }))).toFile(
  fileURLToPath(new URL('../public/brand/wordmark-header.png', import.meta.url)),
)
const horseLine = fileURLToPath(new URL('../public/brand/horse-line.png', import.meta.url))
const horseMark = fileURLToPath(new URL('../public/brand/horse-mark.png', import.meta.url))
await (await transparentPng(sharp(horseLine))).toFile(horseLine)
await (await transparentPng(sharp(horseMark), 192)).toFile(horseMark)

const tabHorse = fileURLToPath(new URL('../public/brand/tab-horse.png', import.meta.url))
const line = await sharp(horseLine).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
const pixels = line.data
const width = line.info.width
const height = line.info.height
let left = width
let top = height
let right = 0
let bottom = 0
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4
    const r = pixels[i]
    const g = pixels[i + 1]
    const b = pixels[i + 2]
    const a = pixels[i + 3]
    const check = a > 20 && r > g + 15 && g > b + 8
    if (check || a < 20) {
      pixels[i + 3] = 0
      continue
    }
    if (x < left) left = x
    if (y < top) top = y
    if (x > right) right = x
    if (y > bottom) bottom = y
  }
}
await sharp(pixels, { raw: { width, height, channels: 4 } })
  .extract({ left, top, width: right - left + 1, height: bottom - top + 1 })
  .resize({ width: 128, withoutEnlargement: true })
  .png({ compressionLevel: 9 })
  .toFile(tabHorse)

console.log('icons written')
