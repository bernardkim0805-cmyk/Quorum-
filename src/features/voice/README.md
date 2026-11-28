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
