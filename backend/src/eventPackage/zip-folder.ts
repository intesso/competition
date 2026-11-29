// Packs the folder of an event package (unzipped, e.g. examples/example-cup or a folder in the repository of an
// organiser) into the zip file the administration reads under /admin/package:
//
//   npm run package:zip -- <folder> [<zip file>]        paths seen from the backend folder
//   npm run example:package                             the example event -> examples/example-cup.competition.zip
import { readdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { join, resolve } from 'path'
import { createZip } from '../lib/zip'

function filesOf (folder: string, prefix = ''): { name: string, data: Buffer }[] {
  return readdirSync(folder).filter(name => !name.startsWith('.')).sort().flatMap((name) => {
    const path = join(folder, name)
    return statSync(path).isDirectory() ? filesOf(path, `${prefix}${name}/`) : [{ name: `${prefix}${name}`, data: readFileSync(path) }]
  })
}

export function zipFolder (folder: string): Buffer {
  const files = filesOf(folder)
  if (!files.some(f => f.name === 'package.json')) throw new Error(`${folder} is not the folder of an event package: package.json is missing`)
  // the manifest first, as in an exported package
  return createZip([...files.filter(f => f.name === 'package.json'), ...files.filter(f => f.name !== 'package.json')])
}

if (require.main === module) {
  const folder = process.argv[2]
  if (!folder) {
    console.error('usage: npm run package:zip -- <folder> [<zip file>]')
    process.exit(1)
  }
  const target = resolve(process.argv[3] ?? `${folder.replace(/[\\/]+$/, '')}.competition.zip`)
  writeFileSync(target, zipFolder(resolve(folder)))
  console.log(`written: ${target}`)
}
