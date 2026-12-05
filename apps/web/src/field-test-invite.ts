import type { CommunityFieldInvitationPreview, RulebookFormat } from "@kelana-ria/contracts";
import { escapeText } from "./escape-text";
import { formatHeroCardSvg } from "./format-art";
import { fetchApiJson } from "./player-errors";
import "./rulebook-invite.css";
import "./field-test-invite.css";

type FieldInviteOptions = {
  token: string;
  openRoom: (format: RulebookFormat, roomCode: string) => void;
  signal: AbortSignal;
};

const endpoint = "/api/rulebooks/field-tests";
const invitationDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" });
const unavailable: Record<string, string> = {
  "field-invite-unavailable": "Tautan undangan sudah tidak berlaku. Minta tautan baru dari penyelenggara.",
  "field-room-closed": "Ruang ini sudah ditutup untuk peserta baru. Hubungi penyelenggara.",
  "field-test-stopped": "Penyelenggara sudah menghentikan uji lapangan ini.",
  "room-already-started": "Uji di ruang ini sudah dimulai. Minta penyelenggara mengundangmu ke ruang lain.",
  "room-full": "Ruang sudah penuh. Hubungi penyelenggara atau coba lagi jika ada tempat kosong.",
};

function renderInvitation(invite: CommunityFieldInvitationPreview) {
  return `<div class="rulebook-invite-room">
    <span class="rulebook-invite-art" aria-hidden="true">${formatHeroCardSvg(invite.format)}</span>
    <div class="rulebook-invite-details">
      <p>${invite.format === "hide-and-seek" ? "Hide &amp; Seek" : "Claim the City"}</p>
      <h2>${escapeText(invite.title)}</h2>
      <p>${escapeText(invite.label)}</p>
      <p class="field-invite-host">${escapeText(invite.communityName)}</p>
    </div>
  </div>
  <section class="field-invite-safety" aria-labelledby="field-invite-safety-heading">
    <h3 id="field-invite-safety-heading">Sebelum berangkat</h3>
    <dl>
      <dt>Kontak penyelenggara</dt><dd>${escapeText(invite.organizerContact)}</dd>
      <dt>Rencana cuaca atau penutupan</dt><dd>${escapeText(invite.weatherPlan)}</dd>
      <dt>Cara berhenti atau keluar</dt><dd>${escapeText(invite.stopPlan)}</dd>
    </dl>
  </section>
  <form class="rulebook-invite-form">
    <p id="field-invite-terms">Keikutsertaan sukarela dan gratis. Permainan berlangsung di lokasi dan memakai GPS perangkat. Hasil uji tetap privat.${invite.metricsVersion === 1
      ? " Aktivitas permainan, check-in landmark publik, dan jenis gangguan dicatat selama 30 hari. Penyelenggara melihat ringkasan kelompok. Catatan uji tidak menyimpan koordinat, jawaban, atau foto."
      : ""}</p>
    <label class="field-invite-consent">
      <input type="checkbox" name="consent" required aria-describedby="field-invite-terms" aria-controls="field-invite-participant">
      <span>Saya memahami rencana lapangan dan setuju ikut uji ini dengan GPS perangkat.</span>
    </label>
    <div id="field-invite-participant" hidden>
      <label class="rulebook-invite-field"><span>Nama pemain</span>
        <input type="text" name="name" maxlength="32" required disabled autocomplete="nickname" placeholder="Mis. Dina">
      </label>
      <div class="rulebook-invite-actions"><button type="submit" class="primary">Gabung ruang</button></div>
    </div>
  </form>
  <p class="rulebook-invite-status">Tautan berlaku hingga ${invitationDate.format(invite.expiresAt)} (waktu perangkat).</p>`;
}

export async function mountFieldTestInvite(root: HTMLElement, { token, openRoom, signal }: FieldInviteOptions): Promise<void> {
  if (signal.aborted) return;
  let joining = false;
  root.innerHTML = `<section class="rulebook-invite field-test-invite" aria-labelledby="field-invite-heading" data-testid="field-test-invite">
    <header class="page-header">
      <h1 class="page-title" id="field-invite-heading" tabindex="-1">Undangan Uji Lapangan</h1>
      <div class="page-header-actions"><a href="/catalog" class="field-invite-back">Kembali ke katalog</a></div>
    </header>
    <div class="field-invite-content" data-invite-content></div>
    <p class="field-invite-status" data-invite-status role="status"></p>
    <p class="field-invite-error" data-invite-error role="alert"></p>
  </section>`;
  const heading = root.querySelector<HTMLElement>("#field-invite-heading")!;
  const content = root.querySelector<HTMLElement>("[data-invite-content]")!;
  const status = root.querySelector<HTMLElement>("[data-invite-status]")!;
  const error = root.querySelector<HTMLElement>("[data-invite-error]")!;

  async function preview() {
    if (signal.aborted) return;
    heading.focus({ preventScroll: true });
    content.replaceChildren();
    error.textContent = "";
    if (!token) {
      error.textContent = "Tautan undangan belum lengkap. Minta tautan baru dari penyelenggara.";
      return;
    }
    status.textContent = "Memeriksa undangan…";
    try {
      const { ok, data } = await fetchApiJson<{ ok?: boolean; invitation?: CommunityFieldInvitationPreview; error?: string }>(
        endpoint, { body: { type: "preview-invite", token }, signal, cache: "no-store" },
      );
      if (signal.aborted) return;
      if (ok && data.ok && data.invitation) {
        content.innerHTML = renderInvitation(data.invitation);
      } else if (data.error && unavailable[data.error]) {
        error.textContent = unavailable[data.error];
      } else {
        showPreviewRetry();
      }
    } catch {
      if (!signal.aborted) showPreviewRetry();
    } finally {
      if (!signal.aborted) status.textContent = "";
    }
  }

  function showPreviewRetry() {
    error.textContent = "Undangan belum bisa dibuka. Periksa koneksi, lalu coba lagi.";
    content.innerHTML = '<div class="rulebook-invite-actions"><button type="button" class="secondary" data-invite-retry>Coba lagi</button></div>';
  }

  async function join(form: HTMLFormElement) {
    if (joining || signal.aborted) return;
    const fields = new FormData(form);
    if (!fields.has("consent")) return;
    const nameInput = form.elements.namedItem("name") as HTMLInputElement;
    const name = nameInput.value.trim();
    if (!name) {
      nameInput.setCustomValidity("Masukkan nama pemain.");
      nameInput.reportValidity();
      return;
    }
    joining = true;
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    const consent = form.elements.namedItem("consent") as HTMLInputElement;
    button.disabled = true;
    nameInput.readOnly = true;
    consent.disabled = true;
    button.textContent = "Bergabung…";
    status.textContent = "Meminta tempat di ruang uji…";
    error.textContent = "";
    try {
      const { ok, data } = await fetchApiJson<{ ok?: boolean; roomCode?: string; format?: RulebookFormat; error?: string }>(
        endpoint, { body: { type: "join", token, name, consent: true }, signal },
      );
      if (signal.aborted) return;
      if (ok && data.ok && data.format && data.roomCode) {
        openRoom(data.format, data.roomCode);
        return;
      }
      if (data.error === "field-invite-unavailable" || data.error === "field-test-stopped" || data.error === "field-room-closed" || data.error === "room-already-started") {
        content.replaceChildren();
        heading.focus();
      }
      error.textContent = unavailable[data.error ?? ""] ?? "Belum bisa bergabung. Periksa namamu, lalu coba lagi.";
    } catch {
      if (!signal.aborted) error.textContent = "Koneksi terganggu. Coba gabung lagi untuk memeriksa tempatmu.";
    } finally {
      joining = false;
      if (!signal.aborted) {
        button.disabled = false;
        nameInput.readOnly = false;
        consent.disabled = false;
        button.textContent = "Gabung ruang";
        status.textContent = "";
      }
    }
  }

  content.addEventListener("click", event => {
    if ((event.target as HTMLElement).closest("[data-invite-retry]")) void preview();
  }, { signal });
  content.addEventListener("change", event => {
    const checkbox = event.target as HTMLInputElement;
    if (checkbox.name === "consent") {
      const participant = content.querySelector<HTMLElement>("#field-invite-participant")!;
      participant.hidden = !checkbox.checked;
      (checkbox.form!.elements.namedItem("name") as HTMLInputElement).disabled = !checkbox.checked;
    }
  }, { signal });
  content.addEventListener("input", event => {
    const input = event.target as HTMLInputElement;
    if (input.name === "name") input.setCustomValidity("");
  }, { signal });
  content.addEventListener("submit", event => {
    event.preventDefault();
    void join(event.target as HTMLFormElement);
  }, { signal });

  await preview();
}
