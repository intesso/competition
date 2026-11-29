import { Accordion, AccordionDetails, AccordionSummary, Box, Button, Stack, Typography } from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import StopIcon from '@mui/icons-material/Stop'
import { useSnackbar } from 'notistack'
import { useContext, useEffect, useState } from 'react'
import { useInterval } from 'usehooks-ts'
import { ApiContext } from '../contexts/ApiContext'
import { SoundFile, SoundLibrary } from '../contexts/ApiContextInterface'
import { parseError } from '../lib/common'
import { useDeck } from './SoundDeck'

export interface JingleBoardProps {
  // false: folded away until asked for (tournament queue dashboard)
  open?: boolean
}

// Buttons for the sounds around the competition: the jingles of the event (walk-in, fanfare, anthem …) and, folded
// away, every other sound file of the sounds folder. One sound at a time: a jingle cannot start while a track or
// the music of a team is playing (a slip of the finger must not cut a freestyle).
export function JingleBoard ({ open = true }: JingleBoardProps) {
  const { getSoundLibrary } = useContext(ApiContext)
  const { enqueueSnackbar } = useSnackbar()
  const deck = useDeck()
  const [library, setLibrary] = useState(null as SoundLibrary | null)

  async function load () {
    try {
      setLibrary(await getSoundLibrary())
    } catch (err) {
      console.error(err)
    }
  }
  useEffect(() => {
    load()
  }, [])
  useInterval(load, 30000)

  const { item, status } = deck.state
  const busy = !!item && item.kind !== 'jingle' && status !== 'paused'

  async function toggle (sound: SoundFile) {
    if (item?.key === sound.file) {
      deck.stop()
      return
    }
    try {
      await deck.play({ key: sound.file, kind: 'jingle', title: sound.name, file: sound.file, timed: false })
    } catch (err) {
      enqueueSnackbar(`Ton konnte nicht abgespielt werden: ${parseError(err)}`, { variant: 'error' })
    }
  }

  function pad (sound: SoundFile, large: boolean) {
    const playing = item?.key === sound.file
    return (
      <Button
        key={sound.file}
        variant={playing ? 'contained' : 'outlined'}
        color={playing ? 'success' : 'primary'}
        size={large ? 'large' : 'small'}
        startIcon={playing ? <StopIcon /> : <PlayArrowIcon />}
        disabled={busy}
        onClick={() => toggle(sound)}
        sx={{ textTransform: 'none', justifyContent: 'flex-start', textAlign: 'left', minHeight: large ? '56px' : undefined }}
      >
        {sound.name}
      </Button>
    )
  }

  if (!library || (library.jingles.length === 0 && library.folders.length === 0)) return null
  const box = { p: 2, border: '1px dashed grey', borderRadius: 1, marginBottom: '10px' }

  const board = (
    <>
      {library.jingles.length > 0
        ? (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 1 }}>
          {library.jingles.map((sound) => pad(sound, true))}
        </Box>
          )
        : (
        <Typography variant="body2" color="text.secondary">
          Noch keine eigenen Jingles. Unter «Musik der Teams und Jingles» lassen sich welche hochladen.
        </Typography>
          )}
      {busy && (
        <Typography variant="body2" color="warning.main" sx={{ mt: 1 }}>
          Jingles sind gesperrt, solange ein Track oder eine Musik läuft.
        </Typography>
      )}
      {library.folders.length > 0 && (
        <Box sx={{ mt: 1.5 }}>
          {library.folders.map((folder) => (
            <Accordion key={folder.name} disableGutters variant="outlined" TransitionProps={{ unmountOnExit: true }} sx={{ background: 'transparent' }}>
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Typography>
                  {folder.name || 'Ton-Ordner'} <span style={{ opacity: 0.6 }}>({folder.files.length})</span>
                </Typography>
              </AccordionSummary>
              <AccordionDetails>
                <Stack direction="row" flexWrap="wrap" gap={1}>
                  {folder.files.map((sound) => pad(sound, false))}
                </Stack>
              </AccordionDetails>
            </Accordion>
          ))}
        </Box>
      )}
    </>
  )

  if (open) {
    return (
      <Box component="div" sx={box}>
        <h2 style={{ marginTop: 0 }}>Jingles</h2>
        {board}
      </Box>
    )
  }
  return (
    <Accordion disableGutters variant="outlined" TransitionProps={{ unmountOnExit: true }} sx={{ background: 'transparent', border: '1px dashed grey', borderRadius: 1, marginBottom: '10px', '&:before': { display: 'none' } }}>
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <h2 style={{ margin: 0 }}>Jingles</h2>
      </AccordionSummary>
      <AccordionDetails>{board}</AccordionDetails>
    </Accordion>
  )
}
