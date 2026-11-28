'use client'

import { useCallback, useEffect, useState } from 'react'
import type { Preference } from '../../../../types'

/** The signed-in account. Placeholder until accounts exist. */
export const ACCOUNT = {
  name: process.env.NEXT_PUBLIC_QUORUM_DESKTOP === '1' ? 'Local workspace' : 'Kenneth',
  email: process.env.NEXT_PUBLIC_QUORUM_DESKTOP === '1' ? 'Stored on this computer' : 'kenneth@example.com',
}

export type ThemeChoice = 'system' | 'light' | 'dark'

export interface Settings {
  theme: ThemeChoice
  /** Calm the scene even if the system doesn't ask for reduced motion. */
  reduceMotion: boolean
  /** Starting values for the request bar. */
  defaultPreference: Preference
  defaultMaxAgents: number
  /** Show a note when a project finishes while you're looking at another one. */
  notifyWhenDone: boolean
  /** Headmaster for new projects (agent id, or 'voiceos'). */
  defaultHeadmaster: string
  /** Check which AIs are really on this computer, instead of the sample agents. */
  detectAgents: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  reduceMotion: false,
  defaultPreference: 'balanced',
  defaultMaxAgents: 4,
  notifyWhenDone: true,
  defaultHeadmaster: process.env.NEXT_PUBLIC_QUORUM_DESKTOP === '1' ? 'quorum' : 'voiceos',
  detectAgents: true,
}

const KEY = 'quorum.settings.v1'

/** Settings live only in this browser (localStorage). Nothing here is secret. */
export function useSettings() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [systemDark, setSystemDark] = useState(false)

  // Read saved settings and the system theme after mount, so the server render stays stable.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(KEY)
      if (saved) setSettings({ ...DEFAULT_SETTINGS, ...(JSON.parse(saved) as Partial<Settings>) })
    } catch {
      // a damaged value just falls back to the defaults
    }
    const mq = matchMedia('(prefers-color-scheme: dark)')
    setSystemDark(mq.matches)
    const on = () => setSystemDark(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch }
      try {
        localStorage.setItem(KEY, JSON.stringify(next))
      } catch {
        // storage can be full or blocked; the setting still applies for this visit
      }
      return next
    })
  }, [])

  const dark = settings.theme === 'dark' || (settings.theme === 'system' && systemDark)

  // The whole palette follows <html data-theme>.
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  }, [dark])

  return { settings, update, dark }
}
