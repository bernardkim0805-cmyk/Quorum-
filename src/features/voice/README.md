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

Say “40% token efficient,” “sixty percent on the quality of the project,” or “60% quality and 40% token efficiency.” A single percentage sets the other share automatically. Give whole percentages from zero to 100. An inconsistent split needs clarification before planning.

For a task transcript, the VoiceOS host calls `planVoiceRequest` with the current request defaults, available agents, and existing algorithm. The adapter waits for a final transcript, then sends the exact split and matching preset to the planner. Show the returned split so the student can verify it. For a settings-only utterance, call `applyVoicePreferences` and save the returned preferences for the next task.

The percentages are planning weights. The token budget and parallel-agent limit remain independent controls.

For a confirmed VoiceOS task, call [`prepareVoiceWorkSession`](../environment/voice-session.ts) with the host's algorithm and dispatcher. A command such as “60% efficient” passes 60% token efficiency and 40% quality to the algorithm. Put the actual goal in `request.text` when VoiceOS provides it separately from the preference command. The returned session runs the algorithm's work items, agent assignments, and dependencies when the host calls `session.run()`.

State both weights, give a standalone weight, or lead with a settings cue such as “Set the split to 60% quality.” A task such as “Refactor until we hit 100% quality on the lint report” keeps its original text and existing weights.
