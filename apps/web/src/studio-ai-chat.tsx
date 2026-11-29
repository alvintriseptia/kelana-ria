import { signal, type ReadonlySignal } from "@preact/signals";
import type { JSX } from "preact";
import type {
  StudioChatProposal, StudioChatRequest, StudioChatResponse, StudioChatTurn, StudioKnowledgeDocSummary,
  StudioResolvedPinpoint,
} from "@kelana-ria/contracts";
import { chatProposalRows } from "./studio-chat-proposals";
import type { StudioVersionRecord } from "./studio-types";

const path = "/api/rulebooks/studio";
const maxFileBytes = 2 * 1024 * 1024;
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
  const guide = signal("");
  const guideOpen = signal(false);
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
    if (!guide.value.trim()) return;
    return run(async () => {
      const text = guide.value.trim();
      const title = text.split(/\r?\n/, 1)[0].trim().slice(0, 80) || "Panduan tempel";
      const { doc } = await request<{ doc: StudioKnowledgeDocSummary }>("/knowledge/ingest", "POST", {
        ...identity, title, text,
      });
      remember(doc);
      guide.value = "";
      guideOpen.value = false;
      notice.value = "Panduan disimpan untuk draf ini.";
    });
  }

  function upload(file?: File) {
    if (!file) return;
    return run(async () => {
      if (!/\.(pdf|txt|md)$/i.test(file.name)) throw new Error("Pilih file PDF, TXT, atau MD.");
      if (file.size > maxFileBytes) throw new Error("File maksimal 2 MiB.");
      const data = new Uint8Array(await file.arrayBuffer());
      let bytes = "";
      for (let offset = 0; offset < data.length; offset += 16_384) {
        bytes += String.fromCharCode(...data.subarray(offset, offset + 16_384));
      }
      const { doc } = await request<{ doc: StudioKnowledgeDocSummary }>("/knowledge/ingest", "POST", {
        ...identity, title: file.name.slice(0, 120), fileName: file.name, mimeType: file.type, fileBase64: btoa(bytes),
      });
      remember(doc);
      notice.value = "Panduan ditambahkan.";
    });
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
    if (!content) return;
    return run(async () => {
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
    lifetime, open, busy, docs, turns, response, selected, message, guide, guideOpen, notice, error,
    batchApplied, loadDocs, pasteGuide, upload, remove, send, run,
  };
}

type State = ReturnType<typeof createStudioChatState>;
type Options = {
  state: State;
  close: () => void;
  apply: (proposals: StudioChatProposal[], response: StudioChatResponse) => Promise<number>;
  manual: (place: StudioResolvedPinpoint) => Promise<void>;
  showMap: () => Promise<void>;
  onMap: ReadonlySignal<boolean>;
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

export function StudioChatPanel({ state, close, apply, manual, showMap, onMap }: Options): JSX.Element {
  const result = state.response.value;
  const allRows = result ? chatProposalRows(result.proposals) : [];
  const checked = state.selected.value;
  const busy = state.busy.value;
  const applied = state.batchApplied.value;
  return <section role="dialog" aria-modal="false" aria-labelledby="st-ai-heading" class="studio-ai-chat">
    <div class="studio-ai-chat-head">
      <h4 id="st-ai-heading" tabIndex={-1}>Asisten AI</h4>
      <button type="button" class="studio-tool" onClick={close}>Tutup</button>
    </div>
    <section class="studio-ai-shelf" aria-label="Sumber Panduan">
      <h5>Sumber Panduan</h5>
      {state.docs.value.length > 0 && <ul>
        {state.docs.value.map(doc => <li key={doc.docId}>
          <span>{doc.title} <small>· {doc.chunkCount} bagian</small></span>
          <button type="button" class="studio-tool" aria-label={`Hapus panduan ${doc.title}`} disabled={busy}
            onClick={() => void state.remove(doc.docId)}>Hapus</button>
        </li>)}
      </ul>}
      <div class="studio-ai-actions">
        <button type="button" class="secondary" aria-expanded={state.guideOpen.value} disabled={busy}
          onClick={() => { state.guideOpen.value = !state.guideOpen.value; }}>Tempel teks panduan</button>
        <label class="studio-ai-file">Lampirkan file
          <input class="sr-only" type="file" aria-label="Lampirkan file PDF, TXT, atau MD"
            accept=".pdf,.txt,.md" disabled={busy} onChange={event => {
              const input = event.currentTarget;
              const file = input.files?.[0];
              input.value = "";
              void state.upload(file);
            }} />
        </label>
      </div>
      {state.guideOpen.value && <form onSubmit={event => { event.preventDefault(); void state.pasteGuide(); }}>
        <label class="rb-field"><span>Teks panduan</span>
          <textarea rows={4} maxLength={50_000} value={state.guide.value} disabled={busy}
            onInput={event => { state.guide.value = event.currentTarget.value; }} />
        </label>
        <button type="submit" class="secondary" disabled={busy || !state.guide.value.trim()}>Simpan panduan</button>
      </form>}
    </section>
    <div class="studio-ai-thread" aria-label="Percakapan">
      {state.turns.value.length === 0 ? <div class="studio-ai-quick">
        {quickPrompts.map(prompt => <button key={prompt} type="button" class="studio-tool" disabled={busy}
          onClick={() => { state.message.value = prompt; document.getElementById("st-ai-composer")?.focus(); }}>{prompt}</button>)}
      </div> : state.turns.value.map((turn, index) => <p key={index} data-chat-turn={turn.role}>{turn.content}</p>)}
    </div>
    {result && <div class="studio-ai-mode">
      <span class="rb-badge">{result.mode === "live" ? "AI Langsung" : "Mode Simulasi"}</span>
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
    <form class="studio-ai-compose" onSubmit={event => { event.preventDefault(); void state.send(); }}>
      <label class="rb-field"><span>Pesan untuk Asisten AI</span>
        <textarea id="st-ai-composer" rows={2} maxLength={1200} value={state.message.value}
          onInput={event => { state.message.value = event.currentTarget.value; }}
          onKeyDown={event => {
            if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
            event.preventDefault();
            void state.send();
          }} />
      </label>
      <button type="submit" class="primary" disabled={busy || !state.message.value.trim()}>{busy ? "Memproses…" : "Kirim pesan"}</button>
    </form>
    <div role="status" aria-live="polite" aria-atomic="true">{state.notice.value}</div>
    {state.error.value && <p role="alert" class="rb-errors">{state.error.value}</p>}
  </section>;
}

export function renderStudioChatPanel(options: Options) {
  return <StudioChatPanel {...options} />;
}
