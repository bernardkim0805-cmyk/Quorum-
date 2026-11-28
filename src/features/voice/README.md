# VoiceOS Feature

Owns voice capture and transcription input.

## Contract

Implement `VoiceOSConnection` from `contracts.ts`.

## Responsibilities

- Connect to and disconnect from VoiceOS.
- Emit partial and final transcripts.
- Report transcript confidence.
- Map finalized speech into a `UserRequest` in the integration layer.

Do not add React, DOM, or UI code to this folder.

## Spoken planning preferences

VoiceOS supplies `quality_percent` or `preference` on the Quorum tool call. For “60% efficient,” send `quality_percent: 40`. An explicit percentage takes priority over the preset. When neither field is supplied, keep the host's defaults.

The host records and displays the preset weights in the plan.

| Preset | Quality | Token efficiency |
|---|---:|---:|
| `quality` | 80% | 20% |
| `balanced` | 50% | 50% |
| `efficiency` | 25% | 75% |
| `low_tokens` | 0% | 100% |

The confirmed tool handler passes the instruction as `request.text`, sets `request.source` to `voice`, and forwards the fields as `Submission.toolSettings` to [`createQuorumHost`](../../integration/host.ts). The host calls its configured `OrchestrationAlgorithm` with the validated preferences and runs the returned work division through its session slot.

The percentages are planning weights. The token budget and parallel-agent limit remain independent controls.

Typed requests use the same host entry point with `request.source: 'text'`. “Set the split to 60% quality” updates settings. “Use 90% efficient caching” remains task text.
