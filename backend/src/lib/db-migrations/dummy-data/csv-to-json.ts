import { readCsv } from '../../db/csv-import'
import { readFileSync, writeFileSync } from 'fs'

// transforms the csv of a tournament plan to the json that POST /api/tournaments/plan takes.
// The plan of a real competition holds names of persons: keep it in the data folder of the organiser,
// outside of this repository. Paths are seen from the backend folder:
//
// npm run import:tournament -- <folder of the organiser>/Tournament.csv <folder of the organiser>/Tournament.json

const inputFile = process.argv[2]
const outputFile = process.argv[3]
if (!inputFile || !outputFile) {
  console.error('usage: npm run import:tournament -- <plan.csv> <plan.json>')
  process.exit(1)
}
const csv = readFileSync(inputFile, 'utf8')

const json = readCsv(csv)
console.log(json)
writeFileSync(outputFile, JSON.stringify(json, null, 2))
