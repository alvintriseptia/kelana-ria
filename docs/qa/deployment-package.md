# Release image and rollback

The single Node process serves the compiled PWA and API. The multi-stage Dockerfile pins the Node 24 image digest and uses `npm ci` with the workspace lockfile. It copies compiled runtime files, validated official packs and their seed tool. The runtime user is non-root. Compose mounts application data at `/var/lib/kelana` and limits published access to a private loopback upstream. The image's health check confirms the listener is alive. Use `/api/health` through the HTTPS proxy for application readiness.

## Preflight

Record actual host CPU, RAM and concurrent services, free space on the image and data mounts, architecture, DNS ownership, TLS certificate renewal, upstream firewall rules, engine/OS patch status, and the time available to drain active rooms. Compare the release smoke footprint with that inventory and retain enough space for the live volume, known-good archive, and rollback copy. Production VPS and shared-service headroom require an operator check on the target host.

Use distinct staging and public Compose project names, ports, domains, environment files, and volumes. Keep both environment files outside the checkout with restricted permissions. See [runtime profiles](runtime-configuration.md) for the required variables. For staging set `KELANA_STAGING_DATABASE_PATH=/var/lib/kelana/game.sqlite`. Public uses `KELANA_DATABASE_PATH=/var/lib/kelana/game.sqlite` in its own volume. Set `KELANA_ENV` explicitly in both. The release image listens on port 8787 inside the container.

## Proxy

Set the configured proxy IP to the immediate peer that the container observes. For a host reverse proxy, verify the dedicated bridge gateway address and keep the container port bound to host loopback. Forward the canonical `Host` and overwrite `X-Forwarded-Proto` from the TLS connection. For example, an existing Nginx TLS virtual host can use:

```nginx
location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 75s;
}
```

The app emits SSE heartbeats on active streams. Check clean reconnect through the actual proxy after certificate and DNS setup. Leave the application upstream unreachable from the public network.

## Promotion

The release workflow builds and verifies the image on PRs and builds a commit-tagged archive on main. Download the exact artifact for the reviewed commit. Run `sha256sum -c SHA256SUMS`, load the image with `docker load -i kelana-ria-image.tar.gz`, and compare its image ID and revision label with `release.txt`. Retain the previous verified archive and the manifest of the active configuration. Cloud CI has no deploy step.

Set `KELANA_IMAGE` to the verified image ID, `KELANA_ENV_FILE` to the protected file, and `KELANA_BIND_PORT` to the separate upstream port. With owner approval and a maintenance window, start staging with `docker compose -p kelana-staging -f deploy/compose.yml up -d`. Verify health, catalog and live SSE reconnect through staging HTTPS. Public promotion follows the same commands under `kelana-public` after approval. Review [the official seed procedure](../../README.md) independently before running any seed action.

## Stop and rollback

1. Record the current image ID and validate the prior archive and its supported schema. Drain active rooms as agreed. Stop the application with `docker compose ... stop` before making a disposable storage copy. SIGTERM closes SSE and the HTTP listener, then SQLite resources. The Compose grace period is 25 seconds.
2. Keep the original volume intact. For a compatible code rollback, pin the previous image ID and trial it with an isolated restored copy of the stopped volume. For an incompatible schema, restore a pre-upgrade backup into a separate volume and reconcile post-backup writes before promotion. Use the [SQLite restore procedure](sqlite-recovery.md) and the approved retention policy in #289.
3. Run readiness, static PWA, room authorization and SSE reconnect checks on the restored instance. Promote it only after the operator verifies the data and receives owner approval. Avoid overlapping running writers on the same application volume.

## Local rehearsal

```sh
docker build --build-arg REVISION="$(git rev-parse HEAD)" -t kelana-ria:local .
node deploy/smoke.mjs kelana-ria:local
```

Pass a verified previous image as the second smoke argument to exercise a prior-image restore. The smoke uses unique disposable volumes and binds an ephemeral loopback port. It checks non-root execution, readiness, PWA routes, SQLite-backed room recovery, SSE restart and a stopped-volume restore. It prints the image size, process memory snapshot and active data size. It uses synthetic room data and carries no deployment or host-capacity evidence.
