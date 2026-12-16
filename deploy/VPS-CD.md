# VPS continuous deployment (configuration pending)

This is a proposed host integration for the existing Release image workflow. It sends the archived, tested Docker image rather than building on the VPS. The automatic trigger is **disabled** until the repository variable `KELANA_AUTO_DEPLOY` is set to `true`. No live staging host configuration, SSH credentials or backup hooks have been provisioned by this change.

## Establish the actual Compose configuration

On the VPS, start with the read-only command `docker compose ls`. In the actual project directory, get `docker compose config --services` and `docker compose ps`. Inspect the Compose file and mount configuration privately. Verify project name, file path, environment file, local upstream port, current image architecture and storage. The receiver assumes a single existing app container and a service whose image can be overridden with `KELANA_IMAGE`, as in [compose.yml](compose.yml). Adapt it to the actual staging Compose definition before installing. Do not change the Compose project, data mount, proxy, runtime profile or existing environment file merely to adopt this pipeline.

## Provision a restricted deployment path

After reviewing the actual server:

- Install a reviewed, operator-owned copy of `receive-release.sh` at a fixed server path. Configure an SSH deployment identity whose dedicated authorized key is restricted to that receiver (OpenSSH `restrict,command="/usr/local/bin/kelana-receive-release"`). Avoid configuring password authentication or root SSH for this workflow. A Docker-capable identity can have root-equivalent power, so treat this as production privilege and protect the receiver, config, and GitHub environment accordingly.
- Verify the SSH server's host key independently with the operator. Pin the exact known-hosts entry including the port for nonstandard SSH ports.
- Prepare the protected, operator-owned `/etc/kelana-deploy.conf`. It is a trusted shell configuration file. Values are the **existing** staging settings, not example defaults:
  - KELANA_COMPOSE_FILES (Bash array of absolute paths in the existing order)
  - KELANA_COMPOSE_PROJECT_DIR (existing project working directory)
    The operator reports `kelana-staging` uses `/opt/kelana-staging/compose.yml` and `/opt/kelana-staging/compose.tencent.yml` in that order. Preserve this pair.
  - KELANA_PROJECT (existing project name)
  - KELANA_SERVICE (existing application service)
  - KELANA_DEPLOY_DIR (private release state and temporary archive directory)
  - KELANA_ENV_FILE and KELANA_BIND_PORT
  - KELANA_COMPOSE_ENV_FILE (existing Compose interpolation file, if needed)
  - KELANA_PRE_DEPLOY_HOOK (absolute path to the existing, reviewed operator maintenance, backup and compatibility check)
  - KELANA_ALLOW_STAGING_DEPLOY_WITHOUT_BACKUP (defaults to `false`; set to `true` only as an explicit owner decision for the existing `kelana-staging` project and `kelana` service, when no hook is configured)
- Confirm any configured hook propagates failures, handles the approved maintenance window and preserves data according to [SQLite recovery](../docs/qa/sqlite-recovery.md). The receiver requires this hook by default; the staging-only opt-out does **not** ignore a configured hook or its failure. When the owner explicitly elects to operate this staging project without a backup, keep the decision in the protected host configuration (not a GitHub variable), allow the maintenance interruption and review schema compatibility before each promotion. The workflow logs the opt-out and does not create a database backup or assert database compatibility. A code rollback needs a compatible schema and a previously verified image; without a backup, an incompatible migration may be irreversible. The receiver retains the previous image reference and never deletes or restores a live volume automatically. This opt-out does not apply to any other project or service.
- Choose how the existing host configuration records the active image reference for manual restarts. The receiver records the verified active revision in `last-release` (and a failed attempt in `pending-release`). Reconcile existing Compose interpolation or manual tooling with that record during installation; do not leave manual Compose commands pointing to a stale image.

## GitHub configuration

Use the staging Environment, restrict it to main, and store the following values in environment secrets. Do not put them in the repository or chat.

| Name | Setting |
| --- | --- |
| VPS_HOST | Hostname or IPv4 address reachable by the GitHub runner |
| VPS_USER | Restricted deployment SSH account |
| VPS_SSH_KEY | Dedicated private key |
| VPS_KNOWN_HOSTS | Independently verified host key entry |
| VPS_PORT | Repository or environment variable, defaults to 22 |
| KELANA_AUTO_DEPLOY | Repository variable, initially unset |

Use Actions → Deploy release image to VPS → Run workflow (main) and enter the successful release run ID. For the previous demo release, this is `49263159203` (commit `44bde4be393e8de86c1d32111aca3879f0902e8e`), provided that the artifact has not expired. The workflow verifies that the chosen run is an official successful main push, checks the selected commit is in main history, downloads the matching artifact, and checks its checksum before connecting to the server. No new image build is needed for this path. Run it once with the operator available and verify the running image, mount, API health, catalog, and demo in the real environment.

After successful rehearsal and agreement on maintenance and backup behavior (including any explicit staging-only opt-out and its risk), set the repository variable `KELANA_AUTO_DEPLOY=true`. Only then will a successful Release image workflow for the current main commit trigger automatic CD. A newer main revision prevents stale automatic promotion. A dedicated concurrency group and the host lock serialize deployment. Explicitly selected older artifacts require the operator to check compatibility before promotion.

When a deployment fails, read the workflow and host logs, inspect the running container and pending release file, and follow [the documented recovery process](../docs/qa/deployment-package.md#stop-and-rollback). Do not run a volume deletion, apply a database restore or retry incompatible images automatically. Restrict access to host logs and the configuration file.
