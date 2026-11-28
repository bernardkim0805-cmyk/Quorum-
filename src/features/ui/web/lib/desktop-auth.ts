import { timingSafeEqual } from 'node:crypto'

export function authorizedDesktopRequest(request: Request) {
  const expected = process.env.QUORUM_DESKTOP_TOKEN
  const actual = request.headers.get('cookie')?.split(';').map((s) => s.trim()).find((s) => s.startsWith('quorum-desktop='))?.slice('quorum-desktop='.length)
  if (!expected || !actual || Buffer.byteLength(actual) !== Buffer.byteLength(expected)) return false
  const origin = request.headers.get('origin')
  if (origin && origin !== new URL(request.url).origin) return false
  return timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
}
