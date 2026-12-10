# Community ownership and publication

Open **Studio Kreator → Komunitas** to create a community. Its slug is the permanent public address. An owner can update the profile and choose **Tampilkan profil publik** to list the profile and published editions at `/komunitas/<slug>`. Removing consent hides the profile and its catalog link. Published editions stay in the catalog with the byline recorded when that version was published.

Owners can create a one-time invitation for a verified account email. Share the displayed code directly with that person. They sign in with the invited address and enter it under **Terima undangan** within seven days. A new invitation for the same address replaces the pending one. Accepting an owner invitation can promote an editor. An owner can revoke a pending invitation or a membership, with the last owner protected. Revoking a member cancels their pending invitations and closes the community draft playtests they host. Other private room participation follows the existing playtest room controls.

Start **Buat Game**, **Buat game dengan AI**, or **Impor JSON** by selecting a community you own. Studio opens your only owned community automatically. If you have none, create a private community or accept an owner invitation to continue. Studio shows the community name during creation and keeps ownership across versions. Editors can edit and playtest the community’s drafts. Owners create, delete, and submit versions. Admin review controls community publishing. The Official Edition Manager uses **Buat Edisi Resmi** to create free official editions.

## Private field playtests

Open **Validasi & Ajukan → Uji Lapangan** on a saved community draft. Confirm public access and hours, identify the start and regroup points, and document an organizer contact, a weather or closure plan, and how to leave safely. Studio saves the validated pack, geographic snapshot, and available room modes together when an iteration is created. Changes to the Studio draft apply to new iterations.

Create a separate room for each group. Share the expiring invitation from Studio. Participants see the organizer's plan and agree to take part before joining. Each room runs an independent game with device GPS and standard timers. Organizers see phase and seat counts in Studio. They can revoke or renew lobby links and stop the iteration. Stop open iterations before deleting their source draft. Players can reopen the safety plan or leave through the room menu. Field tests have no charge and their recaps stay private.

The field browser walkthrough supplies fixture coordinates through Chromium’s geolocation API. The server rejects the app's QA location shortcuts and time controls in field rooms. This evidence does not replace a physical pilot.

## Field metrics

New field iterations disclose collection in the invitation before participants consent. The version 1 contract records started rooms, distinct participants at the start, departures, terminal outcomes, check-in results, Claim challenge attempts and results, Seek clue activity, and a small set of recoverable device and connection errors. Gameplay events come from server actions and engine outcomes. Browser error reports have client provenance and may be absent if the connection fails.

Events use the field iteration, frozen snapshot, room, and an iteration-scoped participant pseudonym. Retry keys deduplicate repeated actions. Metrics do not copy coordinates, hidden spots, photo proofs, answers, contacts, names, or device fingerprints. Simulated rooms, public rooms, and field iterations created before this disclosure stay outside collection. The gameplay path still succeeds if a metrics write fails. Collection is best effort and a storage outage may leave gaps, including missing start or terminal events. Client errors are sampled at most once per seat every 15 seconds per running server.

The organizer metrics endpoint releases aggregate counts once the organizer closes the iteration and three distinct participants started within its retention window. Check-in success requires the engine to verify the attempt. Clue counts record accepted ask and answer actions. Simple visits to the UI contribute no events. Claim challenge completion follows engine lock or steal outcomes earned through a challenge.

| Metric | Definition |
| --- | --- |
| Completion denominator | Field rooms that started. Lobby cancellations count only in terminal totals. |
| Claim completion numerator | Started rooms ending by objective, an engine-determined final result, or the ordinary round timer. |
| Hide & Seek completion numerator | Started rooms ending with a scored outcome. Head-start and regroup timeouts are interruptions. |
| Duration | Mean elapsed time from the authoritative start to the recorded terminal event, for started rooms that ended. |
| Participant starts and departures | Distinct iteration-scoped participants with the corresponding event in the retention window. |

Organizers use `GET /api/rulebooks/field-tests/metrics?testId=<id>`. A community owner or the editor who created the iteration can access the summary and delete its metric data through `POST /api/rulebooks/field-tests` with `type: "delete-metrics"`. Deletion removes the events and disables collection for that iteration. A test-level deletion marker retains no participant data. Events expire exactly 30 days after their timestamp, and the service physically prunes expired rows on startup, during metrics activity, and on a periodic timer while the service runs. [Instrumentation issue #239](https://github.com/alvintriseptia/kelana-ria/issues/239)

## Reports and surveys

During a private field game, open the room menu and choose **Laporkan kendala**. Pick the type of issue and optionally attach a public Claim landmark, an active challenge you can see, or a public Hide & Seek point of interest. The immediate safety plan and leave action are always separate. Use the same form to update a report's note or withdraw it.

The round result, including an organizer stop, offers **Isi survei singkat**. After you leave, the catalog offers access to your submitted reports and to the survey if you started the round. You can reopen that catalog entry after a reload until you choose **Lewati**. The original room address also offers feedback access after closure. Every survey question is optional. You can update or withdraw a submitted survey.

A community owner or the editor who created the iteration can open **Lihat masukan peserta** in Studio. Reports and surveys are private. The organizer receives the submitted text and selected public context, without names, player roles, positions, or participant identifiers. Avoid personal contact details or hiding locations in text. Feedback is available for 30 days after the most recent change and is excluded from publication and AI generation. Withdrawing removes submitted content and keeps only the minimum revision needed to reject delayed retries.

The survey response rate divides distinct respondents by distinct participants who started rooms in the iteration. The service stores scoped pseudonyms and start or exit times for this calculation and to keep surveys reachable even after rooms close or the server restarts. It keeps all starts in the iteration while its feedback is retained, so nonresponses stay in the denominator. One participant can answer for each room they played. Skipped questions among submitted surveys count as missing. Reports remain separate from survey counts. [Feedback issue #240](https://github.com/alvintriseptia/kelana-ria/issues/240)

## Studio experience analytics

In **Validasi & Ajukan → Uji Lapangan**, open **Lihat analitik uji** on an iteration. The report uses its saved edition version and snapshot. Authorized organizers see gameplay outcomes and durations, self-reported enjoyment and exploration, verified check-ins, and categorized operational feedback. To read the notes that participants chose to share, open **Lihat masukan peserta** on the same iteration.

The report releases after the organizer stops the iteration. Gameplay, survey responses, and field observations use a minimum cohort of three distinct participants. A specific question, check-in category for a landmark, challenge at a landmark, or report tag can be withheld if it has fewer than three contributors. A landmark breakdown stays hidden if subtracting it from the iteration totals would expose a small group. A reported zero has a measured denominator. Missing data and withheld data have their own states. The export contains only the report's aggregates and frozen public landmark labels.

- **Sesi selesai** divides completed rooms by rooms that started. Claim's normal timer counts as completion. Head-start and regroup interruptions count as incomplete in Hide & Seek. Lobby cancellations appear in the outcome list.
- **Rata-rata durasi** uses only started sessions with a terminal timestamp from the engine. The report shows the sample count.
- **Eksplorasi menurut peserta** uses submitted answers. Percent response divides distinct respondents by distinct participants who started. Each question shows its own answered denominator and skipped count when there are enough responses.
- **Titik dan tantangan** uses a verified or rejected device check-in at a frozen Claim landmark. For challenges at a landmark, the report shows starts and results separately. The success denominator is resolved challenges, which includes verified failures and bails. Card-only locks contribute no challenge result. Earlier events without a stored public landmark ID contribute to the global totals. Hide & Seek does not store hidden-location context.

Run `npm run qa:rulebook-studio --workspace @kelana-ria/web` to exercise the report with field fixtures in both formats. The browser screenshots and export are verified with sandbox accounts. [Studio analytics issue #241](https://github.com/alvintriseptia/kelana-ria/issues/241)

## Private virtual playtest reports

In the Claim draft's **Mode uji privat** panel, select Competitive Tabletop or Sandbox and open **Lihat laporan uji privat**. The organizer can read the aggregate after the selected session ends if three or more teams started. A team only counts once. Inviting more accounts to an existing team does not change the cohort. Choose three teams when the draft supports them and you want an aggregate report. Existing private histories remain available under their existing permissions.

The report labels the virtual mode and configured speed. It counts accepted challenge starts, resolved successes and failures, and canceled attempts separately. The success denominator excludes cancellations. Waiting is measured in game time from queue entry to closure, with closed waits as the denominator. Card activations include Shield but exclude facilitator grants. Sandbox shows accepted facilitator commands, including attempts to set an outcome that may later be superseded or canceled.

Reports come directly from existing committed room history and results. There is no independent collection or stored report to retain or export. The report includes only the room's totals, with no participant details or individual rankings. Field metrics and their existing consent, minimum cohort and retention remain separate. This evidence measures the virtual session. [Issue #342](https://github.com/alvintriseptia/kelana-ria/issues/342)

## Comparing field iterations

In **Validasi & Ajukan → Uji Lapangan**, open **Bandingkan iterasi uji** after creating two iterations of the experience. Choose an earlier reference and up to three comparison rounds, including rounds from older draft versions. Each column identifies the saved version and iteration. Its context shows the frozen map reference, played modes when available, and the separately labeled measured and organizer-reported participant counts.

While creating a test, **Rencana dan kondisi uji (opsional)** saves the hypothesis, change summary, reported participant count, and known conditions. These details stay with that iteration. Once it closes, **Riwayat catatan** accepts dated observations and next actions. Those entries append to the history of the selected test.

The table uses percentage points for rate differences, minutes for duration, and rating points for enjoyment. The counts and denominators stay visible alongside the values. Pending, missing, withheld, unknown-mode, and incompatible results have separate states. Gameplay differences require comparable played modes. Check-in differences use the modes that contributed check-ins, including lobby attempts. Changed rules or eligible targets suppress both differences. Different survey definitions suppress differences between survey measures. The context also flags version, snapshot, condition, and comparable cohort-size differences. These are descriptive pilot results. [Iteration comparison issue #242](https://github.com/alvintriseptia/kelana-ria/issues/242)

## Creator revenue and community payouts

Settled marketplace purchases for individual editions create a single earnings entry attached to the purchased pack and version. The current staging/sandbox fee is 15% of the gross amount, rounded to whole rupiah, and the creator's Studio receives the remainder according to the owner of that exact version. Existing ownership, entitlements, purchases, and individual earnings stay in place.

For local and staging environments, community-owned Hide & Seek and Claim the City (`claim-city-rulebook-v2`) editions can publish free (`Rp0`) or paid. All buyer payments collect into Kelana Ria's single Midtrans merchant account and record an immutable `communitySlug` credit entry (85% community credit, 15% platform fee in sandbox/staging). Only community owners (`Pemilik`) can set or change package pricing, view `Pendapatan & pencairan` (`Saldo`), or submit/cancel manual payout requests (`Ajukan pencairan`) against `Saldo Tersedia` with atomic balance protection. Editors (`Penyunting`) cannot edit prices or view financial balances, and members receive no automatic payout split. Official Edition Manager (`OFFICIAL_EDITION_EMAIL`) and Admin accounts process requests in `Studio Kreator → Operasional Studio → Antrean Pencairan Komunitas` by recording a manual transfer reference (`Tandai Ditransfer`) or rejecting with a reason (`Tolak`, returning funds to `Saldo Tersedia`). Live `public` Midtrans production checkout remains separately gated under `#376`.

## Verification

```sh
npm ci
npm run build
npm test --workspace @kelana-ria/api
npm run qa:rulebook-studio --workspace @kelana-ria/web
npm run qa --workspace @kelana-ria/web
python3 -m unittest discover -s factory -v
```

The API tests use local sandbox accounts and an in-memory database to check ownership, consent, immutable versions, invitation expiry and revocation, and paid publishing gates. The browser walkthrough exercises the owner, editor, visitor and admin paths with fixture accounts at 320, 390, 768 and 1,100 CSS pixels. Screenshots are generated under `apps/web/qa-results/community/` and uploaded with Factory CI's mobile QA artifact. [Delivery issue #237](https://github.com/alvintriseptia/kelana-ria/issues/237)
