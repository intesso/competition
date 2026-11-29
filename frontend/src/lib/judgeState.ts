// State of one judgement on a judge device, shown with the same colors on the device (SUBMIT button)
// and on the tournament queue dashboard:
//   open     nothing entered yet
//   started  at least one input, not submitted yet (pink)
//   sent     submitted (green)
//   changed  submitted, then changed again without submitting (orange)
//   error    the submit failed (red)
export type JudgeState = 'open' | 'started' | 'sent' | 'changed' | 'error'

export const JUDGE_STATE_PINK = '#ff4d94'

export const judgeStateLabels: Record<JudgeState, string> = {
  open: 'offen',
  started: 'am Eingeben',
  sent: 'gesendet',
  changed: 'nach Senden geändert',
  error: 'Sendefehler'
}

export function finishedToJudgeState (finished: string): JudgeState {
  switch (finished) {
    case 'started':
      return 'started'
    case 'success':
      return 'sent'
    case 'changes':
      return 'changed'
    case 'error':
      return 'error'
    default:
      return 'open'
  }
}

interface PaletteLike {
  primary: { main: string, contrastText: string }
  success: { main: string, contrastText: string }
  warning: { main: string, contrastText: string }
  error: { main: string, contrastText: string }
}

export function judgeStateColors (state: JudgeState, palette: PaletteLike): { backgroundColor: string, color: string } {
  switch (state) {
    case 'started':
      return { backgroundColor: JUDGE_STATE_PINK, color: '#000000' }
    case 'sent':
      return { backgroundColor: palette.success.main, color: palette.success.contrastText }
    case 'changed':
      return { backgroundColor: palette.warning.main, color: palette.warning.contrastText }
    case 'error':
      return { backgroundColor: palette.error.main, color: palette.error.contrastText }
    default:
      return { backgroundColor: palette.primary.main, color: palette.primary.contrastText }
  }
}

// short revision of a state: the server echoes it, the device resends when it differs
export function stateRevision (text: string): string {
  let hash = 5381
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0
  }
  return (hash >>> 0).toString(36)
}
