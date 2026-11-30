// Small things every route needs: errors with a status, reading the body, checking what was sent.
import type { IncomingMessage } from 'node:http'

// the message is for the person using the portal (German)
export class HttpError extends Error {
  status: number
  constructor (status: number, message: string) {
    super(message)
    this.status = status
  }
}
export const invalid = (message: string) => new HttpError(400, message)
export const forbidden = () => new HttpError(403, 'Dafür fehlt die Berechtigung.')
export const notFound = () => new HttpError(404, 'Nicht gefunden.')

export function readBody (req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > maxBytes) {
        reject(new HttpError(413, `Die Datei ist grösser als ${Math.round(maxBytes / 1024 / 1024)} MB.`))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

export async function readJson (req: IncomingMessage): Promise<Record<string, unknown>> {
  const text = (await readBody(req, 512 * 1024)).toString('utf8')
  if (!text.trim()) return {}
  try {
    const value = JSON.parse(text)
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object')
    return value
  } catch {
    throw invalid('Die Anfrage ist kein JSON-Objekt.')
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function uuid (value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw notFound()
  return value.toLowerCase()
}

// a text of the body: trimmed, not longer than max; empty is null
export function text (value: unknown, label: string, options: { required?: boolean, max?: number } = {}): string | null {
  const max = options.max ?? 200
  if (value === null || value === undefined || value === '') {
    if (options.required) throw invalid(`${label} fehlt.`)
    return null
  }
  if (typeof value !== 'string') throw invalid(`${label} ist kein Text.`)
  const trimmed = value.trim()
  if (!trimmed) {
    if (options.required) throw invalid(`${label} fehlt.`)
    return null
  }
  if (trimmed.length > max) throw invalid(`${label} ist länger als ${max} Zeichen.`)
  return trimmed
}
export const requiredText = (value: unknown, label: string, max?: number) => text(value, label, { required: true, max }) as string

// a day as yyyy-mm-dd that exists
export function day (value: unknown, label: string, options: { required?: boolean } = {}): string | null {
  if (value === null || value === undefined || value === '') {
    if (options.required) throw invalid(`${label} fehlt.`)
    return null
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw invalid(`${label} ist kein Datum (JJJJ-MM-TT).`)
  const date = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw invalid(`${label} ist kein Datum, das es gibt.`)
  return value
}
export const requiredDay = (value: unknown, label: string) => day(value, label, { required: true }) as string

export function oneOf<T extends string> (value: unknown, allowed: readonly T[], label: string, options: { required?: boolean } = {}): T | null {
  if (value === null || value === undefined || value === '') {
    if (options.required) throw invalid(`${label} fehlt.`)
    return null
  }
  if (typeof value !== 'string' || !allowed.includes(value as T)) throw invalid(`${label}: «${String(value).slice(0, 40)}» ist nicht möglich.`)
  return value as T
}
