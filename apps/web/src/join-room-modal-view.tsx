import type { AuthMeReply, ClaimRoomInvitation, RulebookFormat } from "@kelana-ria/contracts";
import { useSignal } from "@preact/signals";
import { useLayoutEffect, useRef } from "preact/hooks";
import { tabletopLink } from "./claim/tabletop-api";
import { resolveDefaultPlayerName, saveRememberedGuestName } from "./guest-name";
import { fetchApiJson, resolvePlayerError, type PlayerErrorTone } from "./player-errors";
import { Dialog } from "./ui/Dialog";
import { mountPreactOverlay } from "./ui/mount";

export type OpenJoinRoomModalOptions = {
  signal: AbortSignal;
  authState: AuthMeReply | null;
  onJoined: (format: RulebookFormat, roomCode: string) => void;
  onClaimInvite?: (url: string) => void;
};

const toneIcons: Record<PlayerErrorTone, string> = {
  warn: "▲",
  error: "◆",
  info: "●",
};

function JoinRoomModal({
  authState,
  parentSignal,
  onJoined,
  onClaimInvite,
  onClose,
}: {
  authState: AuthMeReply | null;
  parentSignal: AbortSignal;
  onJoined: (format: RulebookFormat, roomCode: string) => void;
  onClaimInvite?: (url: string) => void;
  onClose: (restoreFocus?: boolean) => void;
}) {
  const codeDraft = useSignal("");
  const nameDraft = useSignal(resolveDefaultPlayerName(authState?.user?.displayName, ""));
  const joining = useSignal(false);
  const modalError = useSignal<{ message: string; tone: PlayerErrorTone; field?: "name" } | null>(null);
  const codeInputRef = useRef<HTMLInputElement | null>(null);
  const submitAbortRef = useRef<AbortController | null>(null);

  useLayoutEffect(() => {
    codeInputRef.current?.focus({ preventScroll: true });
    return () => {
      submitAbortRef.current?.abort();
    };
  }, []);

  async function handleSubmit(event: Event) {
    event.preventDefault();
    if (joining.value) return;

    const normalizedCode = codeDraft.value.trim().replace(/\s+/g, "").toUpperCase();
    codeDraft.value = normalizedCode;
    if (!normalizedCode) {
      const resolved = resolvePlayerError("join-code-required", {
        surface: "lobby",
        action: "join-room",
      });
      modalError.value = { message: resolved.message, tone: resolved.tone };
      codeInputRef.current?.focus({ preventScroll: true });
      return;
    }

    const chosenName =
      nameDraft.value.trim() || resolveDefaultPlayerName(authState?.user?.displayName, "Pemain");
    joining.value = true;
    modalError.value = null;

    const requestAbort = new AbortController();
    submitAbortRef.current = requestAbort;
    const onParentAbort = () => requestAbort.abort();
    parentSignal.addEventListener("abort", onParentAbort, { once: true });

    try {
      if (normalizedCode.startsWith("C-")) {
        const { ok, data } = await fetchApiJson<{ invitation?: ClaimRoomInvitation }>(
          `/api/rulebooks/claim-team/invites/${encodeURIComponent(normalizedCode)}`, { signal: requestAbort.signal },
        );
        if (requestAbort.signal.aborted) return;
        if (!ok || !data.invitation) {
          modalError.value = { message: "Kode undangan tidak tersedia atau sudah kedaluwarsa. Periksa kode atau minta tautan baru.", tone: "warn" };
          return;
        }
        const href = tabletopLink(data.invitation, true);
        onClose(false);
        if (onClaimInvite) onClaimInvite(href);
        else location.assign(href);
        return;
      }
      const { ok, status, data } = await fetchApiJson<{
        ok?: boolean;
        format?: RulebookFormat;
        roomCode?: string;
        error?: string;
      }>("/api/rulebooks", {
        signal: requestAbort.signal,
        body: { type: "join-room", roomCode: normalizedCode, name: chosenName },
      });
      if (requestAbort.signal.aborted) return;
      if (!ok || !data.ok || !data.format) {
        const resolved = resolvePlayerError(
          { error: data.error ?? "room-not-found", status },
          { surface: "lobby", action: "join-room", target: normalizedCode },
        );
        modalError.value = { message: resolved.message, tone: resolved.tone,
          ...(resolved.code === "invalid-seat-name" && { field: "name" }) };
        return;
      }
      if (!authState?.authenticated) saveRememberedGuestName(chosenName);
      const targetCode = data.roomCode ?? normalizedCode;
      onClose(false);
      onJoined(data.format, targetCode);
    } catch (error) {
      if (!requestAbort.signal.aborted) {
        const resolved = resolvePlayerError(error, {
          surface: "lobby",
          action: "join-room",
          target: normalizedCode,
        });
        modalError.value = { message: resolved.message, tone: resolved.tone };
      }
    } finally {
      parentSignal.removeEventListener("abort", onParentAbort);
      if (!requestAbort.signal.aborted) {
        joining.value = false;
        codeInputRef.current?.focus({ preventScroll: true });
      }
    }
  }

  const err = modalError.value;
  const errorNode = err && (
    <p id="join-room-error" class={`pt-inline-alert pt-inline-alert--${err.tone}`} role="alert"
      aria-atomic="true" data-testid="join-modal-alert">
      <span class="pt-inline-alert-mark" aria-hidden="true">{toneIcons[err.tone]}</span>
      <span>{err.message}</span>
    </p>
  );
  return (
    <Dialog
      titleId="cat-join-title"
      title="Gabung Ruang"
      testId="join-room-modal"
      closeLabel="Tutup dialog gabung ruang"
      closeDisabled={joining.value}
      onClose={() => onClose(true)}
    >
      <p class="cat-modal-note">
        Masukkan kode undangan dari penyelenggara.
      </p>
      <form class="cat-modal-form" data-join-form onSubmit={(event) => void handleSubmit(event)}>
        <label class="cat-modal-field">
          <span>Kode Ruang</span>
          <input
            ref={codeInputRef}
            id="cat-join-code"
            class="cat-modal-code-input"
            name="roomCode"
            type="text"
            autocomplete="off"
            placeholder="C-…, RC-…, atau RB-…"
            value={codeDraft.value}
            required
            disabled={joining.value}
            onInput={(event) => {
              const input = event.currentTarget;
              const cleaned = input.value.replace(/\s+/g, "").toUpperCase();
              codeDraft.value = cleaned;
              if (input.value !== cleaned) input.value = cleaned;
            }}
            aria-describedby={err && !err.field ? "join-room-error" : undefined}
          />
        </label>
        {!err?.field && errorNode}
        {!codeDraft.value.startsWith("C-") && <label class="cat-modal-field">
          <span>Nama Pemain</span>
          <input
            id="cat-join-name"
            name="name"
            type="text"
            maxLength={32}
            placeholder="Mis. Dina"
            value={nameDraft.value}
            disabled={joining.value}
            onInput={(event) => {
              nameDraft.value = event.currentTarget.value;
            }}
            aria-describedby={err?.field ? "join-room-error" : undefined}
          />
        </label>}
        {err?.field && errorNode}
        <div class="cat-modal-actions">
          <button
            type="button"
            class="secondary"
            disabled={joining.value}
            onClick={() => onClose(true)}
          >
            Batal
          </button>
          <button
            type="submit"
            class="primary"
            data-testid="join-modal-submit"
            disabled={joining.value}
          >
            {joining.value ? "Masuk…" : "Gabung Ruang"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function openJoinRoomModalView(options: OpenJoinRoomModalOptions): () => void {
  return mountPreactOverlay(
    (close) => (
      <JoinRoomModal
        authState={options.authState}
        parentSignal={options.signal}
        onJoined={options.onJoined}
        onClaimInvite={options.onClaimInvite}
        onClose={close}
      />
    ),
    { signal: options.signal },
  );
}
