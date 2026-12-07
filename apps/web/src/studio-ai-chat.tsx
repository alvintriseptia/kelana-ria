import { signal, type ReadonlySignal, type Signal } from "@preact/signals";
import type { JSX } from "preact";
import { useRef } from "preact/hooks";
import type {
  StudioChatProposal, StudioChatRequest, StudioChatResponse, StudioChatTurn, StudioKnowledgeDocSummary,
  StudioResolvedPinpoint,
} from "@kelana-ria/contracts";
import { chatProposalRows } from "./studio-chat-proposals";
import type { StudioVersionRecord } from "./studio-types";

const path = "/api/rulebooks/studio";
const maxFileBytes = 2 * 1024 * 1024;
const maxMessageChars = 1_200;
const maxGuideChars = 50_000;
const quickPrompts = [
  "Jadikan panduan ini titik dan tantangan",
  "Terjemahkan panduan ke Bahasa Indonesia",
  "Sarankan lokasi dan soal di area ini",
];

type DraftScope = Pick<StudioVersionRecord, "packId" | "version" | "format">;

export function createStudioChatState(scope: DraftScope) {
  const { packId, version, format } = scope;
  const identity = { packId, version };
  const lifetime = new AbortController();
  const open = signal(false);
  const busy = signal(false);
  const docs = signal<StudioKnowledgeDocSummary[]>([]);
  const turns = signal<StudioChatTurn[]>([]);
  const response = signal<StudioChatResponse | null>(null);
  const selected = signal<ReadonlySet<string>>(new Set());
  const message = signal("");
  const attachment = signal<File | null>(null);
  const notice = signal("");
  const error = signal("");
  const batchApplied = signal(false);

  async function request<T>(url: string, method: "POST" | "GET" | "DELETE", body?: unknown): Promise<T> {
    const result = await fetch(path + url, {
      method, signal: lifetime.signal,
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    const data = await result.json().catch(() => null);
    if (!result.ok || data?.ok !== true) {
      const messages: Record<string, string> = {
        "pdf-no-extractable-text": "Teks PDF tidak terbaca otomatis. Salin-tempel teks panduan langsung ke kolom chat.",
        "pdf-unreadable": "PDF belum bisa dibaca. Coba file lain atau tempel teksnya.",
        "document-limit": "Rak panduan sudah penuh. Hapus salah satu dokumen untuk menambah yang baru.",
        "document-too-large": "Panduan melebihi batas. Coba file yang lebih kecil atau tempel bagian yang diperlukan.",
        "unsupported-file-type": "Pilih file PDF, TXT, atau MD.",
        "rate-limited": "Asisten sedang menerima terlalu banyak pesan. Coba lagi sebentar.",
        "owner-only": "Buka kembali draf milikmu untuk melanjutkan.",
        "auth-required": "Masuk kembali dengan email untuk melanjutkan.",
      };
      throw new Error(messages[data?.error] ?? "Permintaan belum selesai. Coba lagi.");
    }
    return data as T;
  }

  async function run(action: () => Promise<void>) {
    if (busy.value || lifetime.signal.aborted) return;
    busy.value = true;
    notice.value = "";
    error.value = "";
    try {
      await action();
    } catch (cause) {
      if (!lifetime.signal.aborted) error.value = cause instanceof TypeError ? "Periksa koneksi, lalu coba lagi." :
        cause instanceof Error ? cause.message : "Permintaan belum selesai. Coba lagi.";
    } finally {
      busy.value = false;
    }
  }

  function remember(doc: StudioKnowledgeDocSummary) {
    docs.value = [doc, ...docs.value.filter(item => item.docId !== doc.docId)];
  }

  function loadDocs() {
    return run(async () => {
      const query = new URLSearchParams({ packId, version: String(version) });
      docs.value = (await request<{ docs: StudioKnowledgeDocSummary[] }>(`/knowledge?${query}`, "GET")).docs;
    });
  }

  function pasteGuide() {
    if (!message.value.trim()) return;
    return run(async () => {
      const text = message.value.trim();
      const title = text.split(/\r?\n/, 1)[0].trim().slice(0, 80) || "Panduan tempel";
      const { doc } = await request<{ doc: StudioKnowledgeDocSummary }>("/knowledge/ingest", "POST", {
        ...identity, title, text,
      });
      remember(doc);
      message.value = "";
      notice.value = "Panduan disimpan untuk draf ini.";
    });
  }

  function stageAttachment(file: File) {
    if (busy.value || lifetime.signal.aborted) return;
    notice.value = "";
    if (!/\.(pdf|txt|md)$/i.test(file.name)) {
      error.value = "Pilih file PDF, TXT, atau MD.";
    } else if (file.size > maxFileBytes) {
      error.value = "File maksimal 2 MiB.";
    } else {
      attachment.value = file;
      error.value = "";
    }
  }

  function removeAttachment() {
    attachment.value = null;
    error.value = "";
  }

  async function upload(file: File) {
    const data = new Uint8Array(await file.arrayBuffer());
    let bytes = "";
    for (let offset = 0; offset < data.length; offset += 16_384) {
      bytes += String.fromCharCode(...data.subarray(offset, offset + 16_384));
    }
    const { doc } = await request<{ doc: StudioKnowledgeDocSummary }>("/knowledge/ingest", "POST", {
      ...identity, title: file.name.slice(0, 120), fileName: file.name, mimeType: file.type, fileBase64: btoa(bytes),
    });
    remember(doc);
    attachment.value = null;
    notice.value = "Panduan ditambahkan.";
  }

  function remove(id: string) {
    return run(async () => {
      await request(`/knowledge/${encodeURIComponent(id)}`, "DELETE");
      docs.value = docs.value.filter(doc => doc.docId !== id);
      notice.value = "Panduan dihapus dari draf.";
    });
  }

  function send() {
    const content = message.value.trim();
    const file = attachment.value;
    if ((!content && !file) || content.length > maxMessageChars) return;
    return run(async () => {
      if (file) await upload(file);
      if (!content) return;
      const body: StudioChatRequest = {
        ...identity, format, message: content, history: turns.value.slice(-6),
        docIds: docs.value.slice(0, 5).map(doc => doc.docId), targetLanguage: "id",
      };
      const result = await request<StudioChatResponse>("/ai-chat", "POST", body);
      turns.value = [...turns.value.slice(-10), { role: "user", content }, { role: "assistant", content: result.reply }];
      if (result.ingestedDoc) remember(result.ingestedDoc);
      response.value = result;
      selected.value = new Set(chatProposalRows(result.proposals)
        .filter(row => row.proposal.kind !== "expand_boundary").map(row => row.key));
      batchApplied.value = false;
      message.value = "";
    });
  }

  return {
    lifetime, open, busy, docs, turns, response, selected, message, attachment, notice, error,
    batchApplied, loadDocs, pasteGuide, stageAttachment, removeAttachment, remove, send, run,
  };
}

export type StudioAssistantTab = "chat" | "edit" | "memory";

type State = ReturnType<typeof createStudioChatState>;
type Options = {
  state: State;
  close: () => void;
  apply: (proposals: StudioChatProposal[], response: StudioChatResponse) => Promise<number>;
  manual: (place: StudioResolvedPinpoint) => Promise<void>;
  showMap: () => Promise<void>;
  onMap: ReadonlySignal<boolean>;
  extraTabs?: {
    activeTab: Signal<StudioAssistantTab>;
    renderEdit: () => JSX.Element;
    renderMemory: () => JSX.Element;
  };
};

function proposalDetail(proposal: StudioChatProposal) {
  if (proposal.kind === "update_meta") return [proposal.title, proposal.cityLabel, proposal.summary].filter(Boolean).join(" · ");
  if (proposal.kind === "expand_boundary") return proposal.reason;
  if (proposal.kind === "add_claim_challenges") {
    const payload = proposal.challenges[0].payload;
    return "prompt" in payload ? payload.prompt : undefined;
  }
  if (proposal.kind === "add_seek_questions" && proposal.family === "photo") return proposal.items[0].prompt;
}

export function StudioChatPanel({ state, close, apply, manual, showMap, onMap, extraTabs }: Options): JSX.Element {
  const fileInput = useRef<HTMLInputElement>(null);
  const attachment = state.attachment.value;
  const result = state.response.value;
  const allRows = result ? chatProposalRows(result.proposals) : [];
  const checked = state.selected.value;
  const busy = state.busy.value;
  const applied = state.batchApplied.value;
  const content = state.message.value.trim();
  const tooLong = content.length > maxMessageChars;
  const tab: StudioAssistantTab = extraTabs?.activeTab.value ?? "chat";
  return <section role="dialog" aria-modal="false" aria-labelledby="st-ai-heading" class="studio-ai-chat">
    <div style="display:grid; gap:0.4rem;">
      <div class="studio-ai-chat-head">
        <h4 id="st-ai-heading" tabIndex={-1}>Asisten AI</h4>
        <button type="button" class="studio-tool" onClick={close}>Minimalkan</button>
      </div>
      {extraTabs && (
        <div class="kai-dock-tabs" role="tablist" aria-label="Mode Asisten AI">
          <button type="button" role="tab" class="kai-dock-tab" data-ai-tab="chat" aria-selected={tab === "chat"}
            onClick={() => { extraTabs.activeTab.value = "chat"; }}>Obrolan</button>
          <button type="button" role="tab" class="kai-dock-tab" data-ai-tab="edit" aria-selected={tab === "edit"}
            onClick={() => { extraTabs.activeTab.value = "edit"; }}>Sunting</button>
          <button type="button" role="tab" class="kai-dock-tab" data-ai-tab="memory" aria-selected={tab === "memory"}
            onClick={() => { extraTabs.activeTab.value = "memory"; }}>Brief</button>
        </div>
      )}
    </div>
    {tab === "edit" && extraTabs ? extraTabs.renderEdit() : tab === "memory" && extraTabs ? extraTabs.renderMemory() : <>
    <div class="studio-ai-content">
      {state.docs.value.length > 0 && <details class="studio-ai-shelf">
        <summary>Panduan tersimpan ({state.docs.value.length})</summary>
        <ul>
          {state.docs.value.map(doc => <li key={doc.docId}>
            <span>{doc.title} <small>· {doc.chunkCount} bagian</small></span>
            <button type="button" class="studio-tool" aria-label={`Hapus panduan ${doc.title}`} disabled={busy}
              onClick={() => void state.remove(doc.docId)}>Hapus</button>
          </li>)}
        </ul>
      </details>}
      <div class="studio-ai-thread" aria-label="Percakapan">
        {state.turns.value.length === 0 ? <div class="studio-ai-quick">
          {quickPrompts.map(prompt => <button key={prompt} type="button" class="studio-tool" disabled={busy}
            onClick={() => { state.message.value = prompt; document.getElementById("st-ai-composer")?.focus(); }}>{prompt}</button>)}
        </div> : state.turns.value.map((turn, index) => <p key={index} data-chat-turn={turn.role}>{turn.content}</p>)}
      </div>
      {result && <div class="studio-ai-mode">
        <span class="rb-badge">{result.mode === "live" ? "AI Langsung" : "Mode Simulasi"}</span>
        {result.fallbackReason === "private-guide" && <small>Panduan diproses secara lokal.</small>}
        {result.ragMetrics.retrievedChunks > 0 && <span class="rb-badge">Memakai {result.ragMetrics.retrievedChunks} bagian relevan</span>}
      </div>}
      {allRows.length > 0 && <section class="studio-ai-proposals" aria-label="Usulan perubahan">
        <h5>Usulan perubahan</h5>
        {allRows.map(row => <label class="studio-ai-proposal" key={row.key}>
          <input type="checkbox" data-chat-proposal={row.key} checked={checked.has(row.key)} disabled={busy || applied}
            onChange={event => {
              const selected = new Set(state.selected.value);
              if (event.currentTarget.checked) selected.add(row.key);
              else {
                selected.delete(row.key);
                if (row.proposal.kind === "add_landmarks" && row.point) {
                  const name = row.point.name.toLocaleLowerCase("id");
                  for (const other of allRows) {
                    if (other.proposal.kind === "add_claim_challenges" &&
                        other.proposal.targetLandmarkNameOrId.toLocaleLowerCase("id") === name) selected.delete(other.key);
                  }
                }
              }
              state.selected.value = selected;
            }} />
          <span><strong>{row.label}</strong>
            {proposalDetail(row.proposal) && <small>{proposalDetail(row.proposal)}</small>}
            {(row.point || row.proposal.kind === "add_claim_challenges" ||
              (row.proposal.kind === "add_seek_questions" && row.proposal.family === "photo")) && <small>Perlu Cek Lapangan</small>}
          </span>
        </label>)}
        {result?.attribution?.notice && <small>{result.attribution.notice}</small>}
        {allRows.some(row => row.point) && !onMap.value && !applied && <button type="button" class="secondary" disabled={busy}
          onClick={() => void state.run(showMap)}>Lihat usulan di Peta</button>}
        {!applied && <button type="button" class="primary" disabled={!checked.size || busy}
          onClick={() => void state.run(async () => {
            if (!result) return;
            const count = await apply(allRows.filter(row => checked.has(row.key)).map(row => row.proposal), result);
            state.batchApplied.value = true;
            state.selected.value = new Set();
            state.notice.value = count ? `${count} perubahan tersimpan. Gunakan Urungkan di Peta bila perlu.` : "Usulan ini sudah ada di draf.";
          })}>Terapkan {checked.size} Perubahan ke Draf</button>}
      </section>}
      {result?.unresolvedPlaces.map(place => <div class="studio-ai-unresolved" key={place.clientKey}>
        <strong>{place.name}</strong>
        <p>{place.status === "outside_boundary" ? "Lokasi berada di luar batas permainan." : "Lokasi belum cocok dengan data peta."}</p>
        <button type="button" class="secondary" disabled={busy} onClick={() => void state.run(() => manual(place))}>Tentukan Pin Manual</button>
      </div>)}
    </div>
    <form class="studio-ai-compose" onSubmit={event => { event.preventDefault(); void state.send(); }}>
      <label class="rb-field"><span>Pesan untuk Asisten AI</span>
        <textarea id="st-ai-composer" rows={2} maxLength={maxGuideChars} value={state.message.value} readOnly={busy}
          placeholder="Tulis instruksi atau tempel teks panduan..."
          onInput={event => { state.message.value = event.currentTarget.value; }}
          onKeyDown={event => {
            if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
            event.preventDefault();
            void state.send();
          }} />
      </label>
      {tooLong && <small>Pesan maksimal 1.200 karakter. Simpan teks ini sebagai panduan atau pendekkan pesan.</small>}
      {attachment && <div class="studio-ai-attachment">
        <span>{attachment.name} <small>· Belum diunggah</small></span>
        <button type="button" class="studio-tool" aria-label="Hapus lampiran" disabled={busy}
          onClick={() => {
            state.removeAttachment();
            document.getElementById("st-ai-attach")?.focus();
          }}>Hapus</button>
      </div>}
      <div class="studio-ai-actions">
        <button id="st-ai-attach" type="button" class="secondary" aria-label="Lampirkan sumber panduan" disabled={busy}
          onClick={() => fileInput.current?.click()}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="m20 11-8 8a5 5 0 0 1-7-7l8-8a3 3 0 0 1 4 4l-8 8a1 1 0 0 1-2-2l7-7" />
          </svg>
        </button>
        <input ref={fileInput} hidden type="file" aria-label="Lampirkan file PDF, TXT, atau MD"
          accept=".pdf,.txt,.md" disabled={busy} onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) state.stageAttachment(file);
          }} />
        {content && <button type="button" class="secondary" disabled={busy}
          onClick={() => void state.pasteGuide()}>Simpan sebagai panduan</button>}
        <button type="submit" class="primary" disabled={busy || tooLong || (!content && !attachment)}>
          {busy ? "Memproses…" : attachment && state.error.value ? "Coba lagi" : !content && attachment ? "Simpan lampiran" : "Kirim pesan"}
        </button>
      </div>
      <div role="status" aria-live="polite" aria-atomic="true">{state.notice.value}</div>
      {state.error.value && <p role="alert" class="rb-errors">{state.error.value}</p>}
    </form>
    </>}
  </section>;
}

export function renderStudioChatPanel(options: Options) {
  return <StudioChatPanel {...options} />;
}
