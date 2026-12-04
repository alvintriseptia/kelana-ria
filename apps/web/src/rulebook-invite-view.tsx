import type { RulebookFormat } from "@kelana-ria/contracts";
import { PlayerLobby } from "./player-lobby";
import { FieldFeedbackActions, type FieldFeedbackAvailability } from "./field-feedback-entry";
import { InlineAlert } from "./ui/InlineAlert";
import "./player-toast.css";
import "./rulebook-invite.css";

const inviteErrors = {
  missing: "Ruang tidak ditemukan atau undangan sudah kedaluwarsa. Periksa kode atau minta tautan baru dari Host.",
  full: "Ruang sudah penuh. Coba lagi jika ada tempat kosong, atau minta Host membuat ruang baru.",
  closed: "Ruang sudah ditutup untuk pemain baru. Minta Host mengundangmu ke ruang baru.",
  error: "Undangan belum bisa dibuka. Periksa koneksi, lalu coba lagi.",
};

export function RulebookInviteView({
  format,
  roomCode,
  title,
  packId,
  state,
  playerName,
  joining = false,
  errorMessage,
  fieldFeedback,
  onNameChange,
  onConfirm,
  onRetry,
  onCancel,
}: {
  format: RulebookFormat;
  roomCode: string;
  title?: string;
  packId?: string;
  state: "loading" | "ready" | "missing" | "full" | "closed" | "error";
  playerName: string;
  joining?: boolean;
  errorMessage?: string;
  fieldFeedback?: FieldFeedbackAvailability;
  onNameChange: (name: string) => void;
  onConfirm: () => void;
  onRetry: () => void;
  onCancel: () => void;
}) {
  const ready = state === "ready";
  const unavailable = !ready && state !== "loading";
  const message = errorMessage ?? (unavailable ? inviteErrors[state] : undefined);

  return (
    <div
      class="rulebook-invite"
      data-testid="rulebook-invite"
      data-invite-state={state}
    >
      <PlayerLobby format={format} title={title ?? "Undangan Ruang"} packId={packId}
        headingId="rulebook-invite-heading" context="Undangan">
        <p class="rulebook-invite-code">Kode ruang <code>{roomCode}</code></p>
        <p class="rulebook-invite-status" role="status">
          {state === "loading" ? "Memeriksa ruang…" : ready ? "Ruang terbuka untuk pemain baru." : null}
        </p>
        <form
          class="rulebook-invite-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (ready && !joining) onConfirm();
          }}
        >
          {ready && (
            <label class="rulebook-invite-field">
              <span>Nama Pemain</span>
              <input
                id="rb-join-name"
                name="name"
                type="text"
                autocomplete="nickname"
                maxLength={32}
                placeholder="Mis. Dina"
                value={playerName}
                disabled={joining}
                onInput={(event) => onNameChange(event.currentTarget.value)}
              />
            </label>
          )}
          {message && <InlineAlert message={message} />}
          <div class="rulebook-invite-actions player-lobby-actions">
            {fieldFeedback && <FieldFeedbackActions roomCode={roomCode} {...fieldFeedback} />}
            <button
              type="button"
              class="secondary"
              data-action="cancel-invite"
              disabled={joining}
              onClick={onCancel}
            >
              {unavailable ? "Kembali ke Katalog" : "Batal"}
            </button>
            {ready && (
              <button
                id="rb-join-btn"
                type="submit"
                class="primary"
                data-action="join-room"
                disabled={joining}
              >
                {joining ? "Masuk…" : "Gabung Ruang"}
              </button>
            )}
            {unavailable && (
              <button type="button" class="primary" data-action="retry-invite" onClick={onRetry}>
                Coba Lagi
              </button>
            )}
          </div>
        </form>
      </PlayerLobby>
    </div>
  );
}
