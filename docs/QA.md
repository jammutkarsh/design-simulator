# QA Checklist — SystemForge (minimal)

Scope: everything **except AI Chat** (no model calls). AI Mentor's *presence, settings, section toggle, and ⌘K wiring* may be spot-checked without sending a prompt.

How to run: `npm run dev` → http://localhost:3000, driven with the **Chrome extension / browse MCP**. Log PASS/FAIL per item with a screenshot on failure. Reset state between sections where noted (Settings → toggles, or a fresh browser profile).

---

## 1. Load & shell
- [ ] Page loads without console errors (check the browser console; ignore React Flow's `width/height` warning only when it happens during a controlled resize test).
- [ ] Top bar shows exactly: sidebar toggle · Reference · pen toolbox · Practice Interview · File ▾ · trash · Simulate · Score · ⚙ · panel toggle. No logo, no problem dropdown.
- [ ] No minimap anywhere on the canvas. No empty-canvas hero/cards.
- [ ] Dark theme is default; theme toggle in Settings flips light/dark and survives reload.

## 2. Left sidebar
- [ ] Section dropdown switches Components / Problems / Learning Path; the current section is visible in the header.
- [ ] Chosen section persists across reloads; picking a problem or learning-path entry does **not** switch the section to Components.
- [ ] Component search matches generic names: `dns` → Route 53, `redis` → ElastiCache, `kafka` → MSK, `nosql` → DynamoDB, `serverless` → Lambda.
- [ ] Search that matches nothing shows "No matches — create it as a custom component below"; the Create-custom-component button is **hidden** when the query is empty or matches exist.
- [ ] Capacity numbers in palette rows use k/M/B (e.g. `1M`, `250k`, never `1000k`).
- [ ] Tap/click-to-add places the component at the canvas center (works with the mouse too).
- [ ] Problems list is ordered Easy → Medium → Hard, alphabetical within a level; custom problems stay on top.
- [ ] Learning Path shows tiers, concepts, prerequisites, and completion toggles.

## 3. Canvas
- [ ] Clicking a node selects it and the right panel jumps to **Component Properties** (scrolled into view), not the top of the Props tab.
- [ ] Node label shows capacity in k/M/B.
- [ ] Reference nodes show the "Why this is here" callout on click; non-reference nodes do not.
- [ ] Edge drawing works; edge click opens Edge Properties (label, protocol, sync/async, remove).
- [ ] Invalid connections (e.g. Route 53 → RDS) get an amber dashed edge + a reason; the edge is NOT blocked.
- [ ] Delete key removes selected node/edge; ⌘Z / ⇧⌘Z undo/redo it (works per canvas tab).
- [ ] Note tool (📝): click canvas → note opens in edit mode immediately; multiline text; drag to move; resize handles visible on placement; empty notes stay visible (dashed border); Delete removes.
- [ ] Pen and eraser draw/erase strokes; clear-all prompts and works.
- [ ] Zoom in/out, fit-view, and lock buttons in the top-bar toolbox work; lock freezes pan/zoom/drag and unlocks cleanly.
- [ ] Empty canvas is blank (just the grid) with no broken images or layout.

## 4. Reference toggle
- [ ] Pick a problem in the sidebar → its reference loads as an editable copy.
- [ ] Reference button toggles: ON shows the reference (highlighted), OFF returns to "My Design" with your nodes intact.
- [ ] Clicking Reference with no problem selected shows the "Pick a problem first" toast and opens the Problems section.
- [ ] Re-selecting the same problem switches to the existing reference tab without rebuilding (edits survive).
- [ ] Edits made in the reference do not touch My Design.

## 5. Simulation
- [ ] Simulate button opens the Simulate section (and opens the panel if it was closed).
- [ ] Presets Light/Medium/Heavy/Stress set requests/sec; slider and read/write mix work; the problem's stated read % shows with a Reset link.
- [ ] Scenarios (steady/spike/ramp/outage), autoscaling, and retries run; metrics show throughput, p50, bottlenecks, per-node utilization.
- [ ] Changing a node's instance/replicas in Props **clears stale results but keeps** the simulation config (no reset back to Medium/10000).
- [ ] Sim config (requests/sec, scenario, read mix) persists across reloads.
- [ ] Read-only reference tabs: simulate still works on them without mutating.

## 6. Scoring
- [ ] Score button opens the Score section (panel opens if closed).
- [ ] Five categories each show 0–20 and total ≤ 100; verdict text matches bands.
- [ ] Role-based credits (regression list): DynamoDB earns DB-scaling credit; ALB→EC2 earns LB→compute; replicated DynamoDB earns durable redundancy; DynamoDB counts toward polyglot persistence; CloudFront fan-out earns multi-path.
- [ ] No false "use NoSQL" / "no durable storage" feedback when DynamoDB is wired and receiving traffic.
- [ ] Over-provisioning feedback never names fixed-capacity pattern nodes (ID Generator); it does name services with sizing knobs.
- [ ] Redundancy feedback names the actual store type (NoSQL/SQL), not a generic RDS/Aurora lecture.

## 7. Right-panel sections & Settings
- [ ] Default sections are exactly **Props · Simulate · Score**; Capacity, Cost, Trade-offs, AI Mentor are absent until enabled.
- [ ] Settings → "Right panel sections" toggles each of the four; each appears/disappears from the section dropdown immediately and persists across reloads.
- [ ] If a hidden section was active, the panel falls back to Props (no blank panel).
- [ ] Settings: theme, region (advisory note), node details switch, keyboard-shortcut list all render and apply.
- [ ] ⌘K "Ask AI" auto-enables the AI Mentor section and opens it (do not send a prompt — just verify the panel appears).

## 8. Props / capacity
- [ ] Instance pickers change the node's RPS for every size — including ElastiCache t3 (micro 10k, small/medium 20k) and r6g (100k → 1.6M).
- [ ] Effective-capacity block shows the arithmetic (vCPU × baseline × QPS/vCPU).
- [ ] Replicas slider updates capacity and the node badge.
- [ ] Region-unavailable services show the advisory warning without being blocked.
- [ ] Editing is disabled in read-only contexts where applicable.

## 9. Trade-offs (enable in Settings)
- [ ] "Relevant to your design" lists only cards matching canvas components, each with a "Relevant because of: …" trigger line.
- [ ] Adding/removing a component updates relevance live; empty design shows the placeholder.
- [ ] "All reference cards (N)" collapses/expands the rest.
- [ ] Your Trade-offs log: add entry (decision/rationale/alternatives/category), delete, and persistence.

## 10. Cost (enable in Settings)
- [ ] Instance lines price at 730 h/month; request/transfer lines appear only after a simulation.
- [ ] CloudFront line shows request count (e.g. `26.3B requests · 250626 GB egress`).
- [ ] Assumed-average-load slider (5–100%) scales request/transfer lines proportionally but **not** instance lines; the note explains the 24/7 peak assumption.
- [ ] "Data transfer is over half this bill" warning appears when transfer dominates; unpriced services are listed, not guessed.

## 11. Capacity (enable in Settings)
- [ ] Calculator renders per-node capacity totals and the derivation explanations for a few services (EC2, DynamoDB units, Kinesis shards).

## 12. Interview mode
- [ ] Practice Interview starts immediately (no setup dialog) and opens the phase guide.
- [ ] In-bar indicator shows step circle (n/6), elapsed timer (color-coded green/yellow/red), phase title, prev/next, pause/resume, and End.
- [ ] Phase guides render; "Things to clarify" and "Key constraints" are collapsed by default and expand on click.
- [ ] Next button advances phases; during HLD (phase 5) the right panel shows the normal canvas sections and the top-bar prev/next still works.
- [ ] End returns to free mode; timer stops.

## 13. Command palette (⌘K)
- [ ] Actions: How it works, Run simulation, Score, Load reference, Start interview, Save, Load, Undo/Redo, Clear canvas, Open settings, Ask AI.
- [ ] Component mode (press `/` or the Components pill): only components are shown/searched; adding one keeps the palette open; Esc exits.
- [ ] Alias search works here too (`dns` → Route 53; `dns` does **not** match "Coordination Service").
- [ ] Problems and components are addable/selectable from the palette.

## 14. File: save / load / import / export
- [ ] Save design → appears in Load dialog with node/edge counts and date.
- [ ] Load restores nodes, edges, configs, replicas, edge labels/protocol/async, and why-notes.
- [ ] Import JSON restores a design; invalid JSON shows an error, not a crash.
- [ ] Export PNG / SVG / JSON download files; JSON re-imports losslessly.
- [ ] ⌘S / ⌘O / ⌘E shortcuts match the buttons.

## 15. Persistence
- [ ] Hard reload restores: canvas design, active problem, left section, right section, section toggles, theme, region, simulation config.
- [ ] Chat/AI settings and history persistence are **out of scope** for this run.

## 16. Keyboard shortcuts
- [ ] ⌘↵ simulate, ⌘S save, ⌘⇧S score, ⌘O load, ⌘Z/⇧⌘Z undo/redo, ⌘E export PNG, ⌘K palette, Delete remove, Esc deselect.
- [ ] Shortcuts no-op while typing in inputs/textareas/selects (including the interview inputs).

## 17. Viewports (smoke)
- [ ] 375px: no horizontal overflow; left drawer, bottom sheet, tap-to-add, and top-bar overflow menu all work.
- [ ] 768px and 1024px: panels toggle without layout breakage.

## 18. Excluded (AI Chat)
- [ ] NOT tested: review/nudge responses, streaming, provider switching, API-key flows, chat history, clear-chat. Only the section's visibility/toggle and ⌘K wiring (item 7) are in scope.
