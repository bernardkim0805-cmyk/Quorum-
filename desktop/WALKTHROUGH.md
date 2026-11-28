# Desktop changes: function and block walkthrough

Sharvesh's `pickModel.ts` and weight types are unchanged. The examples below are conceptual parallels, not extra implementations.

| Function or block | What changed and why | Python parallel | Racket parallel |
|---|---|---|---|
| `main.cjs` startup | Acquire a single-instance lock and start the app only after Electron is ready; an optional explicit profile supports isolated tests. | `if acquire_lock(): start()` | `(when (acquire-lock) (start))` |
| `availablePort` | Probe a loopback-only port; use a free port on collision. | Bind a temporary socket to port 0. | Create and close a temporary TCP listener. |
| `start`: runtime | Start the bundled server in a utility process with a fresh random session token and private user-data path; wait for readiness. | `subprocess.Popen(...); await ready()` | Start a subprocess and wait for its readiness event. |
| `start`: window | Create a sandboxed renderer without Node access; deny unexpected navigation, new windows, and permissions. | A constrained webview with explicit allowed operations. | A GUI view backed by a restricted message interface. |
| `start`: cookies/menu/downloads | Set an HTTP-only same-site session cookie; provide native app controls and a save dialog for downloads. | Set a private session and bind menu callbacks. | Bind menu callbacks to trusted actions. |
| Lifecycle handlers | Close the local child service when the app quits; focus the existing window on a second launch. | `finally: child.terminate()` | `(dynamic-wind setup work cleanup)` |
| `desktop-build.run` | Run fixed build commands with checked exit status and no shell interpolation. | `subprocess.run(args, check=True)` | Run an explicit subprocess argument list. |
| Build staging / `allowed` / `audit` | Recreate the owned staging directory, copy standalone/static/public assets, and reject private filenames before packaging. | `copytree(..., ignore=private); audit()` | Traverse a directory with an allow/deny predicate. |
| Icon block | Render the tracked vector mark to an installer icon; no remote raster assets are fetched. | Render an SVG into a PNG. | Render vector drawing instructions into a bitmap. |
| `authorizedDesktopRequest` | Check the app cookie using byte-safe constant-time comparison; reject foreign origins and missing runtime configuration. | `hmac.compare_digest(actual, expected)` | Compare equal-length byte strings through a constant-time primitive. |
| Desktop API `GET` | Return public connection metadata only after session validation. | `return public_connections()` | `(map public-connection records)` |
| Desktop API `POST` | Bound the input body; dispatch a small fixed action set; return safe local errors without provider bodies. | Validate then dispatch on `action`. | `(case action ...)` |
| `dataDirectory` / `connections` | Resolve only the trusted app-data directory and load this user's saved settings; no client-supplied filesystem path is used. | `Path(app_data) / 'connections.json'` | `(build-path app-data "connections.json")` |
| `publicConnection` / `listConnections` | Select non-secret fields so API responses cannot include stored credentials. | `{k: row[k] for k in public_fields}` | Construct a hash from permitted fields only. |
| `connect` | Validate supported mode/model/consent, verify local model metadata without inference, and atomically replace a private connection file. | Write mode 0600 to a temporary file, then `os.replace`. | Write to a temporary file and atomically rename it. |
| `dispatchFor` | Resolve the selected user's connection and call only its local/provider adapter. Propagate aborts, output caps, and nullable provider usage. | `await adapter.call(request)` | Invoke the selected adapter through its contract. |
| `prepare` | Validate the request, collect connected candidates, map preferences, create isolated run state, and call the existing planning API. Return a preview without executing work. | `prepared = await prepare_task(...)` | `(prepare-task request candidates)` |
| `cancelRun` | Abort the specific run; no new model call or automatic provider switch occurs. | `controller.cancel()` | Signal the run's cancellation event. |
| `executeRun` | Consume the prepared handle after approval; stream events and the final result, save the private receipt, and release run state. | An async generator with `finally` cleanup. | A producer channel with guaranteed cleanup. |
| `desktopRequest` | Send same-origin JSON actions and convert safe error responses into UI errors. | `response.raise_for_status()` | Check the response before decoding it. |
| `applyConnection` / `loadDesktopConnections` | Replace sample identities with public real connection metadata; unmeasured quality starts at a prior with zero samples. | Update a dictionary keyed by agent ID. | `(hash-set! directory agent-id record)` |
| `connectDesktop` | Submit the user's explicit configuration and update the UI only after saving succeeds. | `record = await save(); update(record)` | Save, then update the visible registry. |
| `startDesktopRun`: prepare | Create a real run handle, request a plan, and update the view. Keep the original token estimates for later display. | `await prepare(); view.plan(...)` | Send a plan through the view interface. |
| `startDesktopRun`: approve/stream | Wait for planning, explicitly execute, decode complete NDJSON lines across chunks, and map progress/final results into the view. | Buffer chunks until `\n`, then `json.loads`. | Buffer a port until a complete JSON line is available. |
| Engine `newRunContext` / `prepareTask` / `runPlan` | Carry a validated per-run parallelism setting into the existing group-size choice; the environment default remains available. No ranking or wave rule is changed. | `limit = run.limit or default_limit` | `(or run-limit default-limit)` |

## UI changes (comparable UI pseudocode)

| Component/block | Behavior | UI pseudocode |
|---|---|---|
| `QuorumApp` initialization | Desktop opens an empty workspace; browser preview keeps examples. | `desktop ? emptyWorkspace : examples` |
| Request callback and run map | Desktop requests use real server runs; web demo requests retain the existing mock path. | `runs[id] = desktop ? realRun(request) : mockRun(request)` |
| Detection/loading effects | Scan installed tools without invoking them; load saved public connections separately. A discovered tool is not silently registered for execution. | `scanReadOnly(); loadSavedConnections()` |
| Connection callback / `ConnectPanel.submit` | Await private configuration saving, require a model ID/API consent, clear a submitted key, and show success only after persistence. | `if valid && consent: await connect(); clearPassword()` |
| Connection mode/model fields | Desktop offers implemented API/local execution; unavailable CLI execution is explained. | `show supportedModes; collect exactModelId` |
| Result panel and stop control | Stop the active run; show text as escaped content; save a user-selected Markdown deliverable. | `onStop -> abort; onSave -> download(text)` |
| Approval/export controls | Desktop offers supported text formats and provider-dependent cost wording; it does not promise a zero bill or unsupported PDF/Word renderer. | `formats = implementedFormats; cost = unknownWhenUnmeasured` |
| Sidebar / account / headmaster | Replace sample account/headmaster claims, hide the placeholder date, and explain unavailable file capture. | `workspaceLabel = 'Local workspace'; headmaster = 'Quorum'` |
| Request preferences | Display the actual desktop quality/cost split, with zero speed weight; pass parallelism to the run. | `show exactWeights; send selectedLimit` |
| Fonts / standalone config | Use local system fonts and trace production server dependencies so the app works without a CDN or external Node installation. | `bundle runtime + graphics; use systemFont` |

## Tests and release artifacts

The desktop backend test exercises authentication, private key exclusion, file permissions, planning-only behavior, approved execution, cancellation, and single-use plans with injected local responses. Python parallel: temporary fixtures plus `unittest` assertions. Racket parallel: temporary directories, RackUnit checks, and `dynamic-wind` cleanup.

The added engine regression measures concurrent adapter calls with a per-run limit of one; it does not redefine the routing algorithm. The packaged smoke script launches the actual `.app` with a temporary profile, waits for its canvas, opens connection controls, rejects renderer errors, verifies API authorization, and closes the app. UI pseudocode: `launch -> wait -> inspect -> screenshot -> close`.

Installer outputs and test screenshots stay ignored under `release/` and `desktop/.stage/`. Public source includes no user keys, local profiles, captured content, Python environments, or learned artifacts.

## Desktop session fix (0.1.1)

`start` now passes the native window’s exact loopback origin into its child service as `QUORUM_DESKTOP_ORIGIN`, alongside the existing private token. Python parallel: `env["QUORUM_DESKTOP_ORIGIN"] = origin`. Racket parallel: `(environment-variables-set! env #"QUORUM_DESKTOP_ORIGIN" (string->bytes/utf-8 origin))`.

`authorizedDesktopRequest` uses that trusted launch value when checking an Origin header because Next can normalize its internal request URL to `localhost`. It still requires the timing-safe cookie match, and rejects other hosts and ports. Python parallel: `expected = os.environ.get("QUORUM_DESKTOP_ORIGIN", request.origin)` followed by `origin == expected`. Racket parallel: `(equal? origin (or configured-origin request-origin))`. No client-supplied header determines the allowed origin.

The authentication regression tests cover normalized URLs and wrong hosts/ports. The packaged smoke test now checks successful authenticated GET and an authenticated unsupported POST (400) as well as unauthenticated rejection (403). UI pseudocode: `open app -> GET succeeds -> POST reaches handler -> foreign session rejected`. The earlier smoke test checked only unauthenticated rejection and could miss this failure.
