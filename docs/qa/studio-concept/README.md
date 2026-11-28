# Studio Kreator workspace concept

This clickable workbench covers Claim the City and Hide & Seek using fictional Kota Arunika data. It builds on the current four-step workflow and the validation UX from #220. The production editor audit records what was observed and maps current controls to their proposed home. [Issue #227](https://github.com/alvintriseptia/kelana-ria/issues/227) · [Audit and control inventory](audit.md)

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
