import type {
  CommunityFieldInvite, CommunityFieldRoom, CommunityFieldTest, FieldIterationPlan, FieldTestReadiness, RulebookFormat,
} from "@kelana-ria/contracts";
import { escapeText } from "./escape-text";
import { fetchApiJson } from "./player-errors";
import "./studio-field-playtests.css";

type StudioFieldOptions = {
  packId: string;
  version: number;
  format: RulebookFormat;
  canCreate?: boolean;
  saveIfDirty: () => Promise<boolean>;
  openRoom: (format: RulebookFormat, roomCode: string) => void;
};

type FieldRoomMode = CommunityFieldTest["modes"][number];

type FieldAction =
  | { type: "create"; packId: string; version: number; label: string; readiness: FieldTestReadiness; plan: FieldIterationPlan }
  | { type: "open-room"; testId: string; mode: FieldRoomMode }
  | { type: "renew-invite" | "revoke-invite"; testId: string; roomCode: string }
  | { type: "stop"; testId: string };

const endpoint = "/api/rulebooks/field-tests";
const invitationDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" });
const errors: Record<string, string> = {
  "auth-required": "Masuk kembali untuk mengelola uji lapangan.",
  forbidden: "Akses komunitas diperlukan untuk mengelola uji ini.",
  "invalid-field-readiness": "Lengkapi semua cek kesiapan dan rencana lapangan.",
  "invalid-field-plan": "Periksa jumlah peserta dan catatan putaran.",
  "invalid-field-label": "Isi nama uji dengan 1–80 karakter.",
  "validation-failed": "Draf belum lolos validasi. Buka Kesiapan draf untuk memeriksa dan memperbaiki temuan.",
  "invalid-status": "Buat uji lapangan dari versi yang berstatus draf.",
  "mode-unavailable": "Mode ini tidak tersedia pada salinan draf yang diuji.",
  "field-test-not-found": "Uji ini tidak ditemukan. Segarkan daftar.",
  "field-test-stopped": "Uji ini sudah dihentikan. Segarkan daftar.",
  "field-room-not-found": "Ruang ini tidak ditemukan. Segarkan daftar.",
  "field-room-closed": "Ruang ini sudah ditutup. Segarkan daftar.",
};
const phases: Record<string, string> = {
  lobby: "Menunggu pemain",
  active: "Sedang bermain",
  head_start: "Fase sembunyi",
  seeking: "Fase cari",
  regroup: "Berkumpul kembali",
  finished: "Selesai",
  canceled: "Dibatalkan",
  stopped: "Dihentikan",
  abandoned: "Ditinggalkan",
  void: "Batal",
  incomplete: "Belum tuntas",
};
const successes: Record<FieldAction["type"], string> = {
  create: "Uji lapangan dibuat. Buat ruang untuk mengundang peserta.",
  "open-room": "Ruang dibuat. Salin tautan untuk mengundang peserta.",
  "renew-invite": "Tautan diperbarui. Peserta harus memakai tautan baru.",
  "revoke-invite": "Tautan dicabut.",
  stop: "Uji lapangan dihentikan.",
};

function invitationUrl(token: string): string {
  const url = new URL("/?field-test=1", location.origin);
  url.hash = encodeURIComponent(token);
  return url.href;
}

function renderRoom(room: CommunityFieldRoom, stopped: boolean, invitation?: CommunityFieldInvite) {
  const { roomCode, phase, players, capacity, inviteExpiresAt } = room;
  const code = escapeText(roomCode);
  const activeInvite = capacity > 1 && inviteExpiresAt !== null && inviteExpiresAt > Date.now();
  const canIssueInvite = capacity > 1 && !stopped && phase === "lobby";
  return `<li class="studio-field-room" data-field-room="${code}">
    <div class="studio-field-room-heading">
      <strong>Ruang <code>${code}</code></strong>
      <span class="studio-field-phase">${phases[phase] ?? "Status belum tersedia"} · ${players}/${capacity} pemain</span>
    </div>
    ${capacity === 1 && !stopped ? "<p>Ruang solo untuk penyelenggara.</p>" : ""}
    ${!stopped && (canIssueInvite || activeInvite) ? `<p>${activeInvite ? `Tautan berlaku hingga ${invitationDate.format(inviteExpiresAt)} (waktu perangkat).` : inviteExpiresAt === null ? "Tautan tidak aktif." : "Tautan kedaluwarsa."}</p>` : ""}
    ${canIssueInvite && activeInvite && invitation ? `<div class="studio-field-link">
      <label class="rb-field"><span>Tautan undangan ruang ${code}</span><input readonly value="${escapeText(invitationUrl(invitation.token))}" spellcheck="false" autocomplete="off"></label>
      <button type="button" class="secondary" data-field-action="copy" aria-label="Salin tautan ruang ${code}">Salin tautan</button>
    </div>` : ""}
    <div class="studio-field-actions">
      ${!stopped && room.canOpen ? `<button type="button" class="secondary" data-field-action="open" aria-label="Buka ruang ${code}">Buka ruang</button>` : ""}
      ${canIssueInvite ? `<button type="button" class="studio-tool" data-field-action="renew-invite" aria-label="${activeInvite ? "Perbarui tautan" : "Buat tautan baru untuk"} ruang ${code}">${activeInvite ? "Perbarui tautan" : "Buat tautan baru"}</button>` : ""}
      ${!stopped && activeInvite ? `<button type="button" class="studio-tool studio-field-destructive" data-field-action="revoke-invite" aria-label="Cabut tautan ruang ${code}">Cabut tautan</button>` : ""}
    </div>
  </li>`;
}

function renderTest(test: CommunityFieldTest, invitations: Map<string, CommunityFieldInvite>) {
  const stopped = test.stoppedAt !== null;
  const label = escapeText(test.label);
  const modes: Record<FieldRoomMode, string> = { group: "Grup", solo: "Solo" };
  return `<li class="studio-field-test" data-field-test="${escapeText(test.id)}">
    <div class="studio-field-test-heading">
      <div>
        <h5 tabindex="-1">${label}</h5>
        <p>Draf versi ${test.version} · Iterasi ${test.iteration}</p>
      </div>
      <span class="studio-field-state" data-stopped="${stopped}">${stopped ? "Dihentikan" : "Terbuka"}</span>
    </div>
    ${test.rooms.length ? `<ul class="studio-field-rooms" aria-label="Ruang untuk ${label}">${test.rooms.map(room => renderRoom(room, stopped, invitations.get(room.roomCode))).join("")}</ul>` : "<p>Belum ada ruang.</p>"}
    <details class="studio-field-feedback" data-field-report="analytics">
      <summary>Lihat analitik uji</summary>
      <div data-field-report-result></div>
    </details>
    <details class="studio-field-feedback" data-field-report="feedback">
      <summary>Lihat masukan peserta</summary>
      <div data-field-report-result></div>
    </details>
    ${stopped ? "" : `<div class="studio-field-actions">
      ${test.modes.length > 1 ? `<label class="rb-field"><span>Mode ruang</span><select data-field-mode>
        ${test.modes.map(mode => `<option value="${mode}">${modes[mode]}</option>`).join("")}
      </select></label>` : ""}
      ${test.modes.length ? `<button type="button" class="secondary" data-field-action="open-room">${test.modes.length === 1 && test.modes[0] === "solo" ? "Buat ruang solo" : "Buat ruang"}</button>` : ""}
      <button type="button" class="studio-tool studio-field-destructive" data-field-action="stop">Hentikan uji</button>
    </div>`}
  </li>`;
}

export function mountStudioFieldPlaytests(root: HTMLElement, options: StudioFieldOptions): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  const invitations = new Map<string, CommunityFieldInvite>();
  const feedbackRequests = new WeakMap<HTMLDetailsElement, AbortController>();
  let experienceTests: CommunityFieldTest[] = [];
  let tests: CommunityFieldTest[] = [];
  let updateComparison: ((tests: CommunityFieldTest[]) => void) | undefined;
  let busy = false;

  root.innerHTML = `<section class="rb-card studio-field-tests" aria-labelledby="studio-field-heading" data-testid="studio-field-playtests">
    <div>
      <h4 id="studio-field-heading">Uji Lapangan</h4>
      <p>Uji privat memakai GPS perangkat dan salinan tetap draf versi ${options.version}. Perubahan draf berlaku pada uji baru.</p>
    </div>
    <details class="studio-field-setup" open ${options.canCreate === false ? "hidden" : ""}>
      <summary>Siapkan uji lapangan</summary>
      <form class="studio-field-form">
        <p>Ringkasan aktivitas tersedia setelah uji dihentikan dan minimal tiga peserta telah memulai permainan. Catatan uji disimpan hingga 30 hari.</p>
        <label class="rb-field"><span>Nama uji</span><input name="label" required maxlength="80" placeholder="Mis. Uji rute pagi"></label>
        <fieldset class="studio-field-checklist">
          <legend>Kesiapan lapangan</legend>
          <label><input type="checkbox" name="publicAccess" required><span>Rute aman dan dapat diakses publik.</span></label>
          <label><input type="checkbox" name="openingHours" required><span>Jam buka sesuai jadwal uji.</span></label>
          <label><input type="checkbox" name="startAndRegroup" required><span>Titik mulai dan titik berkumpul kembali sudah ditetapkan.</span></label>
        </fieldset>
        <label class="rb-field"><span>Kontak penyelenggara</span><input name="organizerContact" required maxlength="160" placeholder="Nama dan nomor yang bisa dihubungi"></label>
        <label class="rb-field"><span>Rencana cuaca atau penutupan</span><textarea name="weatherPlan" rows="2" required maxlength="400"></textarea></label>
        <label class="rb-field"><span>Cara berhenti atau keluar</span><textarea name="stopPlan" rows="2" required maxlength="400"></textarea></label>
        <details class="studio-field-feedback">
          <summary>Rencana dan kondisi uji (opsional)</summary>
          <label class="rb-field"><span>Hipotesis</span><textarea name="hypothesis" rows="2" maxlength="300"></textarea></label>
          <label class="rb-field"><span>Perubahan yang diuji</span><textarea name="changeSummary" rows="2" maxlength="500"></textarea></label>
          <label class="rb-field"><span>Kondisi lapangan</span><textarea name="conditions" rows="2" maxlength="300"></textarea></label>
          <label class="rb-field"><span>Jumlah peserta menurut penyelenggara</span><input name="participantCount" type="number" min="1" step="1"></label>
        </details>
        <button class="primary" type="submit">Buat uji lapangan</button>
      </form>
    </details>
    <section class="studio-field-monitor" aria-labelledby="studio-field-monitor-heading">
      <div class="studio-field-test-heading">
        <h5 id="studio-field-monitor-heading">Uji versi ini</h5>
        <button class="studio-tool" type="button" data-field-action="refresh">Segarkan status</button>
      </div>
      <p class="studio-field-status" role="status" data-field-status></p>
      <div data-field-results></div>
    </section>
    <details class="studio-comparison-section" data-field-comparison hidden>
      <summary>Bandingkan iterasi uji</summary>
      <div data-field-comparison-content></div>
    </details>
  </section>`;

  const form = root.querySelector<HTMLFormElement>(".studio-field-form")!;
  const setup = root.querySelector<HTMLDetailsElement>(".studio-field-setup")!;
  const results = root.querySelector<HTMLElement>("[data-field-results]")!;
  const status = root.querySelector<HTMLElement>("[data-field-status]")!;
  const refresh = root.querySelector<HTMLButtonElement>('[data-field-action="refresh"]')!;
  const comparison = root.querySelector<HTMLDetailsElement>("[data-field-comparison]")!;
  const comparisonContent = comparison.querySelector<HTMLElement>("[data-field-comparison-content]")!;

  function showStatus(message: string, error = false) {
    status.dataset.error = String(error);
    status.textContent = message;
  }

  function renderTests() {
    results.innerHTML = tests.length
      ? `<ul class="studio-field-list">${tests.map(test => renderTest(test, invitations)).join("")}</ul>`
      : "<p>Belum ada uji lapangan untuk versi ini.</p>";
  }

  async function run(message: string, work: () => Promise<void>) {
    if (busy || signal.aborted) return;
    busy = true;
    const buttons = root.querySelectorAll<HTMLButtonElement>("button:enabled");
    buttons.forEach(button => { button.disabled = true; });
    showStatus(message);
    try {
      await work();
    } catch {
      if (!signal.aborted) showStatus("Koneksi terganggu. Segarkan status sebelum mencoba lagi.", true);
    } finally {
      busy = false;
      buttons.forEach(button => { button.disabled = false; });
    }
  }

  function syncTests(updated: CommunityFieldTest[]) {
    experienceTests = updated.filter(test => test.packId === options.packId && test.format === options.format);
    tests = experienceTests.filter(test => test.version === options.version);
    comparison.hidden = experienceTests.length < 2;
    updateComparison?.(experienceTests);
    const rooms = tests.flatMap(test => test.stoppedAt === null ? test.rooms : []);
    for (const [code, invite] of invitations) {
      if (!rooms.some(room => room.roomCode === code && room.inviteExpiresAt === invite.expiresAt)) invitations.delete(code);
    }
    renderTests();
  }

  async function load(first = false) {
    await run("Memuat uji lapangan…", async () => {
      const { ok, data } = await fetchApiJson<{ tests?: CommunityFieldTest[]; error?: string }>(endpoint, { signal, cache: "no-store" });
      if (signal.aborted) return;
      if (!ok || !Array.isArray(data.tests)) {
        showStatus(errors[data.error ?? ""] ?? "Daftar belum bisa dimuat. Pilih Segarkan status untuk mencoba lagi.", true);
        return;
      }
      syncTests(data.tests);
      if (first && tests.length && !form.contains(document.activeElement)) setup.open = false;
      showStatus(first ? "" : "Status ruang diperbarui.");
    });
  }

  async function change(action: FieldAction, trigger: HTMLElement) {
    let focus: HTMLElement | null = trigger;
    if (action.type === "create") form.inert = true;
    await run(action.type === "create" ? "Menyiapkan uji lapangan…" : "Memperbarui uji lapangan…", async () => {
      if (action.type === "create" && !await options.saveIfDirty()) {
        if (!signal.aborted) showStatus("Draf belum tersimpan. Periksa status simpan, lalu coba lagi.", true);
        return;
      }
      if (signal.aborted) return;
      const { ok, data } = await fetchApiJson<{ ok?: boolean; test?: CommunityFieldTest; invitation?: CommunityFieldInvite; error?: string }>(
        endpoint, { signal, body: action },
      );
      if (signal.aborted) return;
      if (!ok || !data.ok || !data.test) {
        showStatus(errors[data.error ?? ""] ?? "Perubahan belum bisa disimpan. Coba lagi.", true);
        return;
      }
      const { test, invitation } = data;
      const sharedRoom = invitation && test.rooms.find(room => room.roomCode === invitation.roomCode && room.capacity > 1);
      if (invitation && sharedRoom) invitations.set(invitation.roomCode, invitation);
      if (action.type === "revoke-invite") invitations.delete(action.roomCode);
      syncTests(action.type === "create" ? [test, ...experienceTests] : experienceTests.map(item => item.id === test.id ? test : item));
      showStatus(action.type === "open-room" && action.mode === "solo"
        ? "Ruang solo dibuat. Buka ruang untuk mulai."
        : successes[action.type]);
      const testElement = results.querySelector<HTMLElement>(`[data-field-test="${CSS.escape(test.id)}"]`);
      if (action.type === "create") {
        form.reset();
        setup.open = false;
      }
      focus = testElement?.querySelector<HTMLElement>("h5") ?? null;
      if (sharedRoom) {
        focus = testElement?.querySelector<HTMLElement>(`[data-field-room="${CSS.escape(sharedRoom.roomCode)}"] [data-field-action="copy"]`) ?? focus;
      } else if (action.type === "revoke-invite") {
        focus = testElement?.querySelector<HTMLElement>(`[data-field-room="${CSS.escape(action.roomCode)}"] [data-field-action="renew-invite"]`) ?? focus;
      }
    });
    if (action.type === "create") form.inert = false;
    if (!signal.aborted && focus?.isConnected) focus.focus();
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (busy || options.canCreate === false) return;
    const fields = new FormData(form);
    const label = String(fields.get("label") ?? "").trim();
    const readiness: FieldTestReadiness = {
      publicAccess: fields.has("publicAccess"),
      openingHours: fields.has("openingHours"),
      startAndRegroup: fields.has("startAndRegroup"),
      organizerContact: String(fields.get("organizerContact") ?? "").trim(),
      weatherPlan: String(fields.get("weatherPlan") ?? "").trim(),
      stopPlan: String(fields.get("stopPlan") ?? "").trim(),
    };
    if (!label || !readiness.organizerContact || !readiness.weatherPlan || !readiness.stopPlan) {
      showStatus("Isi nama uji, kontak, dan kedua rencana lapangan.", true);
      return;
    }
    const participantCount = String(fields.get("participantCount") ?? "");
    const plan: FieldIterationPlan = {
      hypothesis: String(fields.get("hypothesis") ?? ""),
      changeSummary: String(fields.get("changeSummary") ?? ""),
      conditions: String(fields.get("conditions") ?? ""),
      ...(participantCount ? { participantCount: Number(participantCount) } : {}),
    };
    void change({ type: "create", packId: options.packId, version: options.version, label, readiness, plan }, event.submitter ?? form);
  }, { signal });

  refresh.addEventListener("click", () => { void load().then(() => { if (!signal.aborted) refresh.focus(); }); }, { signal });

  comparison.addEventListener("toggle", () => {
    if (!comparison.open || updateComparison || signal.aborted) return;
    comparisonContent.innerHTML = '<p role="status">Memuat pilihan putaran…</p>';
    void import("./studio-field-comparison").then(({ mountStudioFieldComparison }) => {
      if (signal.aborted || !comparison.open || updateComparison) return;
      updateComparison = mountStudioFieldComparison(comparisonContent, signal);
      updateComparison(experienceTests);
    }).catch(() => {
      if (!signal.aborted) comparisonContent.innerHTML = '<p role="alert">Perbandingan belum bisa dibuka. Tutup panel dan buka kembali.</p>';
    });
  }, { signal });

  results.addEventListener("toggle", event => {
    const details = event.target;
    if (!(details instanceof HTMLDetailsElement) || !details.hasAttribute("data-field-report")) return;
    const target = details.querySelector<HTMLElement>("[data-field-report-result]");
    const testId = details.closest<HTMLElement>("[data-field-test]")?.dataset.fieldTest;
    if (!target || !testId) return;
    feedbackRequests.get(details)?.abort();
    if (!details.open) {
      target.replaceChildren();
      return;
    }
    const request = new AbortController();
    feedbackRequests.set(details, request);
    const feedbackSignal = AbortSignal.any([signal, request.signal]);
    const analytics = details.dataset.fieldReport === "analytics";
    const loader = analytics
      ? import("./studio-field-analytics").then(module => module.loadStudioFieldAnalytics)
      : import("./studio-field-feedback").then(module => module.loadStudioFieldFeedback);
    void loader
      .then(load => {
        if (details.open && !feedbackSignal.aborted) return load(target, testId, feedbackSignal);
      })
      .catch(() => {
        if (details.open && !feedbackSignal.aborted) {
          target.textContent = analytics
            ? "Analitik belum bisa dimuat. Buka bagian ini kembali."
            : "Masukan belum bisa dimuat. Buka bagian ini kembali.";
        }
      });
  }, { capture: true, signal });

  results.addEventListener("click", async event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-field-action]");
    const testElement = button?.closest<HTMLElement>("[data-field-test]");
    const test = tests.find(test => test.id === testElement?.dataset.fieldTest);
    if (!button || !test || busy) return;
    const testId = test.id;
    const room = button.closest<HTMLElement>("[data-field-room]");
    const roomCode = room?.dataset.fieldRoom;
    const action = button.dataset.fieldAction;

    if (action === "copy") {
      const link = room?.querySelector<HTMLInputElement>("input[readonly]");
      if (!link) return;
      try {
        await navigator.clipboard.writeText(link.value);
        if (!signal.aborted) showStatus("Tautan undangan disalin.");
      } catch {
        if (signal.aborted) return;
        link.focus();
        link.select();
        showStatus("Tautan dipilih. Gunakan perintah Salin di perangkatmu.");
      }
    } else if (action === "open" && roomCode) {
      options.openRoom(options.format, roomCode);
    } else if (action === "open-room") {
      const selectedMode = testElement?.querySelector<HTMLSelectElement>("[data-field-mode]")?.value;
      const mode = test.modes.find(mode => mode === selectedMode) ?? test.modes[0];
      if (mode) void change({ type: action, testId, mode }, button);
    } else if (action === "stop") {
      if (window.confirm("Hentikan uji ini? Semua ruang aktif akan ditutup dan tautan undangan dinonaktifkan.")) {
        void change({ type: action, testId }, button);
      }
    } else if ((action === "revoke-invite" || action === "renew-invite") && roomCode) {
      if (action === "revoke-invite" && !window.confirm(`Cabut tautan untuk ruang ${roomCode}? Tautan lama akan berhenti berfungsi.`)) return;
      void change({ type: action, testId, roomCode }, button);
    }
  }, { signal });

  void load(true);
  return () => controller.abort();
}
