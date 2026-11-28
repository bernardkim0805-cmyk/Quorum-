# Product

Desktop implementation status is in `desktop/README.md`. The original demo positioning below is historical: the native beta uses real typed API/local-model runs; VoiceOS capture, assessed Learning mode, and camera UI remain pending.

<!-- impeccable:product-schema 1 -->

## Platform

macOS desktop beta, plus a browser demo

## Users

Primary audience for now: hackathon judges watching a short live demo of Quorum, usually on a laptop mirrored to a projector in a bright room. They need to grasp what the tool does and why it is different within a minute.

The eventual end user is a student starting an assignment or project who wants the tedious setup done for them without losing the learning.

## Product Purpose

Quorum is a student tool built on VoiceOS. The student hovers the cursor over what they are stuck on and speaks a request (for example "help me build this assignment, but don't do the learning part for me"). Quorum splits the request into tasks, routes each task to the AI model best at it, and keeps the part the student is meant to learn locked until they can explain it.

Success for this surface: a judge watching the front page understands that one spoken request became several agents doing separate parts of the work, and that one part is waiting on the student.

## Positioning

You hover and speak; VoiceOS captures the cursor, the open file and the voice request, so there is no prompt writing. Claude and Gemini are the brains, VoiceOS is the nervous system.

## Operating Context

- Live hackathon demo: open an empty project, hover, say the request, watch agents spawn, see the ethics rules block a direct answer, and see the learn-gate quiz.
- Laptop plus projector in a bright room: contrast and type size must hold up from across the room.
- Desktop browser only. Mobile layouts are out of scope.

## Capabilities and Constraints

- Team lanes: Bernard (cursor/file capture, VoiceOS MCP, multi-API wrapper, ML efficiency checker), Sharvesh (work-division algorithm), Kenneth (all UI), Justin (env prompt, ethics rules), Mars (learn gate, camera input, pitch).
- The UI is built against typed contracts in `src/types.ts` and `src/features/ui/contracts.ts`. Other features are not built yet, so the UI runs on a mock orchestrator with sample data.
- Front page: one project with 3–5 agents. Agent data is loaded once and cached; the backend is too heavy to poll.
- Undecided: how the router defines "success"; the final agent data shape; a learn-gate field in the shared contract.

## Brand Commitments

- Name: Quorum.
- The user pinned the front page's look: clean, realistic glass marbles; no black background and no space scene; no floor shadows.

## Evidence on Hand

- Sample project only: a note-taking app built by four agents (Planner, Frontend, Backend, Tutor). It is synthetic demo data and must stay labelled as an example.
- No real users, testimonials, benchmarks or metrics exist. Do not invent any.

## Product Principles

1. One spoken request in, visible division of work out.
2. The student keeps the learning: the locked part is always findable.
3. Show the mechanism working, not a description of it.
4. Calm and legible from across a room beats dense detail.
