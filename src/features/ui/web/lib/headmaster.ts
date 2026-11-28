// The headmaster: the conversational entry point that interprets the request, relays plans and
// questions, and reports results. Quorum itself does the orchestration (main README section 1).
// Chosen per project; VoiceOS is the default.
import { CONNECTION_PROBLEMS, REGISTERED, REGISTRATIONS, displayName } from './bernard'
import { colourFor } from './galaxy'
import { initialsFor, logoKeyFor } from './logos'

export const VOICEOS_ID = 'voiceos'
const VOICEOS_COLOUR = '#6B8FB0'

export interface Headmaster {
  id: string
  name: string
  colour: string
  isVoiceOS: boolean
  /** Logo badge inside the hub marble; VoiceOS keeps its rainbow ribbon. */
  logo: { key: string; initials: string; colour: string } | null
}

export function headmasterFor(id: string): Headmaster {
  if (process.env.NEXT_PUBLIC_QUORUM_DESKTOP === '1') return { id: 'quorum', name: 'Quorum', colour: VOICEOS_COLOUR, isVoiceOS: false, logo: { key: '', initials: 'Q', colour: VOICEOS_COLOUR } }
  const reg = REGISTRATIONS[id]
  if (id === VOICEOS_ID || !reg) return { id: VOICEOS_ID, name: 'VoiceOS', colour: VOICEOS_COLOUR, isVoiceOS: true, logo: null }
  const name = displayName(reg)
  const colour = colourFor(id)[1]
  return { id, name, colour, isVoiceOS: false, logo: { key: logoKeyFor(id), initials: initialsFor(name), colour } }
}

/**
 * Who can be headmaster: VoiceOS, plus connected agents. Main's README notes an agent also needs an
 * adapter with conversational and tool support; until registration reports that, every connected agent is offered.
 */
export function headmasterOptions(): Array<{ id: string; name: string; available: boolean }> {
  if (process.env.NEXT_PUBLIC_QUORUM_DESKTOP === '1') return [{ id: 'quorum', name: 'Quorum', available: true }]
  return [
    { id: VOICEOS_ID, name: 'VoiceOS', available: true },
    ...REGISTERED.map((a) => ({ id: a.agentId, name: displayName(a), available: !CONNECTION_PROBLEMS.has(a.agentId) })),
  ]
}
