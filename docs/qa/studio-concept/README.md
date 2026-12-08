# Studio Kreator workspace concept

This clickable workbench covers Claim the City and Hide & Seek using fictional Kota Arunika data. It builds on the current four-step workflow and the validation UX from #220. The production editor audit records what was observed and maps current controls to their proposed home. [Issue #227](https://github.com/alvintriseptia/kelana-ria/issues/227) · [Audit and control inventory](audit.md)

Use this concept for shared Studio interaction patterns. Claim-specific zone authoring and gameplay settings reflect the prototype. Future Claim authoring follows [Foundation C24 and C25](../../foundation/06-acceptance.md#scenarios). [Claim transition inventory](../claim-foundation-transition.md)

## Open the prototype

From the repository root, install dependencies with the Node version in `.nvmrc` and serve the repository.

```sh
npm ci
python3 -m http.server 8277 --bind 127.0.0.1
```

- [Draf saya and format templates](http://127.0.0.1:8277/docs/qa/studio-concept/)
- [Claim map with the landmark inspector](http://127.0.0.1:8277/docs/qa/studio-concept/?format=claim&step=2)
- [Hide & Seek map with stations and POIs](http://127.0.0.1:8277/docs/qa/studio-concept/?format=seek&step=2)
- [Read-only published edition](http://127.0.0.1:8277/docs/qa/studio-concept/?format=claim&state=readonly)

The prototype uses browser-local state and a static canvas with editable fixture geometry. Draf saya offers the most recent saved practice draft and one read-only fixture. Save, validation, AI, and submission feedback are simulated. The production app, API contracts and rules are outside the prototype.

## Try both journeys

1. In **Draf & Info**, choose a format and edit the title. The catalog preview follows the draft. Use **Simpan & Lanjut** and watch the save status before the step changes.
2. In **Peta & Lokasi**, pick a point from the map or list. Edit the details, then apply them. Claim creators can use **Zona → Edit Sudut** to choose a vertex, move it using the map or direction buttons, undo a change, and finish or cancel. To see a boundary finding, move the first vertex of Teras Pesisir left four times before finishing. Use **Alat Peta** for source tools and list fallback.
3. In **Aturan & Kartu**, edit an observation in Claim or a clue in the Hide & Seek book. Try switching to the deck. The selected content controls the player preview.
4. In **Validasi & Ajukan**, run **Periksa Draf**. The sample location needs a field note and an explicit check. Use the finding to return to the affected object, add a note, apply, and check again. Open **Buka Uji Coba**, then **Ajukan Tinjauan** after the fixture passes. Submission changes the version to read-only.

Under **Menu draf**, choose **Simulasikan gagal simpan** before the next save. The editor retains inputs and offers **Coba Simpan Lagi**. **Simulasikan peta gagal** leaves the same objects editable in the list. **Asisten AI** shows a labeled proposal and waits for **Tambahkan ke Draf**.

## Responsive contract

| Available width | Workspace arrangement |
| --- | --- |
| 1,100 px and wider | Draft and save state in the top bar, full step navigation on the left, editor in the center. On the map step, a 285 px inspector stays beside the canvas. The assistant uses that same right-side space. Simple steps use a form and a preview only where useful. |
| 731–1,099 px | Compact step rail frees the canvas. The inspector and assistant use a labeled side panel. Object selection, camera and staged fields persist when the viewport switches to the wide layout. |
| Up to 730 px | Four-step navigation above a single column. The current draft name sits above the step heading. The main action stays reachable at the bottom, and the inspector opens as a sheet from a pin, list item or **Detail**. |

The wide layout needs room for the 236 px rail, 285 px inspector and a usable map toolbar. The compact rail frees that space for tablet canvases. Phones give the full width back to the editor. Keep map and list selection synchronized. Preserve the live MapLibre camera, styles, and source instance while panels open and close. In production, connect geometry in the existing map toolbar and inspector with the live data and geometry validation in #231. [Zone geometry #231](https://github.com/alvintriseptia/kelana-ria/issues/231)

## Action and state contract

| Decision | Treatment |
| --- | --- |
| Scope of the next action | Lime fill marks the next draft action. Neutral outline marks related actions such as opening a test. Quiet text and icons expose tools and details. Destructive actions use a named confirmation with clay-red text. Keep icon buttons labeled and touch targets at least 44 px. |
| Save and verify | One app-bar save status shows unsaved, pending, confirmed and retry. Per-object edits show **Perubahan detail belum diterapkan**. Navigation preserves them and asks the creator to apply or discard before leaving. Keep acknowledged saves separate from validator findings. |
| Readiness and field work | Step badges reflect actual completion requirements, including field checks, with an icon and label. Validate from one result area. Mark required fixes and suggestions with text. A link names and opens the actual field or object. Keep the reason near a disabled playtest or submission action. |
| Map editing | Show the active map mode and a clear end or cancel action. A dashed perimeter, filled zone shapes and illustrated pins distinguish surfaces. Start from explicit creator geometry. Report overlap, assigned landmarks outside their zone, and geometry outside the play area. Provide the object list and position fields when pointer tools are unsuitable. |
| Context and assistant | Keep one assistant entry for the current task. On desktop its dock replaces the inspector while leaving the map usable. On tablet and phone it takes the same sheet space as details and yields to validation navigation. Mark suggestions separately from applied content, keep field notes and provenance, and require selection before mutating the draft. [Co-Creator UI #165](https://github.com/alvintriseptia/kelana-ria/issues/165) |
| Visual language | Inherit Kelana Ria's DM Sans, Barlow Condensed, and map tokens. Warm ivory and light leaf surfaces keep the map legible. Use the existing soft green and sky palette for map context, lime for the next action, and clay for destructive and error states. Motion is limited to a short panel transition and follows reduced-motion preference. |

Implementation guidance covers the complete current editor, including advanced schema, scoped challenge types, import and version workflows, and publication rules. Use the audit inventory for controls represented by a fixture or a sample field in the walkthrough. [Control decisions](audit.md#control-inventory-and-decisions) · [Production Studio redesign #228](https://github.com/alvintriseptia/kelana-ria/issues/228)

## Visual evidence

| Viewport | Prototype frame |
| --- | --- |
| 1440 × 900 | [Claim with inline inspector](evidence/claim-map-1440.webp) |
| 1280 × 800 | [Claim with inline inspector](evidence/claim-map-1280.webp) |
| 1024 × 768 | [Compact rail and map](evidence/claim-map-1024.webp) · [Side panel](evidence/claim-inspector-1024.webp) |
| 768 × 1024 | [Portrait tablet map](evidence/claim-map-768.webp) · [Side panel](evidence/claim-inspector-768.webp) |
| 390 × 844 | [Claim map](evidence/claim-map-390.webp) · [Inspector sheet](evidence/claim-inspector-390.webp) |
| 320 × 640 | [Compact map](evidence/claim-map-320.webp) · [Compact inspector](evidence/claim-inspector-320.webp) |

| Creator task | Prototype frames |
| --- | --- |
| Entry and Draf & Info | [Desktop entry](evidence/entry-desktop.webp) · [Phone entry](evidence/entry-mobile.webp) · [Claim identity](evidence/claim-info-desktop.webp) · [Seek identity](evidence/seek-info-mobile.webp) |
| Peta & Lokasi | [Claim vertex editing](evidence/zone-edit-desktop.webp) · [Zone finding](evidence/zone-finding-desktop.webp) · [Seek map](evidence/seek-map-mobile.webp) · [Seek inspector](evidence/seek-inspector-mobile.webp) |
| Aturan & Kartu | [Claim challenge editing](evidence/claim-rules-desktop.webp) · [Seek question editing](evidence/seek-rules-mobile.webp) |
| Validasi & Ajukan | [Claim finding and field checklist](evidence/claim-validation-desktop.webp) · [Seek radius finding](evidence/seek-validation-mobile.webp) · [Claim submitted](evidence/claim-submitted-desktop.webp) · [Seek submitted](evidence/seek-submitted-mobile.webp) |
| Recovery and context | [Saving](evidence/saving-desktop.webp) · [Save failure and retry](evidence/save-retry-desktop.webp) · [Read-only](evidence/readonly-compact.webp) · [Map fallback](evidence/map-fallback-desktop.webp) · [Assistant proposal](evidence/assistant-desktop.webp) |

Compare these with the desktop and mobile production captures. The before audit was made against `83e25da`. The prototype evidence comes from Chromium against the local static server, using fixture interactions and no external service. [Before evidence](audit.md#evidence-and-method)

## Reproduce verification

With the local server running, use the Playwright Chromium version pinned in the workspace.

```sh
npx --no-install playwright install --no-shell chromium
node docs/qa/studio-concept/check.mjs http://127.0.0.1:8277
python3 factory/agent.py verify --profile studio --final
```

The concept check writes frames to `apps/web/qa-results/studio-concept/`. It covers both complete fixture journeys, all six viewports, orientation changes, long names, keyboard focus and touch targets, validation jumps, map persistence, retry, and read-only submission. The production audit and concept walkthrough are task-based self-review. First-time creator comprehension and field checks require real creator observation.

## Production authoring workspace

The four production steps live at `/?play=rulebook-studio`. The draft header
shows the edition, version, editability and save state. The editor fits the
viewport, with the steps above the active workspace. On desktop and tablet, the
location sources and inspector scroll independently beside the map. On phones,
the bounded workspace scrolls so the source controls, map and details are
reachable while editing with the keyboard.

The [editor refinement prototype](editor-refinement.html) records the approved
direction for #296. Its other interactions describe later Studio slices. In the
production editor, **Transit Jakarta** and **Kurasi POI** have separate panels
with independent state. Pins and coordinate fields place authored locations.
The field proximity check remains available. **Ringkasan Paket** is multiline,
and optional individual-price guidance opens from **Panduan harga paket**.

The production map keeps its canvas, source, and camera while creators change
steps within a draft. The location editor distinguishes staged changes from
persisted changes. Creators can apply or cancel edits for the selected object,
and pending location edits remain staged when switching drafts within the same
Studio session. The Studio header reserves one assistant mount point for #165.
Current clue and challenge suggestions stay in their existing object editors.
Claim challenges open the selected landmark on the live map. Deck and question
lists sit beside their existing editor on wide screens. Step 4 provides one
readiness result, links to the affected settings, optional validator advice,
and separate playtest and review actions.

Run the production lifecycle suite and workspace captures with the pinned
workspace Node and Playwright Chromium.

```sh
npm run qa:rulebook-studio --workspace @kelana-ria/web
STUDIO_BASELINE_DIST=/absolute/path/to/baseline/web/dist node apps/web/qa/studio-workspace.mjs
```

The workspace script captures all four steps in both formats at the six
viewports above with reduced motion enabled. It writes before and after frames
and JS/CSS transfer measurements under `apps/web/qa-results/studio-workspace/`.
Use baseline `fdc7ca0` for the #296 refinement or `e02fe46` for the original production workspace comparison. The fixtures are cloned from the real official packs
through the production editor and use local offline map data. The screenshots
and automated browser interactions are simulated QA evidence.

### Kelana AI

Toggle **Kelana AI** from the Studio header on any of the four steps. On desktop
(`≥1,100 px`), editable drafts open the elevated docked right rail by default
and reflow the editor and persistent MapLibre canvas beside it. On tablet and
phone, and on read-only versions (`submitted`, `published`, `archived`), the
sidebar starts collapsed and opens as a floating drawer or sheet.

The sidebar uses a compact 2-way switcher: **Chat** and **Tinjau** (Experience
Review moved out of Step 4 while deterministic hard validation gates stay in
Step 4). Each chat thread locks to one explicit context (**Paket**, **1 Objek**,
or **Batch**), persists in SQLite per account and draft version, and supersedes
earlier unapplied proposals when refined in follow-up turns. Guide file uploads
(PDF, TXT, or Markdown up to 2 MiB) live strictly in the **Kelana AI** creation
brief (`/?play=rulebook-studio&studio=ai-create`), not in draft editing.

Messages stream real backend stage progress via SSE before presenting compact
expandable step-by-step proposal cards backed by `KelanaChangeSet`. Pending
locations render preview rings on the mounted map, and targeted editor cards
highlight subtly. Apply cards individually (**Terapkan** / **Lewati**) or in
batch (**Terapkan semua**), with server-side `expectedRevision` checks and
surgical undo inside **Riwayat**. Unresolved locations open the manual pin tool
with their name prefilled. Imported OSM locations and AI-assisted challenges
still require manual field checks in **Validasi & Ajukan**.

### Claim zone boundaries

In **Peta & Lokasi**, open **Zona**, select a zone, and choose **Gambar Batas
Zona** or **Sunting Batas Zona**. Add and move corners on the map or use the
latitude and longitude fields when the map is unavailable. You can insert a
corner between two existing points, remove a corner, undo the last vertex
change, and cancel the edit. **Simpan Batas Zona** closes the ring and saves the
draft. The staged edit stays in the current browser tab when you change steps,
resize, or reload while signed in. Signing out clears it.

The validator checks that every zone has a closed ring that stays inside the
play area, covers its assigned landmarks, and leaves the interiors of other
zones clear. A finding in **Validasi & Ajukan** opens the relevant zone.
Zones may share edges and leave gaps. Draw game boundaries for navigation and
board display using the edition's authored landmarks. Claim scoring continues
to use the landmark assignments.

The production editor uses the existing map and inspector to preview saved and
staged shapes. The Studio browser suite captures the zone editor on six
viewport sizes and exercises coordinate input after map failure.
