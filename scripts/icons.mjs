/** Draws every icon size from assets/icon.svg. Run it again after changing the drawing. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'

const svg = readFileSync('assets/icon.svg', 'utf8')
const square = svg.replace('rx="112"', '')
const GREEN = '#0d4a40'
const png = (s, size) => sharp(Buffer.from(s), { density: 300 }).resize(size, size).png()

await png(svg, 512).toFile('assets/icon.png')
await png(svg, 32).toFile('assets/tray.png')
await png(svg, 64).toFile('assets/tray@2x.png')

// Android masks the icon itself and may cut away the outer third, so the knot sits smaller there.
const knot = square.replace(/<rect id="ground"[^>]*>/, '').replace('<g id="knot"', '<g id="knot" transform="translate(92 92) scale(.64)"')
const bare = knot.replace(/<g clip-path[^>]*>/, '<g>')
const res = 'android/app/src/main/res'
for (const [name, k] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
  await png(svg, 48 * k).toFile(`${res}/mipmap-${name}/ic_launcher.png`)
  const circle = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5"/></svg>`)
  await png(square, 48 * k)
    .composite([{ input: await sharp(circle, { density: 2000 }).resize(48 * k, 48 * k).png().toBuffer(), blend: 'dest-in' }])
    .toFile(`${res}/mipmap-${name}/ic_launcher_round.png`)
  await png(bare, 108 * k).toFile(`${res}/mipmap-${name}/ic_launcher_foreground.png`)
}
mkdirSync(`${res}/values`, { recursive: true })
writeFileSync(`${res}/values/ic_launcher_background.xml`, `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${GREEN}</color>\n</resources>\n`)
