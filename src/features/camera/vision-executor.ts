export interface VisionExecutor {
  /** ID supplied by agent registration; demo adapters use explicit demo IDs. */
  id: string
  /** Only a trusted, free local adapter can waive the paid-call reservation. */
  billing?: 'local' | 'metered'
  analyze(input: { goal: string; history: string; frames: Array<{ timestamp: string; data: string }>; question?: { id: string; text: string; source: 'ui' | 'voiceos'; occurredAt: string } | null }, signal: AbortSignal): Promise<{
    text: string
    presentation?: { kind: 'unchanged' | 'update' | 'answer' | 'question' | 'artifact_request'; text: string; spokenSummary: string; uncertainty: string; memory: string; artifactBrief: string }
    usage: { inputTokens: number | null; outputTokens: number | null }
    cost: { usd: number | null; provenance: 'actual' | 'list_price_estimate' | 'unknown' | 'local'; pricingVersion?: string }
  }>
}
