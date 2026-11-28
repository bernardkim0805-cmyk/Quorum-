import { timingSafeEqual } from 'node:crypto'

export function authorizedDesktopRequest(request: Request) {
  const expected = process.env.QUORUM_DESKTOP_TOKEN
  const actual = request.headers.get('cookie')?.split(';').map((s) => s.trim()).find((s) => s.startsWith('quorum-desktop='))?.slice('quorum-desktop='.length)
  if (!expected || !actual || Buffer.byteLength(actual) !== Buffer.byteLength(expected)) return false
  const origin = request.headers.get('origin')
  // Next's standalone server can normalize request.url to localhost. The
  // native launcher owns the actual loopback origin, including its port.
  const expectedOrigin = process.env.QUORUM_DESKTOP_ORIGIN ?? new URL(request.url).origin
  if (origin && origin !== expectedOrigin) return false
  return timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
}
