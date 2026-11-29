import { Box, Button, Chip, IconButton, Slider, Stack, Typography, useTheme } from '@mui/material'
import PauseIcon from '@mui/icons-material/Pause'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import StopIcon from '@mui/icons-material/Stop'
import VolumeUpIcon from '@mui/icons-material/VolumeUp'
import { useState } from 'react'
import { SoundKind } from '../contexts/ApiContextInterface'
import { useDeck, useTick } from './SoundDeck'

const KIND_LABELS: Record<SoundKind, string> = { track: 'Track', music: 'Musik', jingle: 'Jingle' }
const FADE_MS = 3000

// 0:42
export function formatClock (seconds: number) {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// What is playing, with everything to steer it: pause, position, fade out, stop, volume.
// A track with a start beep can only be stopped: its position is the time of the run.
export function PlayerBar () {
  const deck = useDeck()
  const theme = useTheme()
  const { item, status, durationSeconds, fading } = deck.state
  // the position while the slider is dragged
  const [dragged, setDragged] = useState(null as number | null)
  useTick(status === 'playing' || status === 'loading')
  if (!item) return null

  const position = dragged ?? deck.getPosition()
  const steerable = !item.timed && !fading && status !== 'loading'
  const label = status === 'loading' ? 'startet …' : fading ? 'blendet aus …' : status === 'paused' ? 'Pause' : 'läuft'

  return (
    <Box sx={{ mt: 1.5, p: 1.5, borderRadius: 1, border: `1px solid ${theme.palette.success.main}`, background: theme.palette.action.hover }}>
      <Stack direction="row" alignItems="center" gap={1.5} flexWrap="wrap">
        <Chip size="small" color="success" label={KIND_LABELS[item.kind]} />
        <Typography sx={{ flex: 1, minWidth: '200px', fontWeight: 700 }}>{item.title}</Typography>
        <Typography variant="body2" color="text.secondary" aria-live="polite">
          {label}
          {deck.remote && ' · am Ton-Pult'}
        </Typography>
        {!item.timed &&
          (status === 'paused'
            ? (
            <Button variant="contained" color="success" startIcon={<PlayArrowIcon />} onClick={deck.resume}>
              Weiter
            </Button>
              )
            : (
            <Button variant="outlined" startIcon={<PauseIcon />} disabled={!steerable} onClick={deck.pause}>
              Pause
            </Button>
              ))}
        {!item.timed && (
          <Button variant="outlined" disabled={!steerable || status !== 'playing'} onClick={() => deck.stop(FADE_MS)}>
            Ausblenden
          </Button>
        )}
        <Button variant="outlined" color="error" startIcon={<StopIcon />} onClick={() => deck.stop()}>
          Stopp
        </Button>
      </Stack>

      <Stack direction="row" alignItems="center" gap={2} sx={{ mt: 1 }}>
        <Typography sx={{ minWidth: '44px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }} aria-live="off">
          {formatClock(position)}
        </Typography>
        <Slider
          aria-label="Position"
          size="small"
          sx={{ flex: 1 }}
          min={0}
          max={durationSeconds ?? Math.max(position, 1)}
          step={0.5}
          value={Math.min(position, durationSeconds ?? position)}
          disabled={!steerable || durationSeconds === null}
          valueLabelDisplay="auto"
          valueLabelFormat={formatClock}
          onChange={(_, value) => setDragged(value as number)}
          onChangeCommitted={(_, value) => {
            deck.seek(value as number)
            setDragged(null)
          }}
        />
        <Typography sx={{ minWidth: '52px', fontVariantNumeric: 'tabular-nums' }} color="text.secondary" aria-live="off">
          {durationSeconds === null ? '' : `-${formatClock(Math.ceil(durationSeconds - position))}`}
        </Typography>
        {!deck.remote && (
          <Stack direction="row" alignItems="center" gap={1} sx={{ width: '150px' }}>
            <IconButton size="small" aria-label={deck.volume > 0 ? 'Ton aus' : 'Ton ein'} onClick={() => deck.setVolume(deck.volume > 0 ? 0 : 1)}>
              <VolumeUpIcon fontSize="small" color={deck.volume > 0 ? 'inherit' : 'disabled'} />
            </IconButton>
            <Slider
              aria-label="Lautstärke"
              size="small"
              min={0}
              max={1}
              step={0.05}
              value={deck.volume}
              valueLabelDisplay="auto"
              valueLabelFormat={(value) => `${Math.round(value * 100)} %`}
              onChange={(_, value) => deck.setVolume(value as number)}
            />
          </Stack>
        )}
      </Stack>
    </Box>
  )
}
