import { useState } from "preact/hooks";
import type { ClaimSandboxAction, ClaimSandboxAuditEntry, ClaimSandboxView } from "@kelana-ria/contracts";
import { cardNames } from "./TabletopCardFace";
import { teamName } from "./tabletop-api";

type Props = {
  targets: NonNullable<ClaimSandboxView["facilitator"]>;
  paused: boolean;
  teams: { teamId: string }[];
  landmarks: { id: string; name: string }[];
  act: (type: string, fields: Record<string, unknown>) => Promise<boolean | undefined>;
  busy: boolean;
};

const labels: Record<ClaimSandboxAction["type"], string> = {
  pause: "Jeda waktu", resume: "Lanjutkan waktu", advance: "Majukan waktu",
  teleport: "Teleportasi", "grant-card": "Berikan kartu", "force-outcome": "Tetapkan hasil",
};

export function SandboxControls({ targets, paused, teams, landmarks, act, busy }: Props) {
  const [retry, setRetry] = useState<{ actionId: string; action: ClaimSandboxAction }>();
  const { attempts, drawableCards } = targets;
  const name = (id: string) => landmarks.find(point => point.id === id)?.name ?? id;
  async function send(command: NonNullable<typeof retry>) {
    const confirmed = await act("claim-sandbox-control", command);
    setRetry(confirmed === undefined ? command : undefined);
  }
  const apply = (action: ClaimSandboxAction) => void send({ actionId: crypto.randomUUID(), action });
  const teamSelect = () => <label>Tim<select name="team">
    {teams.map(({ teamId }) => <option value={teamId} key={teamId}>{teamName(teamId)}</option>)}
  </select></label>;

  return <details class="tabletop-menu sandbox-tools">
    <summary>Kontrol fasilitator Sandbox</summary>
    {retry && <div class="tabletop-actions">
      <p role="status">Status aksi belum terkonfirmasi.</p>
      <button class="secondary" type="button" disabled={busy} onClick={() => void send(retry)}>Coba konfirmasi lagi</button>
    </div>}
    <fieldset class="sandbox-control-forms" disabled={busy || Boolean(retry)} aria-label="Aksi uji">
      <button class="secondary" type="button" onClick={() => apply({ type: paused ? "resume" : "pause" })}>
        {paused ? labels.resume : labels.pause}
      </button>
      {paused && <form class="tabletop-actions" onSubmit={event => {
        event.preventDefault();
        const seconds = Number(new FormData(event.currentTarget).get("seconds"));
        apply({ type: "advance", durationMs: seconds * 1000 });
      }}>
        <label>Waktu maju (detik)<input name="seconds" type="number" min="1" step="1" defaultValue="30" required /></label>
        <button type="submit" class="secondary">{labels.advance}</button>
      </form>}
      <form class="tabletop-actions" aria-label="Teleportasi" onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        apply({ type: "teleport", teamId: String(fields.get("team")), landmarkId: String(fields.get("landmark")) });
      }}>
        {teamSelect()}
        <label>Tujuan<select name="landmark">{landmarks.map(point =>
          <option value={point.id} key={point.id}>{point.name}</option>)}</select></label>
        <button type="submit" class="secondary">{labels.teleport}</button>
      </form>
      <form class="tabletop-actions" aria-label="Berikan kartu" onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        apply({ type: "grant-card", teamId: String(fields.get("team")), instanceId: String(fields.get("card")) });
      }}>
        {teamSelect()}
        <label>Kartu dari tumpukan tarik<select name="card" required>
          <option value="">Pilih kartu</option>
          {drawableCards.map(card => <option key={card.instanceId} value={card.instanceId}>
            {cardNames[card.cardType]} · {card.instanceId}
          </option>)}
        </select></label>
        <button type="submit" class="secondary" disabled={!drawableCards.length}>{labels["grant-card"]}</button>
      </form>
      <form class="tabletop-actions" aria-label="Tetapkan hasil" onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const target = attempts.find(item => item.attemptId === fields.get("attempt"));
        if (target) apply({
          type: "force-outcome", teamId: target.teamId, attemptId: target.attemptId, success: fields.get("result") === "success",
        });
      }}>
        <label>Tantangan aktif<select name="attempt" required>
          <option value="">{attempts.length ? "Pilih percobaan" : "Belum ada percobaan aktif"}</option>
          {attempts.map(attempt => <option key={attempt.attemptId} value={attempt.attemptId}>
            {teamName(attempt.teamId)} · {name(attempt.landmarkId)}
          </option>)}
        </select></label>
        <label>Hasil<select name="result"><option value="success">Berhasil</option><option value="failure">Gagal</option></select></label>
        <button type="submit" class="secondary" disabled={!attempts.length}>{labels["force-outcome"]}</button>
      </form>
    </fieldset>
  </details>;
}

export function SandboxAudit({ audit, deadline, name }: { audit: ClaimSandboxAuditEntry[]; deadline: number; name: (id: string) => string }) {
  return <details class="tabletop-menu">
    <summary>Riwayat kontrol Sandbox ({audit.length})</summary>
    <ol class="sandbox-audit">{audit.map(({ action, actionId, gameAt, resultingGameAt }) => <li key={actionId}>
      {labels[action.type]} · {Math.ceil((deadline - gameAt) / 1000)} detik tersisa
      {"teamId" in action && ` · ${teamName(action.teamId)}`}
      {action.type === "advance" && ` · +${(resultingGameAt - gameAt) / 1000} detik`}
      {action.type === "teleport" && ` · ${name(action.landmarkId)}`}
      {action.type === "grant-card" && ` · ${action.instanceId}`}
      {action.type === "force-outcome" && <> · {action.success ? "Berhasil" : "Gagal"} · Percobaan <code>{action.attemptId}</code></>}
    </li>)}</ol>
  </details>;
}
