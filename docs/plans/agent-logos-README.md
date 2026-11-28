# Agent names and logos: how the UI gets them

**For:** the UI owner (`feature/ui`).
**From:** agent registration (branch `bernard/claude`, `src/features/agents/`).
**Status:** built and tested on `bernard/claude`. Nothing in `feature/ui` changes until you adopt it.

## What changes for the UI

Today the UI hardcodes which AI runs each agent (`AGENT_MODELS` in `web/lib/mock.ts`) and would need bundled logos for Claude, Gemini, and so on. Instead:

- When someone registers an agent, they can give it a **display name** ("Gemini", "My Claude") and **upload a logo**. Both are optional.
- Quorum validates the logo, stores it locally, and returns it to the UI through the **agent directory**.
- The UI caches each logo by its **content hash**, so it's sent once and never goes stale.

No AI brand logos ship in Quorum or the UI. Any AI works, including ones we've never heard of.

## The agent directory

`buildAgentDirectory(store, logos, knownLogos?)` in `src/features/agents/agent-directory.ts` returns one entry per registered agent:

```ts
interface AgentDirectoryEntry {
  agentId: string
  displayName: string        // the user's name, or the provider's default ("Gemini", "Claude Code")
  provider: 'claude' | 'codex' | 'gemini' | 'local-model' | 'custom-api'
  mode: 'cli-subscription' | 'cli-free' | 'api-key' | 'local-model'
  logo?: {
    sha256: string           // cache key
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/svg+xml'
    dataUrl: string          // "" when you said you already have this sha256
  }
}
```

Use `displayName` for the marble label instead of `AGENT_MODELS`. `agentId` matches `WorkItem.assignedAgentId`, so plan items map to their agent's logo.

## Caching rules

1. Keep a cache keyed by `logo.sha256`, for example in IndexedDB or memory. An entry for a given hash never changes, so it never needs refreshing.
2. When you ask for the directory, pass the hashes you already have as `knownLogos`. Those entries come back with an empty `dataUrl`, so images aren't re-sent.
3. A new or changed logo has a new hash, so it always arrives. Drop cached hashes no longer used by any agent.
4. This fits your "load once, don't poll" rule: fetch the directory on start and after the user registers or edits an agent.

## Rendering rules (security)

- **Render logos only with `<img src={dataUrl}>`**, or as a texture loaded from that URL. Never inline SVG markup into the page or use `dangerouslySetInnerHTML`. Quorum rejects SVGs with scripts or external links, and `<img>` is the second safety layer.
- **No logo?** Show initials from `initialsFor(displayName)` ("Gemini" → "G", "My Claude" → "MC") on the agent's tint.
- Show the user's `displayName` as given. Don't add "official" styling: it's their label, not a verified brand.

## Uploading and changing logos

- **At registration:** the registration flow calls `describeAgent()` (part of `RegistrationIO`). The UI implements it as an optional "Name and logo" step and returns `{ displayName?, logo?: Uint8Array }`.
- **A rejected logo doesn't block registration:** the agent is saved without it, and the result carries `logoError: { code, message }`, for example `too_large` or `unsafe_svg`. Show the message and let the user try another file.
- **Later:** `updateAgentIdentity(store, logos, agentId, { displayName?, logo? })` changes either; pass `null` to remove.

## Accepted logos

| Rule | Value |
|---|---|
| Formats | PNG, JPEG, WebP, SVG (checked from file contents, not the name) |
| Size | 256 KB maximum |
| SVG | Rejected if it has scripts, event handlers, `javascript:` links, external images or styles, `foreignObject`, or a DOCTYPE |
| Storage | `.local/agents/logos/<sha256>.<ext>`, owner-only permissions; damaged files are detected and ignored |

## Questions for you

1. Does a data URL work for the marble textures in react-three-fiber, or do you prefer raw bytes?
2. Where should the "Name and logo" step appear in your registration flow?
3. Is 256 KB the right limit for what you render?
