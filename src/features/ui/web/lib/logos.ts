// Which logo shows inside each agent's marble.
//
// Real brand logos should come from each company's own press or brand kit. Put the files in
// public/logos/ and list them below (key → path); until a key is listed, the marble shows a
// clean initials badge in the agent's colour instead.
import { REGISTRATIONS } from './bernard'

/** Logo key → file in public/logos (see public/logos/SOURCE.md). Keys not listed show initials. */
export const LOGO_FILES: Record<string, string> = {
  claude: '/logos/claude.svg',
  gemini: '/logos/googlegemini.svg',
  ollama: '/logos/ollama.svg',
}

/** The logo slot an agent uses: by provider, and by model for custom APIs and local models. */
export function logoKeyFor(agentId: string): string {
  const reg = REGISTRATIONS[agentId]
  if (!reg) return agentId
  if (reg.provider === 'claude') return 'claude'
  if (reg.provider === 'codex') return 'codex'
  if (reg.provider === 'local-model') return 'ollama'
  return (reg.model ?? agentId).toLowerCase().replace(/[^a-z0-9]+/g, '-')
}

/** Short initials for the placeholder badge: "Claude Code" → "CC", "Gemini" → "G", "GPT" stays "GPT". */
export function initialsFor(name: string): string {
  if (/^[A-Z0-9]{2,4}$/.test(name)) return name
  const words = name.split(/[\s_]+/).filter(Boolean)
  if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase()
  return name.slice(0, 1).toUpperCase()
}
