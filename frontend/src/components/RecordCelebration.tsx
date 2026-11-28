import { Box, Button, Typography } from '@mui/material'
import { useEffect, useRef } from 'react'
import { NewCompetitionRecord } from '../contexts/ApiContextInterface'
import { fireConfetti, playRecordJingle } from '../lib/celebration'

export interface RecordCelebrationProps {
  record: NewCompetitionRecord
  onClose: () => void
  onConfirm?: () => void
}

// Fullscreen overlay: confetti cannons, jingle and the new record.
export function RecordCelebration ({ record, onClose, onConfirm }: RecordCelebrationProps) {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    playRecordJingle()
    const stop = canvas.current ? fireConfetti(canvas.current, 3) : () => undefined
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => { stop(); window.removeEventListener('keydown', onKey) }
  }, [record.key])

  const prev = record.previous
  return (
    <Box
      role="dialog"
      aria-modal="true"
      aria-label="Neuer Schweizer Rekord"
      sx={{
        position: 'fixed',
        inset: 0,
        zIndex: 2000,
        background: 'radial-gradient(circle at 50% 40%, rgba(48,8,14,.98), rgba(5,5,8,.995))',
        display: 'grid',
        placeItems: 'center',
        color: '#fff',
        textAlign: 'center',
        padding: 3
      }}
    >
      <canvas ref={canvas} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
      <Box sx={{ position: 'relative', maxWidth: 1100, animation: 'recordPop .6s cubic-bezier(.2,1.4,.4,1) both', '@keyframes recordPop': { from: { transform: 'scale(.6)', opacity: 0 }, to: { transform: 'scale(1)', opacity: 1 } } }}>
        <Typography sx={{ fontSize: 'clamp(18px, 2.4vw, 30px)', letterSpacing: '.3em', textTransform: 'uppercase', color: '#ffd166', fontWeight: 700 }}>
          Neuer Schweizer Rekord
        </Typography>
        <Typography sx={{ fontSize: 'clamp(20px, 2.6vw, 34px)', fontWeight: 600, mt: 1 }}>
          {record.recordName}
        </Typography>
        <Typography sx={{ fontSize: 'clamp(18px, 2.2vw, 28px)', color: '#ffb3b8', fontWeight: 700 }}>
          {record.recordGroup}
        </Typography>

        <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: 2, mt: 2 }}>
          <Typography component="span" sx={{ fontSize: 'clamp(96px, 16vw, 230px)', fontWeight: 900, lineHeight: 1, fontVariantNumeric: 'tabular-nums', textShadow: '0 0 40px rgba(227,6,19,.6)' }}>
            {record.value}
          </Typography>
          <Box sx={{ textAlign: 'left' }}>
            <Typography sx={{ fontSize: 'clamp(20px, 2.6vw, 36px)', fontWeight: 700 }}>{record.recordUnit}</Typography>
            <Typography sx={{ fontSize: 'clamp(22px, 3vw, 42px)', fontWeight: 800, color: '#3ddc97' }}>+{record.improvement}</Typography>
          </Box>
        </Box>

        <Typography sx={{ fontSize: 'clamp(28px, 4vw, 56px)', fontWeight: 800, mt: 1 }}>
          {record.performerName}
        </Typography>
        <Typography sx={{ fontSize: 'clamp(18px, 2.2vw, 30px)', color: 'rgba(255,255,255,.75)' }}>
          {record.clubName}
        </Typography>

        <Typography sx={{ fontSize: 'clamp(14px, 1.6vw, 22px)', color: 'rgba(255,255,255,.6)', mt: 3 }}>
          Bisher: <s>{prev.value} {record.recordUnit}</s> – {prev.teamName}{prev.clubName ? ` (${prev.clubName})` : ''}, {prev.eventName}
        </Typography>
        {record.recordCondition &&
          <Typography sx={{ fontSize: 'clamp(14px, 1.6vw, 22px)', color: '#ffd166', mt: 1 }}>
            Gilt nur, wenn: {record.recordCondition}
          </Typography>
        }

        <Box sx={{ display: 'flex', gap: 2, justifyContent: 'center', mt: 4 }}>
          {onConfirm && !record.confirmed &&
            <Button variant="contained" color="success" size="large" onClick={onConfirm}>Rekord bestätigen</Button>
          }
          <Button variant="outlined" size="large" onClick={onClose} sx={{ color: '#fff', borderColor: 'rgba(255,255,255,.5)' }}>Schliessen</Button>
        </Box>
      </Box>
    </Box>
  )
}
