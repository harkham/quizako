// Pré-compresse les assets du build (gzip + brotli) pour que @fastify/static
// (option preCompressed) les serve tels quels, sans compression à la volée.
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { join, extname } from 'node:path'
import { gzipSync, brotliCompressSync, constants } from 'node:zlib'

const DIST = new URL('../dist', import.meta.url).pathname
const COMPRESSIBLE = new Set(['.js', '.css', '.html', '.svg', '.json', '.webmanifest', '.map', '.txt'])
const MIN_SIZE = 1024

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]
  )
}

let count = 0
for (const file of walk(DIST)) {
  if (!COMPRESSIBLE.has(extname(file))) continue
  if (statSync(file).size < MIN_SIZE) continue
  const raw = readFileSync(file)
  writeFileSync(`${file}.gz`, gzipSync(raw, { level: 9 }))
  writeFileSync(
    `${file}.br`,
    brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } })
  )
  count++
}
console.log(`compress: ${count} fichiers pré-compressés (.gz + .br)`)
