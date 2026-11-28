// Records the answers of the legacy Node-RED calculation engine (the golden master).
// Run it against a running Node-RED engine (the last version that had it: `npm run start:nodered`).
//
//   node test/golden-master/build-inputs.mjs synthetic > /tmp/in.json
//   node test/golden-master/record.mjs /tmp/in.json test/golden-master/synthetic.golden.json.gz [engineUrl]
//
// The stored response omits `meta` (it only holds a timestamp).

import fs from 'node:fs'
import zlib from 'node:zlib'

const [inFile, outFile, url = 'http://localhost:8082'] = process.argv.slice(2)
const inputs = JSON.parse(fs.readFileSync(inFile, 'utf8'))
const cases = []
let i = 0
for (const { source, input } of inputs) {
  const res = await fetch(`${url}/api/engine/calculations/points`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    // axios (used by the backend) serialises the body with JSON.stringify as well
    body: JSON.stringify(input)
  })
  const body = await res.json()
  delete body.meta
  if (body.error) {
    // the error object carries the Node-RED node id / stack: keep only what the backend can see in a stable form
    body.error = { message: body.error.message }
  }
  cases.push({ source, input, status: res.status, output: body })
  if (++i % 500 === 0) console.error(`${i}/${inputs.length}`)
}
fs.writeFileSync(outFile, zlib.gzipSync(JSON.stringify({
  recordedAt: new Date().toISOString(),
  engine: 'node-red flows_competition.json',
  cases
}), { level: 9 }))
console.error(`recorded ${cases.length} cases -> ${outFile}`)
