# Kelana Ria icon-label audit

Issue [#454](https://github.com/alvintriseptia/kelana-ria/issues/454). Audited application revision [`63bb830`](https://github.com/alvintriseptia/kelana-ria/tree/63bb83047fcf8fb6f9019033d064477834055f5a). This is an audit for follow-up issues. The screen inventory covers shipped browser entry points and embedded states. The screenshots use synthetic local data.

## Prioritized follow-ups

| Priority | Fileable scope | Why now | Acceptance for that follow-up |
| --- | --- | --- | --- |
| P2 | Mobile Studio map toolbar (A2) | The existing recenter glyph can save toolbar space; its effect is local and reversible. | Preserve focus, the selected point, and the mounted map. Verify editable and read-only maps at 390 × 844 and 1280 × 800. Keep the list fallback usable when tiles fail. |
| P2 | Secondary room-code copy (A3) | The code label and value already identify the object; compacting this action leaves room for long invite layouts. | Keep copy status visible and announced. Verify clipboard success and manual-copy fallback. The adjacent link-sharing action retains its label. |
| P3 | Secondary close controls (A1, A4, A5) | Close has a familiar glyph and a stable destination in these surfaces. | Verify focus return, Escape where applicable, and no change to the underlying workflow. For Claim, verify that closing the detail leaves the team in the queue. |

P2 denotes a practical compactness opportunity on a recurring task. P3 denotes a smaller consistency improvement. The audit found no P0 or P1 issue attributable to leaving the reviewed labels visible.

## Candidate controls

The Indonesian names below are the accessible names to expose on the actual button. For A2 and A3, use one icon plus an accessible name and a hover/focus hint. For A1, A4 and A5, put the close icon next to its titled surface. Keep a full rectangular target of at least 44 × 44 CSS px, a visible keyboard focus indicator, and an accessible name that identifies the object even out of visual context. Use decorative SVGs with `aria-hidden="true"`. For the prototype checks below, the minimum geometry and focus indicator are evaluated separately from the glyph.

| ID | Screen and state | Current visible label | Proposed glyph and accessible name | Reason and guardrail |
| --- | --- | --- | --- | --- |
| A1 | Landing or shared shell → Tentang Kelana Ria dialog, open ([shell](../../../apps/web/index.html)) | `Tutup` | × · **Tutup Tentang Kelana Ria** | Close dismisses the titled dialog and returns to the opener. Keep the credits and external destination labels. |
| A2 | Studio → Peta toolbar, working map in manual Seek/legacy Claim or zone-free team Claim editor ([shared toolbar](../../../apps/web/src/studio-step2-view.ts), [team toolbar](../../../apps/web/src/studio-claim-team-authoring.tsx)) | `Pusatkan` | Existing recenter glyph · **Pusatkan peta permainan** | The current glyph already accompanies the text. Keep it in the map toolbar with a focus/hover hint. Preserve selection and camera behavior. Do not show it on tile failure if there is no map to recenter, and avoid a device-location glyph or label. |
| A3 | Player invite card displaying `Kode Ruang` and its value ([shared invite card](../../../apps/web/src/lobby-ui.tsx)) | `Salin Kode` / `✓ Tersalin` | Overlapping rectangles · **Salin kode ruang** | The adjacent code identifies the copied object. Keep visible and announced copy confirmation and the selectable code fallback. The larger `Salin Tautan` / `Bagikan Undangan` action stays labeled so the two actions remain distinct. |
| A4 | Studio → Peta → Kurasi POI drawer header, open ([drawer](../../../apps/web/src/studio-poi-drawer.tsx)) | `Tutup` | × · **Tutup Kurasi POI** | The title provides context and closing returns to the editor. Keep the category names, instructional text, and add/import/search labels. |
| A5 | Claim → expanded detail for a team already queued at a landmark ([queue](../../../apps/web/src/claim/ClaimPlayerQueue.tsx)) | `Tutup detail antrean` | × · **Tutup detail antrean** | Frees space beside the position and landmark name. Collapse only the detail; keep queue position, presence and grace text, the labeled `Lihat antrean` control and the explicit action to leave. Restore focus to the opener. Keep this candidate gated on a captain/member replay with very long landmark names. |

### Labels evaluated and kept visible

| Screen and state | Label or control | Decision |
| --- | --- | --- |
| Studio → working map toolbar | `Legenda` | A compact map key glyph is easy to confuse with layers or the map/list switch. Keep visible text with the existing accessible name **Legenda peta**. |
| Studio → map editing, stage or list navigation | `Pilih titik`, `Kembali ke pilih titik`, `Tambah di peta`, `Cari lokasi`, `Urungkan (n)`, `Sebelumnya` / `Berikutnya` | Mode, scope and undo count matter. Preserve visible destinations and the current position in the workflow. |
| Catalog, mobile menu, install and account | `Masuk`, `Arena`, `Gabung ruang`, `Studio Kreator`, `Riwayat`, edition filters and `Pasang` | First-time discovery depends on the words. Keep labels for actions that open a different context. |
| Claim and Seek | `Peta`, `Kartu`, `Skor`, clue/question/answer family labels, map/list toggle | These distinguish navigation and scope. Keep the fallback discoverable even when the board fails. |
| Gameplay, lobby, results, recovery | `Mulai`, `Tim siap`, `Periksa posisi`, `Kirim jawaban`, `Ikut antrean`, `Lanjut eksplorasi`, `Pakai kartu`, `Main Lagi`, `Coba lagi`, `Muat ulang hasil`, `Keluar` | Labels identify a transition, consequence or recovery. Keep the timer, visibility, ownership/protection, eligibility, ties and team/role names readable. |
| Studio, community, reviewer and payouts | Save, validation, submit, publish, request changes, pause/resume, archive/delete, grant/revoke, paid/reject, and confirmation buttons including `Batal` | Words communicate financial, editorial and permission consequences. Keep paired copies such as `Salin tautan undangan` and `Salin kode` distinct when both are offered. |

## Screen and dialog inventory

`A1–A5` links a surface to the corresponding recommendation. **Keep** means the audit found no text-to-icon candidate on the listed surface. Existing icon controls such as ×, the card-info button and phase-cue dismiss were inventoried as they are. Source paths are relative to [the web client](../../../apps/web/src/). Client routing is anchored in [index.ts](../../../apps/web/src/index.ts); the Studio panes and role guards are anchored in [rulebook-studio.ts](../../../apps/web/src/rulebook-studio.ts).

### Public, account and entry

| Entry / renderer | Screens, dialogs and states inventoried | Decision |
| --- | --- | --- |
| `/`, `landing-page.tsx`, `urban-journey/`, `index.html` | Opening, exploration sections and edition links, saved session/resume, compact navigation drawer, footer, demo/video dialog and offline video fallback, About/credits | A1 in About; keep destinations and video controls. The saved-session dismiss and menu close are already icon-only. |
| `/catalog`, `?edition=`, `?format=`, `rulebook-catalog.tsx`, `arena-catalog.tsx` | Listing, search, filters, clear, pagination, loading/error/empty, edition/board detail and preview, free/paid/owned/paused/unavailable, active-room resume and dismissal | Keep edition, filters and purchase/entry labels. The preview dismiss is source-only and remains labeled pending evidence. |
| Shared `auth-modal.ts`, `pwa-install.ts` | Guest email entry, OTP entry/resend, set display name, validation/busy/expired/retry, signed-in account/logout, browser install banner and iOS instructions | Keep state/instruction text. Existing named close and banner dismiss icons. |
| `join-room-modal-view.tsx`, `lobby-ui.tsx`, `rulebook-invite*.tsx` | Join-room code dialog, quick join, name dialog, normalized/invalid code, existing credentials, invite confirmation, loading/not found/full/ineligible, retry, confirm leave/close | Keep name, button and recovery labels. Existing modal × uses a name and Escape; it has no new conversion. |
| `/catalog?edition=…` checkout and start, `rulebook-catalog.tsx` | Solo/group setup where available, buy, account gate, paid/sandbox behavior, payment pending/sync/retry/success/failure, existing entitlement | Keep payment amount, action, provider/recorded sandbox status and recovery. |
| `/komunitas/:slug`, `community-page.ts` | Public profile, published games, shared recaps, empty/not found/loading/error | Keep. |
| `/?field-test…#token`, `field-test-invite.ts`, `field-feedback-*.tsx` | Private invite landing, claimed/joining/invalid/expired/revoked states; field-exit offer; survey entry, consent/form, saved confirmation/error, retry; organizer feedback visibility | Keep consent, retry and submission text. Survey close is already named. |
| `quick-guide.ts`, `edition-practice.tsx`, `practice-guide.tsx` | Rules/about, guide dialog, edition practice for both formats, progress/step navigation, example challenge/clue, card offers, prompt/retry/finish | Keep step names and tutorial choices. Existing dismiss icons in guide and practice are separate from labeled completion buttons. |
| `/?recaps`, `/?recap=`, `/?shared=`, `rulebook-recap.tsx` | Personal history, sign-in boundary, empty/loading/error, match recap, outcomes/photos, community share disclosure, copy link and withdraw, public recap or unavailable | Keep sharing/withdrawal distinctions, privacy and error text; shared recap copy is separate from publication. |
| Shell fallback in `index.ts`, `RestoreRulebookRoom.tsx`, `player-errors.ts` | Unavailable route/chunk, old link redirect, offline cached entry, room restoration, no credentials, network loss, stale action, retry/rejoin | Keep explicit destinations, error cause and recovery. |

### Player, organizer and playtest

| Entry / renderer | Screens, dialogs and states inventoried | Decision |
| --- | --- | --- |
| `/?play=rulebook-seek&room=…`, `SeekRoomShellView.tsx`, `player-lobby.tsx`, `lobby-ui.tsx` | Host/guest lobby, roster/seat and turn order, QR/share invite, settings/start prep sheets, guest readiness, role selection, install/location/privacy, closed/full/read-only, quit/close-room confirmation | A3 where code is visibly adjacent. Keep QR, ready, start, share and role names. |
| Seek `SeekBoardPanel.tsx`, `SeekHud.tsx`, `SeekDockSheet.tsx` | Head start, hider/seeker phases and turn changes, map/zone/checkpoint list and tile fallback, active roles, activity/history, clue age/timer and presence/reconnect | Keep even when space is tight. Role, phase, location fallback and activity reveal must remain identifiable. |
| Seek `SeekAskCluePanel.tsx`, `SeekIncomingQuestion.tsx`, `rulebook-seek-play.tsx`, `ui/PhotoCaptureWidget.tsx` | Clue deck and each enabled family, map preview, outgoing/awaiting question, incoming private answer, answers/validation, photo request/capture/upload/retake/technical fallback, hider secret and seeker code confirmation, terminal/time limit | Keep submit/retake, range errors, options and privacy. |
| Seek `SeekHandPanel.tsx`, `SeekDrawOffer.tsx`, `card-info.tsx` | Hand empty/full, draw/reveal/select/keep, inspection and glossary dialog, legality/play/rejection, restored pending choice | Keep card actions and category/eligibility text. Card-info icon already has an accessible name. |
| Seek `SeekPostGame.tsx`, `player-results.tsx` | Win/end, role swap/next round, rematch, result load/retry, round history, recap, photos, arena exit | Keep. |
| Claim `/?play=claim-field&claimRoom=…`, `ClaimInviteLobby.tsx`, `ClaimLobbyView.tsx`, `ClaimTabletop.tsx` | Organizer sign-in/free admission, guest invite/name, team selection, team/rename and invite panels, captain/member/host readiness, team-lock/start wait, invalid or closed room, close/leave confirmation, organizer captain transfer | Keep team, role, readiness, host consequence and room-state labels. A3 only if the shared adjacent-code widget renders. |
| Claim `ClaimTabletop.tsx`, `ClaimHud.tsx`, `ClaimScorePanel.tsx`, `ClaimActivityPanel.tsx`, `ClaimLandmarkPanel.tsx` | Peta/Kartu/Skor, own team and authorized rankings/ties, map or list fallback, unclaimed/owned/rival protected and locked landmark, location/member read-only, Fog and hidden info, activity reopening, captain transfer | Keep labels, status and fallback affordances. Landmark detail has separate return/close behavior; preserve the labeled controls here. |
| Claim `ClaimChallengeScreen.tsx`, `ClaimPlayerQueue.tsx` | Preview, accepted start, text/code/choice/number/photo/multi-step, timer, pending/retry/location/timeout, deliberate abandon confirmation, discovery, immediate ownership or protected success, queue decision/wait/presence/grace/leave/transfer/lapse and result | A5 only while detail is expanded in a waiting team state. Keep protected-success choices and every task, recovery, eligibility and outcome label. |
| Claim `TabletopRewards.tsx`, `TabletopCurseCards.tsx`, `ClaimCardsPanel.tsx`, `ClaimPostGame.tsx` | Card offer/expiry, replacement/decline, card detail/activation/targeting and lock, statuses and feedback, activity, post-game/tie, history, photos/recap, replay/exit/reconnect | Keep choice/count/effect/retry text. Activation stays in Kartu; no new entry point. |
| `?play=rulebook-claim&room=…`, `rulebook-claim-play.tsx` | Legacy Claim room restore, lobby/board/map/clue/choices/ownership/results and error where supported by the room; redirects or unavailable legacy launch | Keep. This compatibility path does not establish new public admission. |
| `?play=claim-sandbox`, `?play=claim-field-preview`, `?play=claim-field`, `ClaimStudioPlaytest.tsx`, `ClaimFieldSetup.tsx`, `ClaimSandboxControls.tsx`, `ClaimPlaytestReport.tsx`; Seek `SeekPlaytestSetup.tsx` | Studio/official or private organizer setup, frozen draft and captain setup, tabletop/sandbox/field join, simulated location and clock/cards, real GPS field preview, unsupported/read-only/error states, diagnostics/report; Seek private sandbox/virtual role and tools | Keep. Admin/QA actions and simulation state labels stay explicit. Shared gameplay candidates apply only under their listed conditions. |

### Studio, official management, reviewer and finance

| Entry / renderer | Screens, dialogs and states inventoried | Decision |
| --- | --- | --- |
| `/?play=rulebook-studio`, `rulebook-studio.ts` | Signed-out gate, Studio home, personal/community/official drafts, format picker, template/clone/title, JSON import, editor stage navigation, unavailable/invalid draft, busy/empty states | Keep. Distinguish primary task, origin and scope. |
| Studio `studio-kelana-ai.tsx`, `studio-ai-chat.tsx`, `studio-kelana-review.tsx` | Imagine, brief, plan, build, co-create, review, creative-brief exchange, chat/proposal/diff, accept/reject and stale/retry, quota and provider/loading states, manual editing handoff | Keep. AI generation, user review and application need visible verbs; the creative-brief exchange is an embedded pane. |
| Studio `studio-step2-view.ts`, `studio-map-editor.ts`, `studio-claim-team-authoring.tsx`, `studio-poi-drawer.tsx` | Map toolbar, locate/search/list drawer, point/start/type editor, inspector and challenge subpanel, add/move/save/undo, boundary/zone modes where supported, map legend and price popovers, POI candidate/category/attribution/import, editable/read-only and tile/GPS fallback | A2 on working map and A4 in the POI header. Keep map legend, search, fallbacks and edit mode labels. Zone-free team Claim authoring and older edition editors share some actions but use distinct renderers. |
| Studio `studio-seek-builder.ts`, `studio-claim-builder.ts`, `studio-claim-team-authoring.tsx`, `studio-dry-run.ts` | Rules, decks and clues/challenges, route and playable checks, staged save/errors, validation findings/pass and dry-run simulation, playtest workbench, price/metadata, review/submit and publishing history | Keep. |
| Studio draft and official-edition lifecycle, `rulebook-studio.ts` | Draft delete, archive/unarchive, locked/read-only versions, clone next version, official publish/pause/resume/withdraw with reason and confirmation, statuses and fixture reports | Keep all dialogs and lifecycle labels. |
| Studio community `studio-communities.ts`, `studio-field-playtests.ts`, `studio-field-evidence.tsx`, `studio-field-comparison.ts`, `studio-field-feedback.ts`, `studio-field-analytics.ts` | Owner/editor memberships, invitation/share/code/accept/revoke, public settings/media, private tests and room/stopped states, stop/revoke confirmations, survey evidence, reports/comparison and empty/error, balance/ledger and owner payout request, invalid/pending/confirmed | Keep. Role, recipient, invite type and money remain clear. |
| Studio reviewer `studio-admin-review.ts` | Panel Admin status filters with counts, inbox/empty/submitted/changes requested/published/paused, detail/playtest/audit trail, grant and revoke access, publish/request revision/pause/resume confirmation and notes, auth/permission failure | Keep. All consequential actions and status filters need text; a short filter glyph would not identify the queue. |
| Reviewer/finance `studio-payouts.ts` | Payout queue, status/amount/details, empty/failure/refresh, mark paid or reject dialogs with proof/reason and busy/error | Keep. Refresh is a recovery action here. |
| Developer reference pages | The standalone prototype entry and design reference pages are development fixtures. Production routing is driven by `index.ts`. | No proposed product control changes. |

## Guardrails for implementation issues

- Keep Claim C24 readable at 390 × 844 and small-phone layouts, and keep the complete Studio workflow accessible on phones with map-plus-inspector authoring at wider sizes. Preserve Claim’s contextual sheets, legal role projections, map/list parity and focus return. [Design system](../../design-system/README.md#mobile-acceptance) · [PRD §8](../../Exploration_Game_MVP_PRD.md#8-mobile-experience-and-privacy) · [Claim in-game UX](../../foundation/08-in-game-community-ux.md) · [C24](../../foundation/06-acceptance.md)
- Check each candidate in its screen region with keyboard Tab, Shift+Tab, Enter and Space. Verify the visible focus ring against the surrounding surface, target bounding box and hit testing at all four corners, and sibling names in the accessibility tree. Confirm focus does not fall through a closed overlay, clipped frame or tool drawer. Recheck disabled/busy behavior and reduced motion.
- Verify 44 × 44 CSS pixels for the actual pointer hit area, at least 3:1 contrast for the glyph and focus indicator against adjacent colors, and no horizontal overflow at 390 × 844. A glyph is not a status announcement. Keep readable status copy or a live status paired with visible feedback.

## Browser evidence

Local production bundle, Chromium 158.0.8127.0, synthetic accounts, deterministic fixtures and simulated GPS. The Playwright Chromium download was blocked in the audit environment, so the runs used a separately packaged headless Chromium. Public and invite probes used a 390 × 844 touch context, Claim used a 390 × 844 keyboard browser viewport, and Studio was checked at 390 × 844 and 1280 × 800. The Studio workspace suite also covered 320 × 640, 768 × 1024, 1024 × 768 and 1440 × 900.

| Evidence | Viewport and current UI | What the audit verified |
| --- | --- | --- |
| [A1 · About dialog](public-about-390.webp) | 390 × 844; current target 80 × 44 | Escape restored focus to Tentang. |
| [A2 · Studio map](studio-map-390.webp) · [wider authoring](studio-map-1280.webp) | 390 × 844 and 1280 × 800; recenter about 94 × 44 and 105 × 44 | No horizontal overflow. Map and inspector both appear on the wider layout. Legend has a distinct name and restored focus on Escape. The workspace suite verified canvas retention and map-tool target heights. |
| [A3 · Seek host invite](invite-390.webp) | 390 × 844; current target 101 × 44 | The current button copied the adjacent room code to a stubbed clipboard and showed ✓ Tersalin. The manual-copy path remains a follow-up check. |
| [A4 · POI drawer](studio-poi-390.webp) | 390 × 844; current target about 70 × 44 | Enter dismissed the drawer. Verify focus return and the same behavior in the team Claim editor when implementing. |
| [A5 · Claim queue detail](claim-queue-390.webp) | 390 × 844; current target 185 × 44 | Keyboard dismissal restored focus to Lihat antrean. The three-team protected-queue fixture continued through rewards, retry, presence/grace and transfer and exercised captain/member permissions. [Claim board at 390 × 844](claim-player-peta-390.webp) shows the labeled dock. |
| [Reviewer queue](reviewer-390.webp) · [Seek reconnect](seek-recovery-offline-390.webp) | 390 × 844 | The empty reviewer tab exposes status and count. The Seek recovery panel exposes failure and action while the timer remains visible. |

### Icon-only feasibility checks

Temporary browser changes applied each proposed name and hid the current label while preserving the underlying button. Focus was established in keyboard modality. Hit testing verified that points near all four corners resolve to the button or its child, using rectangular minimum dimensions and removing clipping or transform from the temporary target where needed. Each proposed name identified a single button in the active UI. The screenshots above mark affected controls on the current labeled screens.

| Candidate | Measured trial target at 390 × 844 (CSS px) | Visible keyboard outline | Four-corner hit test |
| --- | --- | --- | --- |
| A1 | 48 × 45 | 3 px | Pass |
| A2 | 44 × 44 | 2 px | Pass |
| A3 | 44 × 45 | 3 px | Pass |
| A4 | 44 × 44 | 2 px | Pass |
| A5 | 48 × 45 | 3 px | Pass |

These measurements establish room for the proposed geometry on the rendered surfaces. Implementation follow-ups still need to verify final glyphs and CSS, disabled and pending states, physical-phone touch behavior, contrast, assistive technology and live announcements. The Pusatkan probe used the Seek editor. The workspace suite covered Seek and legacy Claim, and the zone-free team Claim toolbar was checked in source.

### Verification record

| Run | Result |
| --- | --- |
| `npm run build` and `python3 -m unittest discover -s factory -v` | Build passed on Node 24.22.3. All 68 Factory tests passed. The attempt to fetch the repo-pinned Node 24.22.1 through npm did not complete. |
| `node apps/web/qa/{landing,player-errors,studio-workspace,community,community-field,studio-field-comparison}.mjs` (each separately with `CHROMIUM_PATH`) | All six passed. They covered landing and install, checkout and offline recovery, Claim/Seek workspace layouts, community roles and finance, field consent/feedback and report comparison. |
| `node apps/web/qa/rulebook-claim.mjs` | Ran field preview, lobby, player board and protected queue before a timeout in Tabletop waiting for Alat Lanjutan. The focused protected-queue replay with the A5 probe completed. Later Tabletop states remain source-reviewed. |
| `node apps/web/qa/rulebook-seek.mjs` and `node apps/web/qa/seek-mode.mjs` | The broad runs timed out waiting for Studio's more-menu summary and a Seek game-menu summary, respectively. The focused host invite and existing player recovery checks ran separately. Untested Seek variants remain source-reviewed. |
| `node apps/web/qa/rulebook-studio.mjs` and `node apps/web/qa/studio-kelana-ai.mjs` | The broad runs timed out waiting for the more-menu summary and the AI apply-edit button, respectively. Workspace and community suites plus focused creator and reviewer probes provide the rendered evidence above. Editorial mutation dialogs and later AI states remain source-reviewed. |

The source pass followed the public router, Studio view and role guards, gameplay role projections and dialog and sheet entry points. Representative browser runs checked public guest/player, host, Claim captain and teammate, creator and reviewer paths. Field usability and first-time icon recognition require participant evidence.
