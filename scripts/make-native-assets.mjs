import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const iconSrc = fileURLToPath(new URL('../public/brand/app-icon-FINAL.jpg', import.meta.url))
const outDir = fileURLToPath(new URL('../resources/', import.meta.url))
mkdirSync(outDir, { recursive: true })

const RED = { r: 153, g: 10, b: 20 }
const CLAY = { r: 241, g: 211, b: 178 }

/**
 * The brand tile is a rounded square on white. Scale it past the canvas and
 * crop the middle so the white corners are gone. Apple icons cannot be transparent.
 */
const icon = await sharp(iconSrc)
  .resize(1280, 1280, { fit: 'cover', position: 'centre' })
  .extract({ left: 128, top: 128, width: 1024, height: 1024 })
  .flatten({ background: RED })
  .removeAlpha()
  .png()
  .toBuffer()

await sharp(icon).toFile(fileURLToPath(new URL('../resources/icon.png', import.meta.url)))

const mark = await sharp(icon).resize(880, 880).png().toBuffer()
await sharp({
  create: { width: 2732, height: 2732, channels: 3, background: CLAY },
})
  .composite([{ input: mark, gravity: 'centre' }])
  .removeAlpha()
  .png()
  .toFile(fileURLToPath(new URL('../resources/splash.png', import.meta.url)))

const corner = await sharp(icon).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer()
const center = await sharp(icon).extract({ left: 512, top: 512, width: 1, height: 1 }).raw().toBuffer()
if (corner[0] > 230 && corner[1] > 230 && corner[2] > 230) {
  throw new Error('Icon corner is still white. Apple will show a white box.')
}
console.log('icon corner', [...corner], 'center', [...center])
