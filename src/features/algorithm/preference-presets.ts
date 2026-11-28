import type { OrchestrationTradeoff, Preference } from '../../types.js'

const qualityByPreset: Record<Preference, number> = {
  quality: 80,
  balanced: 50,
  efficiency: 25,
  low_tokens: 0,
}

export function isPreferencePreset(value: unknown): value is Preference {
  return typeof value === 'string' && Object.hasOwn(qualityByPreset, value)
}

export function tradeoffForPreset(preset: Preference): OrchestrationTradeoff {
  const qualityPercent = qualityByPreset[preset]
  return { qualityPercent, tokenEfficiencyPercent: 100 - qualityPercent }
}
