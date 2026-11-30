import { Alert, Snackbar } from '@mui/material'
import { createContext, useCallback, useContext, useState } from 'react'
import type { ReactNode } from 'react'
import { COUNTRY_CODES } from '../../../shared/registration.ts'

// 2026-11-28 -> 28.11.2026
export const day = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '–')
export const dayTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('de-CH', { dateStyle: 'short', timeStyle: 'short' }) : '–')
export const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} kB`)
export const GENDERS = { f: 'weiblich', m: 'männlich', x: 'divers' } as const

const regions = new Intl.DisplayNames(['de-CH'], { type: 'region' })
function countryName (code: string) {
  try {
    return regions.of(code) ?? code
  } catch {
    return code
  }
}
// the countries by their German name, Switzerland first
export const COUNTRIES = COUNTRY_CODES.map(code => ({ code, name: countryName(code) })).sort((a, b) => (a.code === 'CH' ? -1 : b.code === 'CH' ? 1 : a.name.localeCompare(b.name, 'de')))

// ---------- messages at the bottom of the page ----------
interface Notice { text: string, severity: 'success' | 'error' }
const NoticeContext = createContext<(text: string, severity?: Notice['severity']) => void>(() => undefined)
export const useNotice = () => useContext(NoticeContext)

export function Notices ({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<Notice | null>(null)
  const show = useCallback((text: string, severity: Notice['severity'] = 'success') => setNotice({ text, severity }), [])
  return (
    <NoticeContext.Provider value={show}>
      {children}
      <Snackbar open={Boolean(notice)} autoHideDuration={notice?.severity === 'error' ? 9000 : 3500} onClose={() => setNotice(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity={notice?.severity ?? 'success'} variant="filled" onClose={() => setNotice(null)}>{notice?.text}</Alert>
      </Snackbar>
    </NoticeContext.Provider>
  )
}

// runs something that talks to the server and tells when it did not work
export function useRun () {
  const notice = useNotice()
  return useCallback(async (action: () => Promise<unknown>, done?: string) => {
    try {
      await action()
      if (done) notice(done)
      return true
    } catch (error) {
      notice(error instanceof Error ? error.message : 'Das hat nicht geklappt.', 'error')
      return false
    }
  }, [notice])
}
