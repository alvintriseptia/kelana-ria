# Community ownership and publication

Open **Studio Kreator → Komunitas** to create a community. Its slug is the permanent public address. An owner can update the profile and choose **Tampilkan profil publik** to list the profile and published editions at `/komunitas/<slug>`. Removing consent hides the profile and its catalog link. Published editions stay in the catalog with the byline recorded when that version was published.

Owners can create a one-time invitation for a verified account email. Share the displayed code directly with that person. They sign in with the invited address and enter it under **Terima undangan** within seven days. A new invitation for the same address replaces the pending one. Accepting an owner invitation can promote an editor. An owner can revoke a pending invitation or a membership, with the last owner protected. Revoking a member cancels their pending invitations and closes the community draft playtests they host. Other private room participation follows the existing playtest room controls.

On **Pilih templat**, the **Pemilik draf** selector defaults to **Pribadi**. Choose an owned community to create a draft for it. Editors can edit and playtest its drafts. Owners create, delete, and submit versions. Admin review still controls publishing, pausing, and requests for changes. Editions keep the same community across versions and retain their published byline. Studio shows the member's community drafts beside their individual drafts.

## Private field playtests

Open **Validasi & Ajukan → Uji Lapangan** on a saved community draft. Confirm public access and hours, identify the start and regroup points, and document an organizer contact, a weather or closure plan, and how to leave safely. Studio saves the validated pack, geographic snapshot, and available room modes together when an iteration is created. Changes to the Studio draft apply to new iterations.

Create a separate room for each group. Share the expiring invitation from Studio. Participants see the organizer's plan and agree to take part before joining. Each room runs an independent game with device GPS and standard timers. Organizers see phase and seat counts in Studio. They can revoke or renew lobby links and stop the iteration. Stop open iterations before deleting their source draft. Players can reopen the safety plan or leave through the room menu. Field tests have no charge and their recaps stay private.

The field browser walkthrough supplies fixture coordinates through Chromium’s geolocation API. The server rejects the app's QA location shortcuts and time controls in field rooms. This evidence does not replace a physical pilot.

## Creator revenue

Settled marketplace purchases for individual editions create a single earnings entry attached to the purchased pack and version. The current fee is 15% of the gross amount, rounded to whole rupiah, and the creator's Studio receives the remainder according to the owner of that exact version. Existing ownership, entitlements, purchases, and individual earnings stay in place.

Community editions publish at IDR 0. A product decision must identify the legal revenue recipient, their verified payout account, and how attribution persists when owners or memberships change before paid community editions can be enabled. Members receive no automatic payout share.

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
