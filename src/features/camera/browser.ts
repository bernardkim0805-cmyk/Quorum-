import type { CameraFrame, CameraInputConnection } from './contracts.ts'

/** Browser acquisition only; the host owns preview rendering and cloud authorization. */
export function createBrowserCamera(video: HTMLVideoElement): CameraInputConnection {
  let stream: MediaStream | null = null
  let generation = 0
  const listeners = new Set<(frame: CameraFrame) => void>()
  return {
    async start() {
      if (stream) return
      const ticket = ++generation
      const acquired = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false })
      if (ticket !== generation) { acquired.getTracks().forEach(t => t.stop()); return }
      stream = acquired; video.srcObject = stream
      await video.play()
    },
    stop() { generation++; stream?.getTracks().forEach(t => t.stop()); stream = null; video.srcObject = null },
    async capture() {
      if (!stream || !video.videoWidth) throw new Error('Camera is off or not ready.')
      const canvas = document.createElement('canvas'), scale = Math.min(512 / video.videoWidth, 512 / video.videoHeight, 1)
      canvas.width = Math.round(video.videoWidth * scale); canvas.height = Math.round(video.videoHeight * scale)
      const ctx = canvas.getContext('2d')!; ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const frame = { id: crypto.randomUUID(), timestamp: new Date().toISOString(), previewUrl: canvas.toDataURL('image/jpeg', 0.7) }
      listeners.forEach(fn => fn(frame)); return frame
    },
    onFrame(fn) { listeners.add(fn); return () => { listeners.delete(fn) } },
  }
}
