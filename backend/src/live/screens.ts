// Screens of the public live display (beamer). Which screen is shown is decided per judging rule
// (speed, team show, freestyle …), the same level that defines the input screens of the judges.
//
// Adding a screen:
//   1. add it to LIVE_SCREENS below (key, texts, for which judging rules it can be chosen)
//   2. fill what it needs into the tile in buildDisplayView (state.ts): only what the audience may see
//   3. add its tile component to the screen register of the display page (frontend/src/pages/display/LiveDisplay.tsx)
// It can then be assigned to judging rules under /admin/live-displays, per tournament.

export type LiveScreen = 'speed' | 'total' | 'info' | 'none'

export interface LiveScreenDefinition {
  key: LiveScreen
  label: string
  description: string
  // only for judging rules that are counted (speed, triple under)
  speedOnly?: boolean
}

export const LIVE_SCREENS: LiveScreenDefinition[] = [
  {
    key: 'speed',
    label: 'Live-Score mit Tempo',
    description: 'Kombinierter Score live, Tempo im Verlauf und Vergleich mit dem Besten des Slots',
    speedOnly: true
  },
  {
    key: 'total',
    label: 'Gesamtscore',
    description: 'Name und Verein; der Gesamtscore erscheint, sobald alle Wertungen gesendet sind'
  },
  {
    key: 'info',
    label: 'Nur Name und Verein',
    description: 'Wer gerade auf dem Feld ist, ohne Punkte'
  },
  {
    key: 'none',
    label: 'Nichts anzeigen',
    description: 'Die Anzeige bleibt für diese Disziplin leer (Logo)'
  }
]

export function allowedScreens (speed: boolean): LiveScreenDefinition[] {
  return LIVE_SCREENS.filter(s => speed || !s.speedOnly)
}

// without a setting: live scores for the counted disciplines, nothing for the others
export function defaultScreen (speed: boolean): LiveScreen {
  return speed ? 'speed' : 'none'
}

// the screen for a performance: what is set up for its judging rule, if that screen fits the rule
export function resolveScreen (configured: string | undefined, speed: boolean): LiveScreen {
  const allowed = allowedScreens(speed).find(s => s.key === configured)
  return allowed ? allowed.key : defaultScreen(speed)
}
