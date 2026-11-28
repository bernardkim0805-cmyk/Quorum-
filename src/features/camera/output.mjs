/** Shared presentation contract; working memory is kept out of the visible feed. */
export const OUTPUT_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: {
    kind: { type: 'string', enum: ['unchanged', 'update', 'answer', 'question', 'artifact_request'] },
    text: { type: 'string', maxLength: 1400 },
    spokenSummary: { type: 'string', maxLength: 320 },
    uncertainty: { type: 'string', maxLength: 400 },
    memory: { type: 'string', maxLength: 2000 },
    artifactBrief: { type: 'string', maxLength: 2000 },
  },
  required: ['kind', 'text', 'spokenSummary', 'uncertainty', 'memory', 'artifactBrief'],
}
export function normalizeOutput(raw) {
  if (!raw || !OUTPUT_SCHEMA.properties.kind.enum.includes(raw.kind)) throw Error('invalid_presentation')
  const result = { kind: raw.kind }
  for (const [key, max] of [['text',1400],['spokenSummary',320],['uncertainty',400],['memory',2000],['artifactBrief',2000]]) {
    if (typeof raw[key] !== 'string' || raw[key].length > max) throw Error('invalid_presentation')
    result[key] = raw[key].trim()
  }
  return result
}

/** Clear affects only visible output. A pre-clear in-flight result stays hidden. */
export function createOutputGate() {
  let epoch = 0
  const seen = []
  return {
    epoch: () => epoch,
    clear() { epoch++ },
    accept(result, resultEpoch = epoch) {
      if (resultEpoch !== epoch || result.stale) return false
      const p = result.presentation
      if (p?.kind === 'unchanged' || !(p?.text || result.observations)?.trim()) return false
      const signature = result.questionId ? 'question:' + result.questionId : (p?.text || result.observations).trim().toLowerCase().replace(/\s+/g, ' ')
      if (seen.includes(signature)) return false
      seen.push(signature); if (seen.length > 20) seen.shift()
      return true
    },
    reset() { epoch++; seen.length = 0 },
  }
}

/** Safe MCP tool-result projection: no raw frames, credentials or internal memory. */
export function toVoiceOSResult(result) {
  return {
    requestId: result.questionId ?? null, timestamp: result.occurredAt,
    summary: result.presentation?.spokenSummary || result.presentation?.text || result.observations,
    displayText: result.presentation?.text || result.observations,
    destination: result.presentation?.kind === 'artifact_request' ? 'quorum_workspace' : 'voiceos_reply',
    artifactBrief: result.artifactRequest?.brief ?? null,
    uncertainty: result.presentation?.uncertainty || '',
  }
}
