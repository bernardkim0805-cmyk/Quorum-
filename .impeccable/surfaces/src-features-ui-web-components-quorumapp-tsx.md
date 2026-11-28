---
version: 1
slug: "src-features-ui-web-components-quorumapp-tsx"
primary_target: "src/features/ui/web/components/QuorumApp.tsx"
related_targets: ["src/features/ui/web/components/Galaxy.tsx"]
---

# Surface: Quorum front page (agent marbles)

Mode: Operate. Audience: hackathon judges watching a live demo on a laptop and a projector in a bright room. Job: see one spoken request become several agents doing separate parts, and see the one part waiting on the student. Desktop only.

## Direction contract

THESIS: Agents as glass marbles on a clean studio sweep: each agent's colour lives in the swirl inside the glass, and its state shows in how that swirl moves and glows. It refuses the dark sci-fi "AI dashboard": no space, no starfield, no black.

OWN-WORLD: Pale cool studio ground (#EEF1F5, soft radial sweep), deep ink text (#0E1526), solid white panels with hairline borders and soft offset shadows, no frosted glass in the chrome. Agent swirl colours (blue, violet, teal, orange) are the palette and carry identity everywhere: label dots, panel headings. One action blue. Learn-gate orange owns the lock, the tether and the concept check. Inter throughout; tabular numerals.

STORY: The judge sees a project marble with agents circling it, reads the header saying which part is locked, clicks into an agent, and watches the student unlock the gated part by explaining it.

FIRST VIEWPORT: Full-bleed sweep; centre gold marble with 4 agent marbles on hairline orbits; title and the lock line top-left; the request bar bottom-centre is the primary action; labels as white pills under each marble.

FORM: seed: none (pinned) "remove the black background and space and make the marbles more realistic and make it more clean"; "MeshPhysicalMaterial (transmission: 1, roughness: 0.05, ior: 1.5, thickness: 1.5), keep the inner swirl mesh's original colours. Add <Environment preset="studio" />"; "dont add shadows".

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
