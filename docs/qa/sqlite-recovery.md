# SQLite backup and recovery

The operator writes a consistent logical snapshot from the source SQLite database in a read transaction. The source can remain open in WAL mode. The copy uses committed state and leaves the live database unchanged. The backup checks schema, integrity and foreign keys. It authenticates the manifest and encrypts the database with AES-256-GCM. The archive directory contains the ciphertext and its SHA-256 checksum.

## Data boundary

The archive preserves match state, absolute deadlines, factual history, draft/version state, orders, passes, entitlements and account roles. It skips photo bytes in Claim and Hide & Seek, private Studio guide files and their extracted/indexed contents, authentication sessions, and OTP challenges. Derived platform indexes rebuild from the shipped corpus. Recorded photo outcomes remain available where the current history projection authorizes them. A restored photo reference can lack an image. Sign in again to use a restored account.

The export reads only the approved rows into the snapshot. It neither copies the live SQLite/WAL files nor writes omitted bytes or private guide indexes to the archive. An unreviewed binary column outside the known excluded tables stops the export. The live evidence policy is unchanged. The approved D17 window in [#289](https://github.com/alvintriseptia/kelana-ria/issues/289) still has its own implementation gate. No restore extends evidence retention.

## Back up

Use the reviewed application image and a protected operator account. Provision an access-controlled off-host filesystem mount with atomic rename support, and a private 32-byte key encoded as 64 hexadecimal characters. Keep the key in a separate secret store. A regular key file must be readable by the operator and private to its owner. Keep the backing database and temporary directory accessible only to the operator or application identities.

Set `KELANA_BACKUP_KEY_FILE` to the absolute key file path. Set `KELANA_BACKUP_DESTINATION` to the absolute mount path. Pass the reviewed image revision and the explicit source.

```sh
node apps/api/scripts/sqlite-recovery.mjs backup \
  --db /var/lib/kelana/game.sqlite --revision "$KELANA_RELEASE_REVISION"
```

The CLI checks free space before copying. Allow space for one database-sized local snapshot and one database-sized ciphertext on the destination. When both are on the same filesystem, allow both allocations there. The archive becomes visible under its final name after encryption and manifest generation. If interrupted, inspect private scratch and hidden staging directories before deleting items from the stopped run. Keep the operator key and its rotation history available for every approved archive that remains restorable.

## Restore

Validate the backup revision against the image you will start. This tool accepts an exact release revision. Use a reviewed migration plan for changes between revisions. Quiesce traffic before promotion. Restore into an isolated volume and keep the original database aside. The target must be a new path without a database or SQLite sidecars. Pass that exact path again as confirmation.

```sh
node apps/api/scripts/sqlite-recovery.mjs restore \
  --archive "$KELANA_RECOVERY_ARCHIVE" \
  --target /var/lib/kelana-restore/game.sqlite \
  --confirm /var/lib/kelana-restore/game.sqlite \
  --revision "$KELANA_RELEASE_REVISION"
```

Pass `--max-age-hours` when recovery policy sets the age limit. Restore authenticates the archive, checks its schema and data exclusions, then publishes a private file at the unused target. Its stored environment role remains in force. Start the reviewed image with the restored file. Verify health, account roles, room access, game cutoff and absence of photo/guide bytes. The existing Claim scheduler revalidates presence across the recovery gap and uses the original cutoff. Reconcile pending payment status with the configured provider before resuming fulfillment. The stored settlement keys and unique rows protect replay. Keep the primary application stopped while validating a restored production-equivalent copy.

## Rehearsal and open policy

An initial proposal is a recovery point within 24 hours and recovery within one hour, subject to the owner’s retention approval, off-host provision and a measured representative workload. No scheduled backup, archive lifetime or external destination was activated in this slice. Review deletion requests before promoting a restore. Use approved archive expiry or remove superseded archives so earlier retained account and draft data cannot reappear outside policy.

Run `node --test apps/api/test/sqlite-recovery.test.mjs apps/api/test/claim-team-recovery.test.mjs` after the build. The deterministic rehearsal uses an active Seek match, pending recorded payment, synthetic photo/guide rows, and an active Claim match with a confirmed photo outcome. It measures backup and validated restore time. It also exercises late deadlines, non-overwrite, corruption, wrong key, expiration, session revocation and payment replay. This evidence is local and synthetic. A representative-size off-host transfer, restore, and operator recovery exercise remain open.
