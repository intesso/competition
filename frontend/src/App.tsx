import { createTheme, CssBaseline, ThemeProvider } from '@mui/material'
import { ReactNode, useContext, useEffect, useMemo, useState } from 'react'
import { applyReportDefinitions } from './lib/reportDefinitions'
import { ColorContext, provideColorContext } from './contexts/ColorContext'
import { darkTheme } from './themes/dark'
import { lightTheme } from './themes/light'
import { Outlet } from 'react-router-dom'
import { ApiContext, provideApiContext } from './contexts/ApiContext'
import { AdapterLuxon } from '@mui/x-date-pickers/AdapterLuxon'
import type {} from '@mui/x-date-pickers/themeAugmentation'
import { LocalizationProvider } from '@mui/x-date-pickers'
import { SnackbarProvider } from 'notistack'

export interface AppProps {
  children?: ReactNode
}

export function App ({ children }: AppProps) {
  const { colorMode, colorProviderValue } = provideColorContext()
  const theme = useMemo(() => createTheme(colorMode === 'light' ? lightTheme : darkTheme), [colorMode])

  return (
    <ColorContext.Provider value={colorProviderValue}>
      <ThemeProvider theme={theme}>
        <LocalizationProvider adapterLocale={'de'} dateAdapter={AdapterLuxon}>
          <CssBaseline enableColorScheme />
          <SnackbarProvider
            autoHideDuration={3000}
            maxSnack={2}
            preventDuplicate={true}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
          >
            <ThemedApp children={children} />
          </SnackbarProvider>
        </LocalizationProvider>
      </ThemeProvider>
    </ColorContext.Provider>
  )
}

function ThemedApp ({ children }: AppProps) {
  return (
    <ApiContext.Provider value={provideApiContext()}>
      <WithReportDefinitions>
        {children}
        <Outlet />
      </WithReportDefinitions>
    </ApiContext.Provider>
  )
}

// The current ruleset can have report definitions of its own (names, titles and orders of the rankings, managed
// under /admin/ruleset). They replace the ones built into the program; the pages are drawn again with them.
function WithReportDefinitions ({ children }: AppProps) {
  const { listRulesets, getReportDefinitions } = useContext(ApiContext)
  const [loaded, setLoaded] = useState(0)
  useEffect(() => {
    (async () => {
      const current = (await listRulesets()).find((r) => r.current)
      const info = current ? await getReportDefinitions(current.id) : null
      if (info?.stored) {
        applyReportDefinitions(info.definitions)
        setLoaded((n) => n + 1)
      }
    })().catch((err) => console.error(err))
  }, [])
  return <div key={loaded} style={{ display: 'contents' }}>{children}</div>
}
