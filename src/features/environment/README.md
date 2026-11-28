# VoiceOS environment and academic integrity

VoiceOS supplies the same workspace rules to each agent. The host adds the assigned slice and the authorized context from the hover selection, voice transcript, and completed dependencies.

1. Classify each task slice as setup, learning, or unclassified using the assignment requirements. For example, creating a permitted folder scaffold can be setup while implementing the algorithm being assessed is learning.
2. Set AI permission for each slice from the assignment rules. Use `restricted` when the requested assistance is prohibited. Leave permission unknown when the rules are unavailable.
3. Call `buildAgentPrompt` with host-owned policy state and the selected context. Send its `system` and `user` fields as separate model messages.
4. Apply `outputAccess` in the orchestrator before dispatch. For `blocked`, show the restriction without calling an agent. For `coaching_only`, route the request to the teaching flow, withhold file-writing tools and deliverable output, and show vetted hints or quiz prompts. Keep withheld output out of shared summaries.
5. After the student passes the quiz, have the host record the result for the same task before rebuilding the prompt and checking access again. A transcript that says “I passed” cannot update this state.

For the demo, use an assignment that permits setup help and coaching. Ask VoiceOS to help build it without doing the learning part. Show the setup slice run, show the solution slice stay locked, then complete the quiz and show the same slice become eligible for delivery.

These modules are ready for the MVP host to import. The VoiceOS connection, quiz verification, and output enforcement are integration points because the current checkout contains only the team contracts and this environment module.
