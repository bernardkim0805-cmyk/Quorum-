import type { AgentContract, OrchestrationPreferences, UserRequest } from '../../types.js'
import type { OrchestrationAlgorithm } from '../algorithm/contracts.js'
import type { VoiceTranscript } from './contracts.js'

const numberWords: Readonly<Record<string, number | undefined>> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40,
  fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
}

const words = Object.keys(numberWords).join('|')
const weightPattern = new RegExp(
  `(?<![\\w.+-])(-?\\d+(?:\\.\\d+)?|(?:(?:minus|negative)\\s+)?(?:${words})(?:[ -](?:${words}))?)\\s*(?:%|percent\\b|per cent\\b)\\s*(?:(?:is\\s+)?(?:on|for|towards?)\\s+)?(?:the\\s+)?(?:project\\s+)?(quality|(?:token[ -])?efficien(?:cy|t))\\b`,
  'gi',
)

function readPercent(value: string): number {
  if (/^-?\d/.test(value)) return Number(value)
  const [first, second] = value.toLowerCase().split(/[ -]/)
  const firstValue = numberWords[first] ?? NaN
  if (!second) return firstValue
  if (first === 'one' && second === 'hundred') return 100
  const secondValue = numberWords[second] ?? NaN
  return firstValue >= 20 && firstValue < 100 && firstValue % 10 === 0 &&
    secondValue > 0 && secondValue < 10 ? firstValue + secondValue : NaN
}

export type VoicePreferenceResult =
  | { status: 'unchanged' | 'updated'; preferences: OrchestrationPreferences }
  | { status: 'invalid'; message: string }

export function applyVoicePreferences(
  transcript: VoiceTranscript,
  current: OrchestrationPreferences,
): VoicePreferenceResult {
  if (!transcript.isFinal) return { status: 'unchanged', preferences: current }

  const text = transcript.text.trim()
  const weights = [...text.matchAll(weightPattern)]
  const categories = new Set(weights.map(match => match[2].toLowerCase() === 'quality' ? 'quality' : 'efficiency'))
  const first = weights[0]
  const standaloneWeight = first?.index === 0 &&
    /^(?:of the project)?[.!?]*$/i.test(text.slice(first[0].length).trim())
  const settingsCue = /^(?:use|set|make it)\b/i.test(text) && first &&
    /^(?:(?:the\s+)?(?:quality|(?:token )?efficiency|split|balance|weights?|preferences?)\s+)*(?:(?:to|at)\s+)?$/i.test(
      text.slice(0, first.index).replace(/^(?:use|set|make it)\s*/i, ''),
    )
  const trailingWeight = first && first[2].toLowerCase() !== 'quality' &&
    /[,;]\s*$/.test(text.slice(0, first.index)) && /^[.!?]*$/.test(text.slice(first.index + first[0].length).trim())
  if (categories.size < 2 && !standaloneWeight && !settingsCue && !trailingWeight) {
    return { status: 'unchanged', preferences: current }
  }

  let qualityPercent: number | undefined
  for (const [, raw, category] of weights) {
    const percent = readPercent(raw)
    if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
      return { status: 'invalid', message: 'Use a whole percentage from 0 to 100.' }
    }
    const requestedQuality = category.toLowerCase() === 'quality' ? percent : 100 - percent
    if (qualityPercent !== undefined && qualityPercent !== requestedQuality) {
      return { status: 'invalid', message: 'Give a single split, such as 60% quality and 40% token efficiency.' }
    }
    qualityPercent = requestedQuality
  }

  if (qualityPercent === undefined) return { status: 'unchanged', preferences: current }
  return {
    status: 'updated',
    preferences: {
      ...current,
      preference: qualityPercent === 50 ? 'balanced' : qualityPercent > 50 ? 'quality' : 'efficiency',
      tradeoff: { qualityPercent, tokenEfficiencyPercent: 100 - qualityPercent },
    },
  }
}

export async function planVoiceRequest(
  transcript: VoiceTranscript,
  request: UserRequest,
  agents: AgentContract[],
  algorithm: OrchestrationAlgorithm,
  taskText = transcript.text,
) {
  if (!transcript.isFinal) return { status: 'waiting' } as const
  const result = applyVoicePreferences(transcript, request.preferences)
  if (result.status === 'invalid') return result

  const { preferences } = result
  const plan = await algorithm.createPlan(
    { ...request, source: 'voice', text: taskText, preferences },
    agents,
  )
  return {
    status: 'planned',
    preferences,
    plan: plan.tradeoff || !preferences.tradeoff ? plan : { ...plan, tradeoff: preferences.tradeoff },
  } as const
}
