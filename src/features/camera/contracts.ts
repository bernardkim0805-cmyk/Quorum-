export interface CameraFrame {
  id: string
  timestamp: string
  previewUrl?: string
}

export interface CameraInputConnection {
  start(): Promise<void>
  stop(): void
  capture(): Promise<CameraFrame>
  onFrame(listener: (frame: CameraFrame) => void): () => void
}
