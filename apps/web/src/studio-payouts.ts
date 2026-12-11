import type {
  CommunityLedgerSummary,
  CommunityPayoutChannel,
  CommunityPayoutRequest,
  CommunityPayoutStatus,
} from "@kelana-ria/contracts";
import { escapeText } from "./escape-text";
import "./studio-payouts.css";

const endpoint = "/api/rulebooks/payouts";
const dateTime = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

const statusLabels: Record<CommunityPayoutStatus | "all", string> = {
  pending: "Menunggu",
  paid: "Selesai",
  rejected: "Ditolak",
  canceled: "Dibatalkan",
  all: "Semua",
};

const channelLabels: Record<CommunityPayoutChannel, string> = {
  "bank-transfer": "Transfer Bank",
  "e-wallet": "E-Wallet",
  other: "Lainnya",
};

const errors: Record<string, string> = {
  "payout-operator-only": "Hanya akun Resmi atau Admin yang dapat memproses pencairan komunitas.",
  "payout-not-found": "Pengajuan pencairan tidak ditemukan.",
  "invalid-payout-status": "Status pencairan sudah berubah. Muat ulang daftar.",
  "invalid-payout-resolution": "Isi referensi transfer atau alasan penolakan dengan lengkap.",
  "auth-required": "Masuk lagi untuk membuka antrean pencairan.",
};

function idr(amount: number): string {
  return `Rp ${Math.round(amount).toLocaleString("id-ID")}`;
}

export function mountStudioPayouts(root: HTMLElement): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  let filter: CommunityPayoutStatus | "all" = "pending";
  let payouts: CommunityPayoutRequest[] = [];
  let ledgers: CommunityLedgerSummary[] = [];
  let loading = true;
  let busy = false;
  let notice = "";
  let errored = false;
  let activeDialog: HTMLDialogElement | null = null;

  function closeDialog() {
    const dialog = activeDialog;
    activeDialog = null;
    if (dialog?.open) dialog.close();
    dialog?.remove();
  }

  signal.addEventListener("abort", closeDialog);

  function showNotice(message: string, error = false) {
    notice = message;
    errored = error;
    const region = root.querySelector<HTMLElement>("[data-payouts-status]");
    if (region) {
      region.textContent = message;
      region.dataset.error = String(error);
    }
  }

  function render() {
    if (signal.aborted) return;
    closeDialog();
    const visible = filter === "all" ? payouts : payouts.filter(item => item.status === filter);
    const totalPending = payouts.filter(item => item.status === "pending").reduce((s, i) => s + i.amountIdr, 0);
    const totalPaid = payouts.filter(item => item.status === "paid").reduce((s, i) => s + i.amountIdr, 0);
    const totalAvailable = ledgers.reduce((s, item) => s + item.availableBalanceIdr, 0);

    root.innerHTML = `<section class="rb-card studio-payouts" data-testid="studio-payouts-panel">
      <div class="studio-payouts-head">
        <div>
          <h3>Antrean Pencairan Komunitas</h3>
          <p class="studio-payouts-lead">Semua pembayaran pembeli masuk ke akun merchant Kelana Ria. Proses transfer manual ke rekening/tujuan penerima komunitas, lalu tandai selesai bersama referensi transfer.</p>
        </div>
        <button type="button" class="secondary" data-payout-action="refresh" ${busy || loading ? "disabled" : ""}>Muat ulang</button>
      </div>
      <div class="studio-payouts-stats">
        <div class="studio-stat-box"><small>Menunggu Transfer</small><strong>${idr(totalPending)}</strong></div>
        <div class="studio-stat-box"><small>Sudah Ditransfer</small><strong>${idr(totalPaid)}</strong></div>
        <div class="studio-stat-box"><small>Saldo Tersedia Komunitas</small><strong>${idr(totalAvailable)}</strong></div>
      </div>
      <p class="studio-payouts-notice" data-payouts-status data-error="${errored}" role="status">${escapeText(notice)}</p>
      <div class="studio-section-tabs studio-payouts-tabs" role="group" aria-label="Filter status pencairan">
        ${(["pending", "paid", "rejected", "all"] as const).map(key => {
          const count = key === "all" ? payouts.length : payouts.filter(item => item.status === key).length;
          return `<button type="button" data-payout-filter="${key}" aria-pressed="${filter === key}">${statusLabels[key]} (${count})</button>`;
        }).join("")}
      </div>
      ${loading
        ? '<p role="status">Memuat antrean pencairan…</p>'
        : visible.length === 0
          ? '<p class="studio-payouts-empty">Belum ada pengajuan pencairan pada filter ini.</p>'
          : `<ul class="studio-payouts-list">${visible.map(item => `<li class="studio-payout-card" data-payout-id="${escapeText(item.payoutId)}">
              <div class="studio-payout-card-head">
                <div>
                  <strong>${escapeText(item.communityName)}</strong>
                  <small><code>/komunitas/${escapeText(item.communitySlug)}</code> · Pengajuan <code>${escapeText(item.payoutId)}</code></small>
                </div>
                <span class="studio-payout-badge" data-payout-state="${item.status}">${statusLabels[item.status]}</span>
              </div>
              <div class="studio-payout-amount">${idr(item.amountIdr)}</div>
              <dl class="studio-payout-meta">
                <div><dt>Penerima</dt><dd>${escapeText(item.recipientLabel)} (${escapeText(channelLabels[item.payoutChannel])})</dd></div>
                <div><dt>Tujuan &amp; Catatan</dt><dd>${escapeText(item.recipientNote)}</dd></div>
                <div><dt>Diajukan oleh</dt><dd>${escapeText(item.requestedByName)} · ${escapeText(dateTime.format(item.requestedAt))} WIB</dd></div>
                ${item.resolvedAt ? `<div><dt>Diproses oleh</dt><dd>${escapeText(item.resolvedByName ?? "Operator")} · ${escapeText(dateTime.format(item.resolvedAt))} WIB</dd></div>` : ""}
                ${item.transferReference ? `<div><dt>Referensi transfer</dt><dd><code>${escapeText(item.transferReference)}</code></dd></div>` : ""}
                ${item.resolutionNote ? `<div><dt>Catatan</dt><dd>${escapeText(item.resolutionNote)}</dd></div>` : ""}
              </dl>
              ${item.status === "pending" ? `<div class="studio-payout-actions">
                <button type="button" class="primary" data-payout-action="mark-paid" data-payout-id="${escapeText(item.payoutId)}" ${busy ? "disabled" : ""}>Tandai Ditransfer</button>
                <button type="button" class="secondary studio-payout-reject" data-payout-action="reject" data-payout-id="${escapeText(item.payoutId)}" ${busy ? "disabled" : ""}>Tolak</button>
              </div>` : ""}
            </li>`).join("")}</ul>`}
    </section>`;
  }

  async function load() {
    loading = true;
    render();
    try {
      const res = await fetch(`${endpoint}?status=all`, { signal });
      const data = await res.json().catch(() => ({})) as {
        ok?: boolean;
        error?: string;
        payouts?: CommunityPayoutRequest[];
        ledgers?: CommunityLedgerSummary[];
      };
      if (signal.aborted) return;
      if (!res.ok) {
        showNotice(errors[data.error ?? ""] ?? "Daftar pencairan belum bisa dimuat.", true);
      } else {
        payouts = data.payouts ?? [];
        ledgers = data.ledgers ?? [];
      }
    } catch {
      if (!signal.aborted) showNotice("Koneksi terganggu. Coba muat ulang.", true);
    } finally {
      loading = false;
      render();
    }
  }

  function openResolveDialog(item: CommunityPayoutRequest, decision: "mark-paid" | "reject", trigger: HTMLButtonElement) {
    closeDialog();
    const isPaid = decision === "mark-paid";
    const dialog = document.createElement("dialog");
    dialog.className = "studio-modal studio-payout-dialog";
    dialog.setAttribute("aria-labelledby", "payout-dialog-title");
    dialog.innerHTML = `<form data-payout-resolve>
      <h3 id="payout-dialog-title">${isPaid ? "Tandai Pencairan Selesai" : "Tolak Pengajuan Pencairan"}</h3>
      <p>${escapeText(item.communityName)} · <strong>${idr(item.amountIdr)}</strong> ke ${escapeText(item.recipientLabel)} (${escapeText(channelLabels[item.payoutChannel])}).</p>
      ${isPaid
        ? `<label class="rb-field"><span>Referensi transfer manual</span><input name="transferReference" required minlength="2" maxlength="120" placeholder="Mis. TRF-BCA-20261206-01" autofocus></label>
           <label class="rb-field"><span>Catatan tambahan (opsional)</span><textarea name="resolutionNote" maxlength="240" rows="2"></textarea></label>`
        : `<label class="rb-field"><span>Alasan penolakan</span><textarea name="resolutionNote" required minlength="2" maxlength="240" rows="3" placeholder="Jelaskan alasan agar pemilik komunitas dapat memperbaiki pengajuan." autofocus></textarea></label>`}
      <p class="studio-payouts-notice" data-dialog-error data-error="true" role="alert" hidden></p>
      <div class="studio-payout-dialog-actions">
        <button type="button" class="secondary" data-dialog-cancel>Batal</button>
        <button type="submit" class="${isPaid ? "primary" : "studio-danger-btn"}">${isPaid ? "Konfirmasi Ditransfer" : "Tolak Pengajuan"}</button>
      </div>
    </form>`;
    activeDialog = dialog;
    root.append(dialog);
    dialog.addEventListener("close", () => {
      if (activeDialog === dialog) activeDialog = null;
      dialog.remove();
      if (trigger.isConnected) trigger.focus();
    }, { once: true });
    dialog.querySelector("[data-dialog-cancel]")?.addEventListener("click", () => dialog.close());
    dialog.querySelector<HTMLFormElement>("[data-payout-resolve]")?.addEventListener("submit", event => {
      event.preventDefault();
      if (busy) return;
      const form = event.currentTarget as HTMLFormElement;
      if (!form.reportValidity()) return;
      const fields = new FormData(form);
      const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
      const errEl = dialog.querySelector<HTMLElement>("[data-dialog-error]");
      busy = true;
      if (submitBtn) submitBtn.disabled = true;
      void (async () => {
        try {
          const res = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              type: decision,
              payoutId: item.payoutId,
              transferReference: String(fields.get("transferReference") ?? "").trim(),
              resolutionNote: String(fields.get("resolutionNote") ?? "").trim(),
            }),
            signal,
          });
          const data = await res.json().catch(() => ({})) as {
            ok?: boolean;
            error?: string;
            payout?: CommunityPayoutRequest;
            ledger?: CommunityLedgerSummary;
          };
          if (signal.aborted) return;
          if (!res.ok || !data.payout) {
            if (errEl) {
              errEl.hidden = false;
              errEl.textContent = errors[data.error ?? ""] ?? "Gagal memproses pencairan.";
            }
            return;
          }
          payouts = payouts.map(entry => entry.payoutId === data.payout!.payoutId ? data.payout! : entry);
          if (data.ledger) {
            ledgers = [...ledgers.filter(l => l.communitySlug !== data.ledger!.communitySlug), data.ledger];
          }
          notice = isPaid
            ? `Pencairan ${item.communityName} (${idr(item.amountIdr)}) ditandai selesai ditransfer.`
            : `Pengajuan ${item.communityName} ditolak; saldo dikembalikan ke Saldo Tersedia.`;
          errored = false;
          dialog.close();
          render();
        } catch {
          if (!signal.aborted && errEl) {
            errEl.hidden = false;
            errEl.textContent = "Koneksi terganggu. Coba lagi.";
          }
        } finally {
          busy = false;
          if (submitBtn?.isConnected) submitBtn.disabled = false;
        }
      })();
    });
    dialog.showModal();
  }

  root.addEventListener("click", event => {
    const filterBtn = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>("button[data-payout-filter]");
    if (filterBtn && !busy) {
      const next = filterBtn.dataset.payoutFilter as CommunityPayoutStatus | "all" | undefined;
      if (next) {
        filter = next;
        render();
        root.querySelector<HTMLButtonElement>(`button[data-payout-filter="${filter}"]`)?.focus();
      }
      return;
    }
    const actionBtn = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>("button[data-payout-action]");
    if (!actionBtn || busy || loading) return;
    const action = actionBtn.dataset.payoutAction;
    if (action === "refresh") {
      void load();
    } else if ((action === "mark-paid" || action === "reject") && actionBtn.dataset.payoutId) {
      const item = payouts.find(entry => entry.payoutId === actionBtn.dataset.payoutId);
      if (item) openResolveDialog(item, action, actionBtn);
    }
  }, { signal });

  void load();
  return () => {
    closeDialog();
    controller.abort();
  };
}
