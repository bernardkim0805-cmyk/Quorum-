# Quorum Desktop beta

The Apple Silicon Mac build packages the existing UI and a private local Node service into one application. Users do not install Node, npm, Python, or this repository to launch the app. They bring their own supported API credentials or an installed local Ollama model. No team's API key is bundled.

## Install and use

[Download the DMG or ZIP and checksums](https://github.com/bernardkim0805-cmyk/Quorum-/releases/tag/desktop-v0.1.1-beta). This build supports Apple Silicon Macs.

1. Open `Quorum-0.1.1-arm64.dmg` and drag Quorum into Applications.
2. Open Quorum and choose **Connect an AI**.
3. For API access, enter your own key and the provider's exact model ID, then acknowledge usage. For local access, choose a model already installed in Ollama. Connecting never downloads a model or sends an inference test.
4. Launch a typed request. Planning can consume tokens. Review the resulting plan and approve execution.
5. Follow live progress, stop a run if needed, then view and save the result as Markdown.

This build is unsigned and not Apple-notarized. macOS may require explicit approval to open it. The ZIP contains the same `.app` as the DMG.

## What works

Version 0.1.1 fixes native connection requests being rejected when the production server normalizes its internal URL. The launch origin remains explicit and authenticated.

- Real OpenAI, Anthropic, Gemini, and local Ollama text execution through user-owned connections.
- Sharvesh's unchanged selection formula, quality bars, dependency waves, retries, and checks; approved runs use isolated connection snapshots.
- Real planning, a separate approval boundary, cancellation, and streamed progress/results. Per-request parallelism reaches the existing engine runner.
- Native window/menu, read-only installed-tool discovery, local settings, private connection storage, and Markdown result downloads.
- Complete runtime inside the installer: no development server or terminal required.

API pricing is provider-dependent; the UI does not invent a zero-cost bill or guarantee the estimate is a spending cap. Model outputs are bounded to 4,096 output tokens per adapter call. API keys are saved in a private mode-0600 file under the OS application-data directory, not in Git or browser localStorage. This is private file storage, not an OS-keychain encryption claim.

Outputs and receipts are stored privately under the app's `runs/` directory. The beta does not yet restore a complete project editor/history after restart; save deliverables you want to keep working with. **Help → Open local data** exposes the local files to their owner.

## Remaining features

CLI tools can be detected, but executing subscription CLI agents is not connected in this build. VoiceOS/MCP setup, camera UI, file capture, assessed Learning mode, shared-document editing, PDF/Word export, and automatic ML activation remain separate integrations. Desktop requests run as text-only workspace work; they do not pretend to have passed a quiz or read an attached file. Library code and Mars's camera harness remain available in source.

The browser-only preview retains labeled example data. The packaged desktop build starts with an empty workspace and sends new requests to the real backend. No simulated completion is presented as a real desktop result.

## Build from source

On an Apple Silicon Mac:

```bash
npm run desktop:setup
npm run desktop:package
```

Output: `release/Quorum-0.1.1-arm64.dmg`, `release/Quorum-0.1.1-arm64.zip`, and `release/mac-arm64/Quorum.app`.

`desktop:build` emits the engine's JavaScript, builds Next.js in standalone mode, copies its traced runtime/public assets, generates the icon from the tracked SVG, and rejects private state during staging. `electron-builder` packages only the native entry point and that staged runtime. `.env`, `.local`, API configuration, datasets, Python environments, source checkouts, and personal application data are not installer inputs.

`npm run desktop:dev` launches the already staged runtime. It does not run an unbuilt development server. The build uses system fonts and bundled graphics without runtime CDN/font requests.

## Verification

```bash
npm run check
npm test
npm run test:camera
MOCK_AI=true RUN_REAL=false npm --prefix engine run test:offline
node scripts/desktop-smoke.mjs release/mac-arm64/Quorum.app/Contents/MacOS/Quorum
```

The packaged-app smoke test uses a temporary profile, waits for the 3D canvas, opens connection setup, checks renderer errors, and verifies that requests without the app session are rejected. Backend tests inject local-model responses to verify real prepare/approve/execute behavior without paid calls. Real provider credentials and physical-camera accuracy are not exercised by those tests.

See [WALKTHROUGH.md](WALKTHROUGH.md) for the changed functions and Python/Racket parallels.
