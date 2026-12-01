import { CssBaseline } from '@mui/material'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './App.tsx'
import { Notices } from './util.tsx'

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <CssBaseline />
    <BrowserRouter>
      <Notices>
        <App />
      </Notices>
    </BrowserRouter>
  </StrictMode>
)
