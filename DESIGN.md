---
name: Quorum
description: One spoken request, split across glass-marble agents on a clean studio sweep.
colors:
  studio-ground: "#eef1f5"
  surface-white: "#ffffff"
  deep-ink: "#0e1526"
  slate-dim: "#4b5568"
  hairline: "rgba(14, 21, 38, 0.12)"
  action-blue: "#2156d9"
  action-wash: "#eaf0fd"
  gate-orange: "#e26b1b"
  gate-ink: "#a3460a"
  gate-wash: "#fff3ea"
  done-ink: "#13795b"
  done-wash: "#e6f5ee"
  glass-claude-code-blue: "#3d8bff"
  glass-codex-violet: "#9b5cff"
  glass-gemini-teal: "#1fc99a"
  glass-local-model-amber: "#ff8a3d"
  hub-glass: "#cfe3f2"
  hub-dot: "#6b8fb0"
  swirl-red: "#e0322b"
  swirl-yellow: "#f5c400"
  swirl-blue: "#1e4fd8"
  swirl-green: "#1fa34a"
  swirl-cream: "#f4f1ea"
typography:
  display:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "32px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.025em"
    fontFeature: "\"cv11\", \"ss01\""
  headline:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.375
  body-sm:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.625
  label:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
  caption:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
  micro:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 500
rounded:
  inner: "12px"
  panel: "16px"
  sidebar: "26px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  card: "14px"
  lg: "24px"
components:
  button-primary:
    backgroundColor: "{colors.action-blue}"
    textColor: "{colors.surface-white}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "44px"
  button-secondary:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.deep-ink}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.inner}"
    height: "44px"
  button-secondary-hover:
    backgroundColor: "{colors.studio-ground}"
  button-gate:
    backgroundColor: "{colors.gate-ink}"
    textColor: "{colors.surface-white}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.inner}"
    height: "44px"
  input-field:
    backgroundColor: "{colors.studio-ground}"
    textColor: "{colors.deep-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    padding: "0 16px"
    height: "44px"
  panel:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.deep-ink}"
    rounded: "{rounded.panel}"
    padding: "{spacing.lg}"
    width: "360px"
  sidebar:
    textColor: "{colors.deep-ink}"
    rounded: "{rounded.sidebar}"
    padding: "12px"
    width: "288px"
  project-row:
    textColor: "{colors.deep-ink}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.panel}"
    padding: "10px 12px"
  project-row-active:
    backgroundColor: "{colors.surface-white}"
  marble-label:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.deep-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "4px 10px 4px 8px"
  gate-banner:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.gate-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.panel}"
    padding: "8px 16px 8px 12px"
  status-pill-done:
    backgroundColor: "{colors.done-wash}"
    textColor: "{colors.done-ink}"
    typography: "{typography.micro}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
  status-pill-running:
    backgroundColor: "{colors.action-wash}"
    textColor: "{colors.action-blue}"
    typography: "{typography.micro}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
  status-pill-locked:
    backgroundColor: "{colors.gate-wash}"
    textColor: "{colors.gate-ink}"
    typography: "{typography.micro}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
  status-pill-your-turn:
    backgroundColor: "{colors.gate-ink}"
    textColor: "{colors.surface-white}"
    typography: "{typography.micro}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
---

# Design System: Quorum

## Overview

**Creative North Star: "The Marble Studio"**

Quorum is a photographer's sweep with a handful of glass marbles set on it. A pale, cool, shadowless ground fades from white at the centre to soft grey at the edges, with a faint horizon band for the glass to refract. On it sit real-looking marbles: clear physical glass, each with a coloured ribbon suspended inside. The hub marble is clear and carries a rainbow ribbon, since every colour meets there. Agent marbles circle it on hairline orbits. Everything readable sits on solid white chrome laid over the scene: the header top-left, white pill labels under each marble, the request bar bottom-centre, and a detail panel on the right. The one exception is the project sidebar on the left, a sheet of liquid glass the user asked for, so the chrome echoes the marbles once.

The marbles hold the colour and the chrome stays quiet. Interface colour is limited to one action blue, one learn-gate orange and one done green. Each has a deep ink for text and a pale wash for fills. The scene is tuned for a laptop mirrored to a projector in a bright room, so contrast stays high, type stays large and nothing depends on darkness. The world rejects the dark sci-fi "AI dashboard": no space, no starfield, no dark ground, and no shadows cast on the floor.

**Key Characteristics:**
- Light studio sweep (white to studio ground to #DCE1E9), no cast shadows.
- Physical glass marbles: transmission 1, roughness 0.05, IOR 1.5, thickness 1.5, clearcoat 1, per-agent attenuation tint.
- Interiors are toy-marble ribbons (flame, wave, stripes, disk, rainbow) that stay still inside the glass while the marbles orbit.
- The glass stays clear in every state. Only a queued marble changes, with its ribbon paled toward white.
- Solid white chrome with hairline borders and one soft card shadow. The project sidebar is the single liquid-glass exception.
- Inter throughout, tabular numerals for every count.

## Colors

The marbles are colourful and the chrome is neutral, with three functional interface accents.

### Primary
- **Action Blue** (action-blue): the one action colour. Used for the Launch button, progress fill, the "Runs on" and "Built by" lines, focus outlines, caret and selection tint. Action Wash is its pale fill, used for the Running status pill.

### Secondary
- **Learn-Gate Orange** (gate-orange): owns the learn gate. Used for the lock icon, the dashed tether between the Local model and the locked agent, the gate banner border (40% alpha, 70% on hover) and the concept-check focus border. Gate Ink is its text tone and the fill of the concept-check button and Your-turn pill. Gate Wash is its surface tone, used for the concept-check card and Locked pills.

### Tertiary
- **Done Green** (done-ink, done-wash): completion only. Used for the Done pill, the "Unlocked" line and the unlocked confirmation card.

### Agent Glass
- **Claude Code Blue, Codex Violet, Gemini Teal, Local Model Amber** (glass-*): per-agent identity, fixed per agent and never per slot. Each tints its marble's glass (attenuation colour, plus a 30% white-lerped shell colour) and fills the agent's dot in its label, its panel heading and the sidebar's project rows. Unknown agents draw from a hashed spare set (pink #FF4F8B, lime #A8D400, cyan #22B8E0).
- **Hub Glass** (hub-glass): faintly blue clear glass for the VoiceOS hub. It holds every colour, so it owns none. **Hub Dot** (hub-dot) marks it in its label.

### Marble Interior
- **Toy-marble ribbons** (swirl-red, swirl-yellow, swirl-blue, swirl-green, swirl-cream): saturated but not neon, like classic toy marbles. They are shared by all marbles. Each agent is identified by its ribbon *shape*, not its ribbon colour. They appear only inside glass and never in the chrome.

### Neutral
- **Studio Ground** (studio-ground): page ground, the sweep's mid tone, input fills (70%) and the queued pill.
- **Surface White** (surface-white): every panel, label, banner and bar.
- **Deep Ink** (deep-ink): all primary text and the orbit lines (12% alpha, 7% when queued, 16% when done).
- **Slate Dim** (slate-dim): secondary text, placeholders and row labels.
- **Hairline** (hairline): every border and row divider.

### Named Rules
**The Glass Holds The Colour Rule.** Saturated colour lives inside the marbles. The chrome uses only ink, white, and the three functional accents, each as ink plus wash.

**The Gate Owns Orange Rule.** Gate orange and its ink and wash appear only on things that belong to the learn gate: the lock, the tether, the gate banner and label, the concept check, and the Locked and Your-turn pills. The Local model's amber glass is the one agent colour in that family, because the Local model runs the learn-gate check.

**The One Action Rule.** Action blue marks what you can act on, and what is in progress, everywhere. It is never decoration.

## Typography

**Display Font:** Inter (with system-ui, sans-serif)
**Body Font:** Inter (with system-ui, sans-serif)

**Character:** One neutral grotesque, with stylistic sets cv11 and ss01 on. Hierarchy comes from size and weight with tight negative tracking on headings, not from a second face. Every count uses tabular numerals.

### Hierarchy
- **Display** (600, 32px, 1.25, -0.025em): the project title in the header. Text is balanced.
- **Headline** (600, 28px, 1.25, -0.02em): the detail-panel heading, led by the agent's colour dot for agents.
- **Body** (400, 15px): header status line, gate banner, request bar fields and buttons.
- **Body Small** (400, 14px, 1.625): panel prose, work-item titles (500), stat rows and panel buttons (600).
- **Label** (500, 13px): marble labels. The agent name is bold (600), the access mode (subscription, free tier, API key, on this computer) is at 70% ink and the status is dim.
- **Caption** (12px): progress caption and gate hints.
- **Micro** (500, 11px): status pills and token estimates.

### Named Rules
**The Across-The-Room Rule.** Nothing a judge must read goes below 13px. 11-12px is reserved for metadata that is also available elsewhere.

**The Tabular Count Rule.** Percentages, token counts and "n of m" values always use `tabular-nums`.

## Layout

The scene is a fixed, full-bleed WebGL canvas, and the chrome floats over it at fixed positions. The project sidebar is a 288px glass sheet inset 12px from the top, bottom and left, open by default. Closed, it becomes a 44px glass button at 16px from the top and left. Cmd/Ctrl+B toggles it. The header sits top-left, 20px from the top, at 324px from the left with the sidebar open and 76px with it closed (max min(50vw, 640px); its left edge eases over 300ms). The request bar is bottom-centre (16px from the bottom, max 672px), moved right by 300px while the sidebar is open, as is the hint chip by 150px. While the sidebar is open, the scene re-centres in the space left over: a horizontal camera view offset, plus a zoom-out of 0.6 x inset/width, eased at rate 8/s (instant under reduced motion). The detail panel is top-right (20px inset, 360px wide, scrolls within the viewport height). Marble labels are DOM pills reprojected under each marble every frame and hidden for the focused marble. Overlapping labels are nudged apart, and the gate tag takes the first clear spot along its tether (at 0.5, then 0.36, 0.64, 0.24, 0.76 of its length). The camera rests at (0, 23, 43), looking slightly below centre so the nearest orbit clears the request bar. Orbits start at radius 7.5 and step out by 4.5. Marble radius grows with workload, from 1.35 by 0.3 per item up to four items.

The spacing rhythm runs 4 / 8 / 12 / 14 / 24px: 8px gaps between controls, 12px work-item padding, 14px inner-card padding and 24px panel padding. Every interactive target is at least 44px tall. The surface is desktop only. Small-screen fallbacks exist in the code (bottom-sheet panel, wrapping request bar), but they are not a designed layout.

## Elevation & Depth

Depth comes from the 3D scene: refraction, clearcoat highlights from two rectangular softbox Lightformers, and a studio HDRI. There are no cast shadows anywhere in the scene. Chrome sits above the scene on one soft, ambient, two-layer shadow. Panels are solid white and are never blurred or frosted, except the project sidebar, which is liquid glass.

### Shadow Vocabulary
- **Card** (`box-shadow: 0 1px 2px rgba(14, 21, 38, 0.06), 0 12px 32px -12px rgba(14, 21, 38, 0.18)`): panels, the request bar, the gate banner and the hint chip.
- **Label** (`box-shadow: 0 1px 2px rgba(14,21,38,.06), 0 4px 12px -4px rgba(14,21,38,.12)`): the smaller lift for marble labels and the gate label.
- **Liquid Glass** (`box-shadow: inset 0 1px 0 rgba(255,255,255,.95), inset 1px 0 0 rgba(255,255,255,.55), inset 0 -1px 1px rgba(14,21,38,.04), 0 1px 2px rgba(14,21,38,.05), 0 22px 50px -20px rgba(14,21,38,.28)`): the sidebar and its collapsed button only. Inset highlights light the top and left edges, and a deeper drop lifts the sheet.

### Named Rules
**The No Floor Shadow Rule.** Marbles never cast or receive shadows. Their weight comes from refraction and highlights. This look was pinned by the user.

**The Solid Chrome Rule.** Glass belongs to the marbles. Interface surfaces are opaque white (labels at 90%) with no backdrop blur. The one exception is the project sidebar and its collapsed button, which use liquid glass at the user's request. No other surface takes that material.

## Shapes

The form language is spheres and pills. Every control, label and status chip is fully round. Panels, the gate banner and inner cards use a 16px radius. Work items, the textarea and in-panel buttons use 12px. Borders are always 1px hairlines. Functional borders (gate at 35-40% alpha, done at 20%) replace the hairline only on their own components. Icons are 1.6px-stroke inline SVG with round caps and joins (lock, arrow).

## Components

### Buttons
- **Shape:** fully round pill for the primary action (9999px); 12px for in-panel buttons.
- **Primary (Launch):** action blue, white 15px semibold text, 44px tall, 20px side padding. Hover brightens it (brightness 110%). Disabled shows 60% opacity and a wait cursor.
- **Secondary (Back to overview):** white with a hairline border and 14px semibold text, full width. Hover fills it with studio ground.
- **Gate (Check my explanation):** gate-ink fill with white text, full width. Its focus outline is gate ink.
- **Focus:** a 2px action-blue outline at 2px offset on every control.

### Status Pills
- **Style:** 11px medium text, 2px by 8px padding, fully round, wash background with ink text.
- **States:** Done (done wash and ink), Running (action wash and blue), Queued (studio ground and dim), Locked (gate wash and ink, with lock icon), Your turn (solid gate ink with white text, the only solid pill).

### Cards / Containers
- **Corner Style:** 16px for the panel and inner cards; 12px for work items.
- **Background:** white for the panel. Inner cards use studio ground at 60%. A locked work item uses gate wash at 60% with a gate border at 35%.
- **Shadow Strategy:** the Card shadow on floating containers only. Nested cards are flat.
- **Border:** 1px hairline.
- **Internal Padding:** 24px on the panel, 14px on inner cards, 12px on work items.

### Inputs / Fields
- **Style:** pill-shaped (textarea 12px), studio ground at 70%, hairline border, 15px text, 44px tall.
- **Focus:** the border turns action blue with a 2px ring of action blue at 30%. The concept-check textarea uses a gate-orange border instead.
- **Select:** native appearance removed and replaced by a drawn 16px chevron (1.6px stroke, dim) inside the right padding (40px).
- **Number:** browser spinner buttons hidden; the value is a centred tabular numeral inside its pill.

### Navigation
- **Project sidebar (liquid glass):** a 26px-radius sheet. Its material is a 160° white gradient (62% to 34% to 46%) with `backdrop-filter: blur(24px) saturate(1.8) brightness(1.04)`, a 1px border of 75% white, the Liquid Glass shadow, and a `::before` sheen: a white radial highlight from the upper-left plus a faint hub-glass tint from the lower-right. Under `prefers-reduced-transparency` it becomes 96% opaque white with no blur. It enters by sliding 24px over 0.35s. Contents, top to bottom:
  - the wordmark "Quorum" (600, 17px, -0.01em) with a 36px hide button;
  - New project: a 44px row at 70% white with an action-blue round plus;
  - a 40px project search with a magnifier icon;
  - a "Projects" list label (12px, dim);
  - project rows (16px radius, 10px by 12px padding). Each row has the title (14px medium, truncated), up to four overlapping 10px agent-colour dots ringed in white, and a 12px status line coloured by tone (action blue working, gate ink with lock when it is your turn, done green, dim planning), followed by a dim relative time.
  - Hover is 45% white. The active row is 85% white with a crisp inset top highlight.
- **Collapsed:** a 44px glass button with a panel icon that scales 4% on hover.
- **In the scene:** clicking a marble or its label flies the camera to it over 1.6s with cubic in-out easing and opens the detail panel. Escape or "Back to overview" returns to the home view.

### Agent Panel
- The agent heading (with its colour dot) has no line above it. Below it, in order:
  - access mode (action blue);
  - a dim cost line;
  - for API-key agents only, a "Paid per token · asks before spending" chip;
  - progress;
  - hairline rows for status, steps done, plan confirmation and estimated tokens.
- **Learned quality by step type (1–5):** each row is the step name, a 6px action-blue bar on studio ground, and the score with its run count in tabular numerals.
- **Work items:** each carries a quality line against the router's bar: done green when above the bar, dim when nothing has been learned yet.

### Marble (signature)
A physical glass sphere (96 segments) around a still ribbon interior. The ribbon geometry is kept within 0.62R so a clear rim always shows. Up to six tiny trapped bubbles are seeded per marble. The ribbon shape identifies the agent: Claude Code is the flame (three red/yellow petals), Codex the wave, Gemini the stripes, the Local model the disk (a narrow blue/red band, 0.36R wide, across clear glass) and the hub the rainbow. The glass always stays clear. State is shown by the ribbon, and the label says it in words:
- **Queued:** ribbon lifted toward white (white emissive 0.6), glass barely softened (roughness +0.03), orbit faint.
- **Working, waiting and done:** full ribbon colour, no emissive. The marble looks the same in all three, and the label pill carries the status.

States ease exponentially (rate 4/s) and never snap. The only other white emissive is the hub's one-time finish flare: on project completion it swells once (10%, 2.2s, emissive up to 0.9) and settles.

### Gate Tether and Banner (signature)
The tether is a dashed gate-orange curve (0.6 dash, 0.45 gap) from the Local model to the agent holding the locked work. Its dashes flow toward the locked agent, and it bows around the hub instead of passing through it. A gate label pill sits on the tether, at the midpoint when that spot is clear. The header's gate banner (white, 16px radius, gate border at 40%) names the locked part and the concept to explain, with a lock icon and an arrow.

### Motion
UI enters and exits over 0.3s on `cubic-bezier(0.16, 1, 0.3, 1)` with a 4px rise. The panel slides 40px over 0.45s. Progress bars animate width over 0.6s. Reduced motion slows the scene to 20% speed, skips the finish flare, removes the panel slide and makes camera flights instant.

## Do's and Don'ts

### Do:
- **Do** put saturated colour inside the glass and keep chrome to ink, white and the three functional accents.
- **Do** keep each agent's glass colour and ribbon shape fixed to that agent across every surface: marble, label dot and panel heading.
- **Do** use the physical glass recipe (transmission 1, roughness 0.05, IOR 1.5, thickness 1.5) and show state only through the ribbon: paled toward white when queued, full colour otherwise.
- **Do** give every floating chrome surface solid white, a 1px hairline and the Card shadow.
- **Do** keep interactive targets at least 44px tall, with a 2px action-blue focus outline at 2px offset.
- **Do** use tabular numerals for every count, percentage and token estimate.

### Don't:
- **Don't** use a dark ground, a space scene or a starfield. The sweep stays light.
- **Don't** add cast or contact shadows under the marbles.
- **Don't** frost or blur interface panels. Glass is for marbles, plus the one liquid-glass project sidebar.
- **Don't** use gate orange for anything that is not part of the learn gate.
- **Don't** add a second action colour. Blue is the only call to action.
- **Don't** spin the ribbon inside a marble. The marbles orbit while their interiors stay still.
- **Don't** make a marble glow, pulse or frost to show it is working or waiting. The label carries that status.
