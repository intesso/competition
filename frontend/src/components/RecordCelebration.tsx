import { Box, Typography } from '@mui/material'
import { useEffect, useRef } from 'react'
import { LiveCelebration } from '../contexts/ApiContextInterface'
import { fireConfetti } from '../lib/celebration'

export interface RecordCelebrationProps {
  celebration: LiveCelebration
}

// Fullscreen on the public displays: confetti cannons and the new record. No sound here: the jingle is played
// by the device of the tournament queue dashboard (the one connected to the sound system).
export function RecordCelebration ({ celebration }: RecordCelebrationProps) {
  const canvas = useRef<HTMLCanvasElement>(null)

  // every start (new id) fires again
  useEffect(() => {
    return canvas.current ? fireConfetti(canvas.current, 4) : undefined
  }, [celebration.id])

  return (
    <Box
      role="dialog"
      aria-label={`Neuer ${celebration.recordLabel || 'Rekord'}`}
      sx={{
        position: 'fixed',
        inset: 0,
        zIndex: 2000,
        background: 'radial-gradient(circle at 50% 40%, rgba(48,8,14,.98), rgba(5,5,8,.995))',
        display: 'grid',
        placeItems: 'center',
        color: '#fff',
        textAlign: 'center',
        padding: '3vh 3vw',
        overflow: 'hidden'
      }}
    >
      <canvas ref={canvas} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
      <Box
        key={celebration.id}
        sx={{
          position: 'relative',
          maxWidth: '92vw',
          animation: 'recordPop .6s cubic-bezier(.2,1.4,.4,1) both',
          '@keyframes recordPop': { from: { transform: 'scale(.6)', opacity: 0 }, to: { transform: 'scale(1)', opacity: 1 } },
          '@media (prefers-reduced-motion: reduce)': { animation: 'none' }
        }}
      >
        <Typography sx={{ fontSize: '4.2vh', letterSpacing: '.3em', textTransform: 'uppercase', color: '#ffd166', fontWeight: 700 }}>
          Neuer {celebration.recordLabel || 'Rekord'}
        </Typography>
        <Typography sx={{ fontSize: '4.4vh', fontWeight: 600, mt: '1vh' }}>{celebration.recordName}</Typography>
        <Typography sx={{ fontSize: '3.8vh', color: '#ffb3b8', fontWeight: 700 }}>{celebration.recordGroup}</Typography>

        <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: '2vw', mt: '2vh' }}>
          <Typography
            component="span"
            sx={{ fontSize: '34vh', fontWeight: 900, lineHeight: 1, fontVariantNumeric: 'tabular-nums', textShadow: '0 0 40px rgba(227,6,19,.6)' }}
          >
            {celebration.value}
          </Typography>
          <Box sx={{ textAlign: 'left' }}>
            <Typography sx={{ fontSize: '4.6vh', fontWeight: 700 }}>{celebration.unit}</Typography>
            <Typography sx={{ fontSize: '5.6vh', fontWeight: 800, color: '#3ddc97' }}>+{celebration.improvement}</Typography>
          </Box>
        </Box>

        <Typography sx={{ fontSize: '8vh', fontWeight: 800, lineHeight: 1.1, mt: '1vh' }}>{celebration.performerName}</Typography>
        <Typography sx={{ fontSize: '4.2vh', color: 'rgba(255,255,255,.75)' }}>
          {celebration.clubName}
          {celebration.locationName && ` · ${celebration.locationName}`}
        </Typography>

        <Typography sx={{ fontSize: '3vh', color: 'rgba(255,255,255,.6)', mt: '4vh' }}>
          Bisher:{' '}
          <s>
            {celebration.previousValue} {celebration.unit}
          </s>{' '}
          – {[celebration.previousHolder, celebration.previousEvent].filter(Boolean).join(', ')}
        </Typography>
      </Box>
    </Box>
  )
}
