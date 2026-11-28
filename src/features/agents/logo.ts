/**
 * Agent logos supplied by the user at registration. Quorum ships no AI brand
 * logos: the user provides one, Quorum validates and stores it locally, and the
 * UI caches it by content hash.
 */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'

export const LOGO_MAX_BYTES = 256 * 1024

export type LogoMimeType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/svg+xml'

const EXTENSIONS: Record<LogoMimeType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
}

/** Stored in the registration record. The image itself lives in the logo store. */
export interface LogoRef {
  /** Hex SHA-256 of the image bytes; also the UI cache key. */
  sha256: string
  mimeType: LogoMimeType
  byteCount: number
}

export type LogoErrorCode = 'empty' | 'too_large' | 'unsupported_type' | 'unsafe_svg' | 'not_found'

export class LogoError extends Error {
  readonly code: LogoErrorCode
  constructor(code: LogoErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

/** Identifies the image type from its bytes; file names and declared types are ignored. */
export function detectLogoType(bytes: Uint8Array): LogoMimeType {
  if (bytes.length === 0) throw new LogoError('empty', 'The logo file is empty.')
  if (bytes.length > LOGO_MAX_BYTES) throw new LogoError('too_large', `Logos must be ${LOGO_MAX_BYTES / 1024} KB or smaller.`)
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b)
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp'
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 1024)).replace(/^﻿/, '').trimStart()
  if (/^(?:<\?xml|<!--|<!DOCTYPE|<svg[\s>])/i.test(head) && /<svg[\s>]/i.test(head)) {
    assertSafeSvg(new TextDecoder().decode(bytes))
    return 'image/svg+xml'
  }
  throw new LogoError('unsupported_type', 'Use a PNG, JPEG, WebP, or SVG logo.')
}

/**
 * Rejects SVGs that could run code or load external content. Rejected, not
 * cleaned: a modified logo could look wrong without the user knowing.
 * The UI must still render logos only through <img>, never inline.
 */
export function assertSafeSvg(svg: string): void {
  const unsafe = [
    /<script[\s>]/i,
    /<foreignObject[\s>]/i,
    /<!ENTITY/i,
    /<!DOCTYPE/i,
    /\son[a-z]+\s*=/i,
    /javascript:/i,
    /(?:xlink:)?href\s*=\s*["']\s*(?!#|data:image\/(?:png|jpeg|webp);)/i,
    /url\(\s*["']?\s*(?!#)/i,
    /@import/i,
  ]
  if (unsafe.some((pattern) => pattern.test(svg))) {
    throw new LogoError('unsafe_svg', 'This SVG contains scripts or external links. Export a plain SVG or use a PNG.')
  }
}

export function logoRefFor(bytes: Uint8Array): LogoRef {
  const mimeType = detectLogoType(bytes)
  return { sha256: createHash('sha256').update(bytes).digest('hex'), mimeType, byteCount: bytes.length }
}

export function isLogoRef(value: unknown): value is LogoRef {
  const r = value as Record<string, unknown>
  return (
    !!r &&
    typeof r === 'object' &&
    typeof r.sha256 === 'string' &&
    /^[0-9a-f]{64}$/.test(r.sha256) &&
    typeof r.mimeType === 'string' &&
    r.mimeType in EXTENSIONS &&
    Number.isSafeInteger(r.byteCount) &&
    (r.byteCount as number) > 0 &&
    (r.byteCount as number) <= LOGO_MAX_BYTES
  )
}

/** Content-addressed local storage (default .local/agents/logos). Saving the same image twice is a no-op. */
export class LogoStore {
  private readonly dir: string

  constructor(dir: string) {
    this.dir = dir
  }

  async save(bytes: Uint8Array): Promise<LogoRef> {
    const ref = logoRefFor(bytes)
    const path = this.pathFor(ref)
    try {
      await readFile(path)
      return ref
    } catch {
      // not stored yet
    }
    await mkdir(this.dir, { recursive: true, mode: 0o700 })
    const temp = `${path}.${randomUUID()}.tmp`
    try {
      const handle = await open(temp, 'wx', 0o600)
      try {
        await handle.writeFile(bytes)
        await handle.sync()
      } finally {
        await handle.close()
      }
      await rename(temp, path)
    } catch (error) {
      await rm(temp, { force: true })
      throw error
    }
    return ref
  }

  /** Returns the bytes only if they still match the reference. */
  async load(ref: LogoRef): Promise<Uint8Array> {
    if (!isLogoRef(ref)) throw new LogoError('not_found', 'Invalid logo reference.')
    let bytes: Uint8Array
    try {
      bytes = new Uint8Array(await readFile(this.pathFor(ref)))
    } catch {
      throw new LogoError('not_found', 'The logo file is missing.')
    }
    if (createHash('sha256').update(bytes).digest('hex') !== ref.sha256) {
      throw new LogoError('not_found', 'The logo file was changed or damaged.')
    }
    return bytes
  }

  async dataUrl(ref: LogoRef): Promise<string> {
    const bytes = await this.load(ref)
    return `data:${ref.mimeType};base64,${Buffer.from(bytes).toString('base64')}`
  }

  private pathFor(ref: LogoRef): string {
    return join(this.dir, `${ref.sha256}.${EXTENSIONS[ref.mimeType]}`)
  }
}
