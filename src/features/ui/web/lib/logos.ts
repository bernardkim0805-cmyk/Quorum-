// Which logo shows inside each agent's marble.
//
// Real brand logos should come from each company's own press or brand kit. Put the files in
// public/logos/ and list them below (key → path); until a key is listed, the marble shows a
// clean initials badge in the agent's colour instead.
import { REGISTRATIONS } from './bernard'

/**
 * Logo key → file in public/logos (sources in public/logos/SOURCE.md). `tint` recolours a
 * single-colour icon to the brand's exact official hex; without it the file's own colours are kept.
 * Keys not listed show an initials badge.
 */
export const LOGO_FILES: Record<string, { src: string; tint?: string }> = {
  claude: { src: '/logos/claude.svg', tint: '#D97757' }, // Claude brand orange (claude.ai, via Simple Icons)
  ollama: { src: '/logos/ollama.svg', tint: '#000000' }, // Ollama black
  gemini: { src: '/logos/gemini-color.svg' }, // Gemini's own gradient
  codex: { src: '/logos/codex-color.svg' }, // Codex app mark
  voiceos: { src: '/logos/voiceos-icon.png' }, // VoiceOS app icon, from voiceos.com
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
