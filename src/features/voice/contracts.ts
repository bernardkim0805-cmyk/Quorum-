export interface VoiceTranscript {
  text: string
  isFinal: boolean
  confidence: number
}

export interface VoiceOSConnection {
  connect(): Promise<void>
  disconnect(): void
  onTranscript(listener: (transcript: VoiceTranscript) => void): () => void
}
