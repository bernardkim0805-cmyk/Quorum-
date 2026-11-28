# Codex and Claude worktrees

Both branches start from the same planning commit on `bernard/work`. Each agent edits a different checkout. Git history and branch references are shared; working files, dependencies, build output, and local environment files are separate.

| Agent | Branch | Checkout |
|---|---|---|
| Codex | `bernard/codex` | `/Users/admin/Documents/GitHub/Quorum-` |
| Claude | `bernard/claude` | `/Users/admin/Documents/GitHub/Quorum-claude` |

Open Claude in its checkout and keep Codex in its checkout. Do not point both agents at the same directory or switch an agent's branch while it is working. Creating these worktrees does not start a Claude session.

## Suggested initial ownership

- Codex: private connection configuration design, runtime validation plan, and HTTP/MCP adapter boundaries in `config/`, `docs/plans/api-connections.md`, and a future `src/features/connections/`.
- Claude: identify the exact VoiceOS API/MCP, map supported cursor/file operations, and propose capture contracts in `docs/plans/voiceos-capture.md` and a future `src/features/capture/`.
- Later: efficiency telemetry and baseline design with the orchestration owner, followed by the ML checker.

These are suggested assignments. The current task remains preparation; implementation requires the next task instruction. Agree on exported types and capture/connection integration before either agent builds against them. Coordinate changes to `src/types.ts`, existing contracts, `package.json`, and the lockfile; feature branches can still conflict when they edit the same shared file.

## Private environments

Each checkout uses its own ignored `.env.local` and `.local/connections.json`. The Claude checkout starts with empty credentials and an empty connections list. Actual secrets are not copied between worktrees. Configure each environment locally when needed. Dependencies must also be installed separately with `npm ci` in the checkout that needs them.

Gitignore prevents ordinary commits of these local files; worktrees are not an OS security boundary between processes running as the same user.

## Handoff and integration

Shared-file coordination recorded 2026-11-28: Claude's branch at `0d8013b` adds `@types/node` and an npm `test` script in `package.json`, matching dependency entries in `package-lock.json`, and `compilerOptions.types: ["node"]` in `tsconfig.json`. Codex's overlapping edit is the `download` script, which includes the Python learner and reference documents while excluding private/generated files. Preserve both scripts, Claude's Node types dependency and lock entries, and the explicit TypeScript Node types setting when integrating. Codex has not imported these changes or changed Claude's checkout. Claude's test script requires its `test/*.test.ts` files, so do not copy only that script into the Codex checkout and claim the tests are integrated.

1. Each agent checks its current directory and branch using `pwd` and `git status --short --branch` before edits.
2. Keep each change scoped to the agreed feature and commit only reviewed source, templates, and plans.
3. Once both agents are idle, use a checkout on `bernard/work` to merge the completed feature branches, resolve any shared-file conflicts, and run the checks there.
4. Push branches or open pull requests when requested. Local worktrees do not automatically publish their branches.

Useful inspection commands:

```bash
git worktree list
git log --oneline --all --decorate -8
```
