import { useEffect, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import type {
  ClaimTeamRulebookPack,
  KelanaAiMode,
  KelanaAiQuotaSummary,
  KelanaAreaPreset,
  KelanaCandidateItem,
  KelanaCandidateStatus,
  KelanaCreationSession,
  KelanaCreationSessionSummary,
  KelanaDesignPlan,
  KelanaFieldOrigin,
  KelanaFormatChoice,
  KelanaGenerationJob,
  KelanaIntensity,
  KelanaMobility,
  MapConfig,
  RulebookFormat,
  StudioCommunity,
} from "@kelana-ria/contracts";
import type { StudioMapEditorHandle } from "./studio-map-editor";
import type { StudioLibraryRecord, StudioTeamDraftRecord } from "./studio-types";
import {
  KELANA_ACCEPTED_FILE_RE,
  KELANA_MAX_FILE_BYTES,
  KELANA_MAX_GUIDE_CHARS,
  KelanaApiError,
  fileToBase64,
  formatFriendlyLabel,
  kelanaApi,
  kelanaModeLabel,
  kelanaQuotaLabel,
  streamKelanaJob,
} from "./studio-kelana-api";

type WorkspaceStage = "imagine" | "brief" | "plan" | "build";
type PendingActionKind =
  | "load-session"
  | "start-brief"
  | "direct-plan"
  | "send-brief"
  | "patch-brief"
  | "attach-guide"
  | "remove-guide"
  | "build-plan"
  | "build-plan-bottom"
  | "sync-plan"
  | "revise-plan"
  | "approve-build"
  | "cancel-job"
  | "retry-job"
  | "extend-batch"
  | "apply-job"
  | "delete-session";
type PendingActionState = { kind: PendingActionKind; label: string; detail?: string; cancellable?: boolean };

const EXAMPLE_CHIPS: Array<{ id: string; tag: string; label: string; prompt: string; presetId: string; format: KelanaFormatChoice }> = [
  {
    id: "history",
    tag: "Sejarah",
    label: "Lintas Masa · Blok M",
    prompt: "Lintas Masa di Blok M untuk mahasiswa: sejarah arsitektur, sudut ruang kota, 120 menit, 4 tim, format Claim the City, tanpa pembelian wajib, tanpa berlari, akses publik.",
    presetId: "blok-m",
    format: "claim-the-city",
  },
  {
    id: "transport",
    tag: "Transportasi",
    label: "Jejak Transit · Jakarta",
    prompt: "Game kejar-kejaran deduksi Hide & Seek di koridor MRT dan Transjakarta Jakarta untuk 2 tim pemula, 90 menit, fokus pengamatan sekitar stasiun.",
    presetId: "jakarta-koridor-selatan",
    format: "hide-and-seek",
  },
  {
    id: "community",
    tag: "Komunitas",
    label: "Ruang Kita · Menteng",
    prompt: "Aku mau bikin game eksplorasi ruang publik ramah jalan kaki di Menteng & Cikini buat komunitas akhir pekan, santai 90 menit, tanpa berlari.",
    presetId: "menteng-cikini",
    format: "undecided",
  },
  {
    id: "education",
    tag: "Edukasi",
    label: "Belajar dari Kota Tua",
    prompt: "Tur observasi budaya dan sejarah arsitektur di Kota Tua untuk siswa SMA, 60 menit, 3 tim, tanpa pembelian wajib.",
    presetId: "kota-tua",
    format: "claim-the-city",
  },
];

const CONSTRAINT_CHOICES: Array<{ id: string; label: string }> = [
  { id: "akses_publik", label: "Akses publik terbuka" },
  { id: "tanpa_pembelian_wajib", label: "Tanpa pembelian wajib" },
  { id: "tanpa_berlari", label: "Tanpa berlari" },
  { id: "gratis_masuk", label: "Prioritas masuk gratis" },
  { id: "ramah_kursi_roda", label: "Ramah kursi roda" },
  { id: "aman_siang_sore", label: "Aman siang–sore" },
];

function originBadge(origin: KelanaFieldOrigin): { symbol: string; label: string } {
  switch (origin) {
    case "creator":
      return { symbol: "●", label: "Dari kreator" };
    case "suggested":
      return { symbol: "◇", label: "Usulan AI" };
    case "approved":
      return { symbol: "✓", label: "Disetujui" };
    default:
      return { symbol: "○", label: "Belum diputuskan" };
  }
}

function stageStorageKey(userId: string): string {
  return `kelana_ai_composer_v1:${userId}`;
}

function buildPreviewRecord(plan: KelanaDesignPlan, candidates: KelanaCandidateItem[]): StudioTeamDraftRecord {
  const curatedLandmarks = candidates
    .filter((c) => c.status === "curated" && typeof c.latitude === "number" && typeof c.longitude === "number")
    .map((c) => ({
      id: c.id,
      name: c.name,
      latitude: c.latitude!,
      longitude: c.longitude!,
      accessNotes: c.reason,
      publicHours: c.openingHours || "Konfirmasi jam buka",
      transitSummary: c.themeName || "",
      source: "osm-curated" as const,
      osmId: c.osmId,
      fieldVerified: false,
    }));

  const pack: ClaimTeamRulebookPack = {
    meta: {
      packId: "kelana-preview",
      version: 1,
      schemaVersion: "claim-city-rulebook-v2",
      format: "claim-the-city",
      isOfficial: false,
      title: plan.title,
      byline: "Pratinjau Kelana AI",
      cityLabel: plan.spatialStrategy.areaLabel,
      summary: plan.experienceObjective.summary,
      difficulty: "starter",
      priceIdr: 0,
    },
    session: {
      minTeams: 2,
      maxTeams: Math.max(2, plan.pacingAssumptions.teamCount),
      minTeamSize: plan.pacingAssumptions.minTeamSize,
      maxTeamSize: plan.pacingAssumptions.maxTeamSize,
      durationMs: plan.pacingAssumptions.durationMinutes * 60_000,
    },
    geography: {
      geoSnapshotId: "kelana-preview-geo",
      geoSnapshotHash: "preview",
      landmarks: curatedLandmarks,
      allowedTransitModes: ["walk"],
      checkInRadiusMeters: 45,
      maxGpsAccuracyMeters: 45,
      maxGpsFixAgeMs: 30_000,
    },
  };
  return {
    packId: "kelana-preview",
    version: 1,
    format: "claim-the-city",
    isOfficial: false,
    status: "draft",
    reviewNote: null,
    pack,
    snapshot: {
      id: "kelana-preview-geo",
      hash: "preview",
      boundaryPolygon: plan.spatialStrategy.boundaryPolygon,
      startPoint: {
        id: "preview-start",
        name: plan.spatialStrategy.startAreaHint || "Titik Mulai",
        latitude: plan.spatialStrategy.startPoint.latitude,
        longitude: plan.spatialStrategy.startPoint.longitude,
        accessNotes: "Titik mulai rencana",
      },
      stations: [],
      pois: [],
      attributions: [],
    },
  };
}

export function KelanaHeroIllustrationSvg(): JSX.Element {
  return (
    <svg viewBox="0 0 280 176" role="img" aria-label="Ilustrasi skematik peta kota dan rute eksplorasi">
      <rect width="280" height="176" fill="#0c3a32" rx="10" />
      <g fill="#19594d" stroke="#246e60" stroke-width="1">
        <rect x="14" y="16" width="54" height="36" rx="4" />
        <rect x="78" y="16" width="66" height="36" rx="4" />
        <rect x="154" y="16" width="52" height="36" rx="4" />
        <rect x="216" y="16" width="50" height="36" rx="4" />
        <rect x="14" y="64" width="76" height="44" rx="4" />
        <rect x="102" y="64" width="64" height="44" rx="4" fill="#216a52" />
        <rect x="178" y="64" width="88" height="44" rx="4" />
        <rect x="14" y="120" width="96" height="40" rx="4" />
        <rect x="122" y="120" width="62" height="40" rx="4" />
        <rect x="196" y="120" width="70" height="40" rx="4" />
      </g>
      <rect x="26" y="24" width="228" height="128" rx="8" fill="none" stroke="#d9f181" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.7" />
      <path d="M52 132 L134 86 L208 42 L228 118" fill="none" stroke="#d9f181" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
      <g>
        <circle cx="52" cy="132" r="9" fill="#d9f181" stroke="#0c3a32" stroke-width="2.5" />
        <circle cx="134" cy="86" r="10" fill="#efc16c" stroke="#0c3a32" stroke-width="2.5" />
        <circle cx="208" cy="42" r="9" fill="#d9f181" stroke="#0c3a32" stroke-width="2.5" />
        <circle cx="228" cy="118" r="8" fill="#f5f2e9" stroke="#0c3a32" stroke-width="2.5" />
      </g>
      <text x="52" y="135" text-anchor="middle" font-size="8" font-weight="800" fill="#0c3a32">1</text>
      <text x="134" y="89" text-anchor="middle" font-size="8" font-weight="800" fill="#0c3a32">2</text>
      <text x="208" y="45" text-anchor="middle" font-size="8" font-weight="800" fill="#0c3a32">3</text>
      <text x="228" y="121" text-anchor="middle" font-size="8" font-weight="800" fill="#0c3a32">4</text>
    </svg>
  );
}

function LivingBriefEditor(props: {
  session: KelanaCreationSession;
  presets: KelanaAreaPreset[];
  busy: boolean;
  idPrefix?: string;
  testId?: string;
  onPatch: (patch: Record<string, unknown>) => Promise<void>;
  onAttachGuide: (file: File | null, pasted?: { title: string; text: string }) => Promise<void>;
  onRemoveGuide: (docId: string) => Promise<void>;
}): JSX.Element {
  const { session, presets, busy, idPrefix = "", testId = "kelana-living-brief", onPatch, onAttachGuide, onRemoveGuide } = props;
  const b = session.brief;
  const [areaText, setAreaText] = useState(b.areaLabel.value);
  const [themeText, setThemeText] = useState(b.themeDirection.value);
  const [audienceText, setAudienceText] = useState(b.audience.value);
  const [toneText, setToneText] = useState(b.tone.value);
  const [durationVal, setDurationVal] = useState(String(b.durationMinutes.value));
  const [teamVal, setTeamVal] = useState(String(b.teamCount.value));
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteText, setPasteText] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setAreaText(b.areaLabel.value);
    setThemeText(b.themeDirection.value);
    setAudienceText(b.audience.value);
    setToneText(b.tone.value);
    setDurationVal(String(b.durationMinutes.value));
    setTeamVal(String(b.teamCount.value));
  }, [b.briefRevision]);

  const Badge = ({ origin }: { origin: KelanaFieldOrigin }) => {
    const info = originBadge(origin);
    return <span class="kai-origin" data-origin={origin}>{info.symbol} {info.label}</span>;
  };

  return (
    <div class="kai-card" data-testid={testId}>
      <div class="kai-brief-field-head">
        <div>
          <p class="kai-eyebrow kai-eyebrow-dark">LIVING BRIEF · r{b.briefRevision}</p>
          <h3 style="margin:0.1rem 0 0; font-size:1.1rem;">Ringkasan Keputusan</h3>
        </div>
        <button
          type="button"
          class="studio-tool"
          disabled={busy}
          onClick={() => void onPatch({ approveSuggestions: true })}
        >
          ✓ Setujui usulan
        </button>
      </div>

      <div class="kai-brief-field">
        <div class="kai-brief-field-head">
          <label for={`${idPrefix}kai-lb-area`}>Kawasan / Area</label>
          <Badge origin={b.areaLabel.origin} />
        </div>
        <select
          aria-label="Pilih preset kawasan"
          value={b.areaPresetId ?? ""}
          disabled={busy}
          onChange={(e) => {
            const val = e.currentTarget.value;
            if (val) void onPatch({ areaPresetId: val });
          }}
        >
          <option value="">— Pilih preset kawasan (opsional) —</option>
          {presets.map((p) => (
            <option key={p.id} value={p.id}>{p.label}</option>
          ))}
        </select>
        <input
          id={`${idPrefix}kai-lb-area`}
          type="text"
          maxLength={80}
          value={areaText}
          disabled={busy}
          placeholder="Contoh: Blok M, Jakarta Selatan"
          onInput={(e) => setAreaText(e.currentTarget.value)}
          onBlur={() => {
            if (areaText.trim() && areaText.trim() !== b.areaLabel.value) {
              void onPatch({ areaLabel: areaText.trim() });
            }
          }}
        />
      </div>

      <div class="kai-brief-field">
        <div class="kai-brief-field-head">
          <label for={`${idPrefix}kai-lb-format`}>Format permainan</label>
          <Badge origin={b.format.origin} />
        </div>
        <select
          id={`${idPrefix}kai-lb-format`}
          value={b.format.value}
          disabled={busy}
          onChange={(e) => void onPatch({ format: e.currentTarget.value })}
        >
          <option value="undecided">AI bantu pilih format</option>
          <option value="claim-the-city">Claim the City (Tim · tanpa zona)</option>
          <option value="hide-and-seek">Hide &amp; Seek (Transit &amp; deduksi)</option>
        </select>
        {b.format.note && <small style="color:#4f6457;">{b.format.note}</small>}
      </div>

      <div class="kai-brief-field">
        <div class="kai-brief-field-head">
          <label for={`${idPrefix}kai-lb-theme`}>Arah tema &amp; fokus penemuan</label>
          <Badge origin={b.themeDirection.origin} />
        </div>
        <input
          id={`${idPrefix}kai-lb-theme`}
          type="text"
          maxLength={160}
          value={themeText}
          disabled={busy}
          placeholder="Contoh: Lintas Masa — arsitektur dan ruang publik"
          onInput={(e) => setThemeText(e.currentTarget.value)}
          onBlur={() => {
            if (themeText.trim() && themeText.trim() !== b.themeDirection.value) {
              void onPatch({ themeDirection: themeText.trim() });
            }
          }}
        />
      </div>

      <div class="kai-brief-field">
        <div class="kai-brief-field-head">
          <label for={`${idPrefix}kai-lb-audience`}>Peserta / Audiens</label>
          <Badge origin={b.audience.origin} />
        </div>
        <input
          id={`${idPrefix}kai-lb-audience`}
          type="text"
          maxLength={100}
          value={audienceText}
          disabled={busy}
          onInput={(e) => setAudienceText(e.currentTarget.value)}
          onBlur={() => {
            if (audienceText.trim() && audienceText.trim() !== b.audience.value) {
              void onPatch({ audience: audienceText.trim() });
            }
          }}
        />
      </div>

      <div class="kai-grid-2">
        <div class="kai-brief-field">
          <div class="kai-brief-field-head">
            <label for={`${idPrefix}kai-lb-dur`}>Durasi (menit)</label>
            <Badge origin={b.durationMinutes.origin} />
          </div>
          <input
            id={`${idPrefix}kai-lb-dur`}
            type="number"
            min={15}
            max={480}
            value={durationVal}
            disabled={busy}
            onInput={(e) => setDurationVal(e.currentTarget.value)}
            onBlur={() => {
              const num = Number(durationVal);
              if (Number.isFinite(num) && num >= 15 && num <= 480 && Math.round(num) !== b.durationMinutes.value) {
                void onPatch({ durationMinutes: Math.round(num) });
              }
            }}
          />
        </div>
        <div class="kai-brief-field">
          <div class="kai-brief-field-head">
            <label for={`${idPrefix}kai-lb-teams`}>Jumlah tim</label>
            <Badge origin={b.teamCount.origin} />
          </div>
          <input
            id={`${idPrefix}kai-lb-teams`}
            type="number"
            min={2}
            max={12}
            value={teamVal}
            disabled={busy}
            onInput={(e) => setTeamVal(e.currentTarget.value)}
            onBlur={() => {
              const num = Number(teamVal);
              if (Number.isSafeInteger(num) && num >= 2 && num <= 12 && num !== b.teamCount.value) {
                void onPatch({ teamCount: num });
              }
            }}
          />
        </div>
      </div>

      <div class="kai-grid-2">
        <div class="kai-brief-field">
          <div class="kai-brief-field-head">
            <label for={`${idPrefix}kai-lb-intensity`}>Intensitas</label>
            <Badge origin={b.intensity.origin} />
          </div>
          <select
            id={`${idPrefix}kai-lb-intensity`}
            value={b.intensity.value}
            disabled={busy}
            onChange={(e) => void onPatch({ intensity: e.currentTarget.value as KelanaIntensity })}
          >
            <option value="santai">Santai</option>
            <option value="sedang">Sedang</option>
            <option value="intensif">Intensif</option>
          </select>
        </div>
        <div class="kai-brief-field">
          <div class="kai-brief-field-head">
            <label for={`${idPrefix}kai-lb-mobility`}>Mobilitas</label>
            <Badge origin={b.mobility.origin} />
          </div>
          <select
            id={`${idPrefix}kai-lb-mobility`}
            value={b.mobility.value}
            disabled={busy}
            onChange={(e) => void onPatch({ mobility: e.currentTarget.value as KelanaMobility })}
          >
            <option value="jalan_kaki">Jalan kaki</option>
            <option value="transit_dan_jalan">Transit + jalan kaki</option>
            <option value="aksesibel_ramah_kursi_roda">Ramah kursi roda / landai</option>
          </select>
        </div>
      </div>

      <div class="kai-brief-field">
        <div class="kai-brief-field-head">
          <label for={`${idPrefix}kai-lb-tone`}>Nuansa / Nada cerita</label>
          <Badge origin={b.tone.origin} />
        </div>
        <input
          id={`${idPrefix}kai-lb-tone`}
          type="text"
          maxLength={120}
          value={toneText}
          disabled={busy}
          onInput={(e) => setToneText(e.currentTarget.value)}
          onBlur={() => {
            if (toneText.trim() && toneText.trim() !== b.tone.value) {
              void onPatch({ tone: toneText.trim() });
            }
          }}
        />
      </div>

      <div class="kai-brief-field">
        <div class="kai-brief-field-head">
          <label>Batasan keamanan &amp; akses</label>
          <Badge origin={b.constraints.origin} />
        </div>
        <div class="kai-chip-row">
          {CONSTRAINT_CHOICES.map((c) => {
            const active = b.constraints.value.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                class="kai-chip"
                aria-pressed={active}
                disabled={busy}
                onClick={() => {
                  const next = active
                    ? b.constraints.value.filter((x) => x !== c.id)
                    : [...b.constraints.value, c.id];
                  void onPatch({ constraints: next });
                }}
              >
                {active ? "✓ " : ""}{c.label}
              </button>
            );
          })}
        </div>
      </div>

      <div style="display:grid; gap:0.4rem;">
        <div class="kai-brief-field-head">
          <strong style="font-size:0.84rem;">Panduan pribadi ({session.docs.length}/5)</strong>
          <div style="display:flex; gap:0.35rem;">
            <button type="button" class="studio-tool" disabled={busy || session.docs.length >= 5} onClick={() => fileRef.current?.click()}>
              + File
            </button>
            <button type="button" class="studio-tool" disabled={busy || session.docs.length >= 5} onClick={() => setPasteOpen((v) => !v)}>
              + Tempel teks
            </button>
          </div>
          <input
            ref={fileRef}
            hidden
            type="file"
            accept=".pdf,.txt,.md"
            aria-label="Lampirkan panduan PDF, TXT, atau MD ke brief"
            onChange={(e) => {
              const f = e.currentTarget.files?.[0] ?? null;
              e.currentTarget.value = "";
              if (f) void onAttachGuide(f);
            }}
          />
        </div>
        <p class="kai-privacy-note">Panduan pribadi diproses lokal di server aplikasi &amp; tidak dikirim ke penyedia AI.</p>
        {session.docs.map((doc) => (
          <div key={doc.docId} class="kai-resume-row">
            <div class="kai-resume-meta">
              <strong>{doc.title}</strong>
              <small>{doc.chunkCount} bagian · {doc.totalChars.toLocaleString("id-ID")} karakter</small>
            </div>
            <button type="button" class="studio-tool" disabled={busy} aria-label={`Hapus panduan ${doc.title}`} onClick={() => void onRemoveGuide(doc.docId)}>
              Hapus
            </button>
          </div>
        ))}
        {pasteOpen && (
          <div class="kai-card" style="padding:0.65rem;">
            <input
              type="text"
              maxLength={120}
              placeholder="Judul panduan"
              value={pasteTitle}
              onInput={(e) => setPasteTitle(e.currentTarget.value)}
            />
            <textarea
              rows={3}
              maxLength={KELANA_MAX_GUIDE_CHARS}
              placeholder="Tempel catatan atau daftar lokasi..."
              value={pasteText}
              onInput={(e) => setPasteText(e.currentTarget.value)}
            />
            <button
              type="button"
              class="secondary"
              disabled={busy || !pasteTitle.trim() || !pasteText.trim()}
              onClick={async () => {
                await onAttachGuide(null, { title: pasteTitle.trim(), text: pasteText.trim() });
                setPasteTitle("");
                setPasteText("");
                setPasteOpen(false);
              }}
            >
              Simpan panduan lokal
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function StudioKelanaAiWorkspace(props: {
  userId: string;
  initialSessionId?: string | null;
  ownedCommunities: StudioCommunity[];
  onSessionUrlChange: (sessionId: string | null) => void;
  onExitHome: () => void;
  onFallbackManual: () => void;
  onFallbackImport: () => void;
  onAppliedDraft: (info: {
    record: StudioLibraryRecord;
    applyId: string;
    sessionId: string;
    appliedCount: number;
    excludedCount: number;
    unresolvedNames: string[];
  }) => Promise<void>;
}): JSX.Element {
  const {
    userId,
    initialSessionId,
    ownedCommunities,
    onSessionUrlChange,
    onExitHome,
    onFallbackManual,
    onFallbackImport,
    onAppliedDraft,
  } = props;

  const [presets, setPresets] = useState<KelanaAreaPreset[]>([]);
  const [savedSessions, setSavedSessions] = useState<KelanaCreationSessionSummary[]>([]);
  const [aiMode, setAiMode] = useState<KelanaAiMode>("template-fallback");
  const [quota, setQuota] = useState<KelanaAiQuotaSummary | null>(null);
  const [stage, setStage] = useState<WorkspaceStage>(initialSessionId ? "brief" : "imagine");
  const [session, setSession] = useState<KelanaCreationSession | null>(null);
  const [job, setJob] = useState<KelanaGenerationJob | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingActionState | null>(null);
  const [pendingBriefText, setPendingBriefText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const pendingAbortRef = useRef<AbortController | null>(null);
  const busy = pendingAction !== null;

  const beginPending = (next: PendingActionState): AbortController => {
    pendingAbortRef.current?.abort();
    const controller = new AbortController();
    pendingAbortRef.current = controller;
    setPendingAction(next);
    setStatusMsg(next.detail ? `${next.label} ${next.detail}` : next.label);
    return controller;
  };

  const endPending = (controller?: AbortController) => {
    if (!controller || pendingAbortRef.current === controller) {
      pendingAbortRef.current = null;
      setPendingAction(null);
    }
  };

  const handleCancelPending = () => {
    pendingAbortRef.current?.abort();
    pendingAbortRef.current = null;
    setPendingAction(null);
    setStatusMsg("Permintaan dibatalkan.");
  };

  const refreshQuota = () => {
    void kelanaApi.getUsage().then((res) => {
      setAiMode(res.aiMode);
      if (res.quota) setQuota(res.quota);
    }).catch(() => {});
  };

  const readSavedComposer = () => {
    try {
      const saved = sessionStorage.getItem(stageStorageKey(userId));
      return saved ? (JSON.parse(saved) as Partial<{ prompt: string; areaPresetId: string; areaLabel: string; format: KelanaFormatChoice }>) : {};
    } catch {
      return {};
    }
  };
  const [initialComposer] = useState(readSavedComposer);

  // Flow 01 composer state (restored synchronously from sessionStorage per user!)
  const [prompt, setPrompt] = useState(() => (typeof initialComposer.prompt === "string" ? initialComposer.prompt : ""));
  const [areaPresetId, setAreaPresetId] = useState(() => (typeof initialComposer.areaPresetId === "string" ? initialComposer.areaPresetId : ""));
  const [areaLabel, setAreaLabel] = useState(() => (typeof initialComposer.areaLabel === "string" ? initialComposer.areaLabel : ""));
  const [format, setFormat] = useState<KelanaFormatChoice>(() => initialComposer.format ?? "undecided");
  const [communitySlug, setCommunitySlug] = useState("");
  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [guidePasteOpen, setGuidePasteOpen] = useState(false);
  const [guideTitle, setGuideTitle] = useState("");
  const [guideText, setGuideText] = useState("");
  const entryFileRef = useRef<HTMLInputElement>(null);

  // Flow 02 dialogue input
  const [briefReply, setBriefReply] = useState("");

  // Flow 03 plan editor
  const [planInstruction, setPlanInstruction] = useState("");
  const [planTitleEdit, setPlanTitleEdit] = useState("");
  const [planObjectiveEdit, setPlanObjectiveEdit] = useState("");
  const [planTargetEdit, setPlanTargetEdit] = useState("12");
  const [planBatchEdit, setPlanBatchEdit] = useState("6");

  // Flow 04 preview & dependency-aware selection
  const [candFilter, setCandFilter] = useState<"all" | KelanaCandidateStatus>("all");
  const [selectedCandId, setSelectedCandId] = useState<string | null>(null);
  const [checkedOps, setCheckedOps] = useState<Set<string>>(new Set());
  const [mapFailed, setMapFailed] = useState(false);
  const mapHostRef = useRef<HTMLDivElement>(null);
  const mapHandleRef = useRef<StudioMapEditorHandle | null>(null);
  const mapConfigRef = useRef<MapConfig | null>(null);
  const streamStopRef = useRef<(() => void) | null>(null);

  const writeSavedComposer = (next: { prompt: string; areaPresetId: string; areaLabel: string; format: KelanaFormatChoice }) => {
    try {
      if (next.prompt || next.areaPresetId || next.areaLabel || next.format !== "undecided") {
        sessionStorage.setItem(stageStorageKey(userId), JSON.stringify(next));
      } else {
        sessionStorage.removeItem(stageStorageKey(userId));
      }
    } catch {
      // Ignore storage failures.
    }
  };

  useEffect(() => {
    writeSavedComposer({ prompt, areaPresetId, areaLabel, format });
  }, [userId, prompt, areaPresetId, areaLabel, format]);

  const subscribeToJob = (targetJob: KelanaGenerationJob) => {
    streamStopRef.current?.();
    const isTerminal = (st: KelanaGenerationJob["status"]) =>
      st === "completed" || st === "failed" || st === "cancelled" || st === "partial";
    if (isTerminal(targetJob.status)) return;
    const afterSeq = targetJob.events.length ? targetJob.events[targetJob.events.length - 1].seq : 0;
    streamStopRef.current = streamKelanaJob(
      targetJob.jobId,
      afterSeq,
      (updatedJob, ev) => {
        setJob(updatedJob);
        if (ev) setStatusMsg(ev.text);
        if (isTerminal(updatedJob.status)) refreshQuota();
        if (updatedJob.stagedChangeset) {
          setCheckedOps((prev) =>
            prev.size > 0
              ? prev
              : new Set(updatedJob.stagedChangeset!.operations.filter((o) => o.selectedByDefault).map((o) => o.opId)),
          );
        }
      },
      () => setError("Koneksi pembaruan progres sempat terputus; mencoba memulihkan checkpoint..."),
    );
  };

  useEffect(() => {
    let alive = true;
    const mountAbort = new AbortController();
    void kelanaApi.listSessions({ signal: mountAbort.signal }).then((res) => {
      if (!alive) return;
      setPresets(res.presets);
      setSavedSessions(res.sessions);
      setAiMode(res.aiMode);
      if (res.quota) setQuota(res.quota);
    }).catch((err) => {
      if (err instanceof KelanaApiError && err.code === "request-cancelled") return;
      if (alive) setError(err instanceof Error ? err.message : "Gagal memuat daftar sesi Kelana AI.");
    });

    if (initialSessionId) {
      const loadController = beginPending({
        kind: "load-session",
        label: "Memuat sesi Kelana AI tersimpan…",
      });
      void kelanaApi.getSession(initialSessionId, { signal: loadController.signal }).then((res) => {
        if (!alive) return;
        setSession(res.session);
        if (res.session.plan) syncPlanDraftInputs(res.session.plan);
        if (res.activeJob) {
          setJob(res.activeJob);
          if (res.activeJob.stagedChangeset) {
            setCheckedOps(new Set(res.activeJob.stagedChangeset.operations.filter((o) => o.selectedByDefault).map((o) => o.opId)));
          }
          subscribeToJob(res.activeJob);
        }
        const nextStage: WorkspaceStage = res.activeJob ? "build" : res.session.plan ? "plan" : "brief";
        setStage(nextStage);
      }).catch((err) => {
        if (err instanceof KelanaApiError && err.code === "request-cancelled") return;
        if (alive) {
          setError(err instanceof Error ? err.message : "Sesi tidak ditemukan.");
          setStage("imagine");
          onSessionUrlChange(null);
        }
      }).finally(() => {
        if (alive) endPending(loadController);
      });
    }
    return () => {
      alive = false;
      mountAbort.abort();
      pendingAbortRef.current?.abort();
      streamStopRef.current?.();
      mapHandleRef.current?.destroy();
      mapHandleRef.current = null;
    };
  }, [initialSessionId]);

  const syncPlanDraftInputs = (p: KelanaDesignPlan) => {
    setPlanTitleEdit(p.title);
    setPlanObjectiveEdit(p.experienceObjective.summary);
    setPlanTargetEdit(String(p.spatialStrategy.targetCandidateCount));
    setPlanBatchEdit(String(p.spatialStrategy.initialBatchTarget));
  };

  // Persistent MapLibre GL JS mount for Stage 04 (Build): mounts ONCE and updates in place!
  useEffect(() => {
    if (stage !== "build" || !session?.plan || !mapHostRef.current || mapFailed) return;
    const plan = session.plan;
    const candidates = job?.candidates ?? [];
    const previewRecord = buildPreviewRecord(plan, candidates);
    const curatedPins = candidates
      .filter((c) => (c.status === "curated" || c.status === "outside_boundary") && typeof c.latitude === "number" && typeof c.longitude === "number")
      .map((c) => ({ osmId: c.id, latitude: c.latitude!, longitude: c.longitude! }));

    if (mapHandleRef.current) {
      mapHandleRef.current.update({
        record: previewRecord,
        mode: "select",
        editable: false,
        selectedTarget: selectedCandId && curatedPins.some((p) => p.osmId === selectedCandId)
          ? { kind: "landmark", id: selectedCandId }
          : null,
        onMapClick: () => {},
        onSelectTarget: (target) => {
          if (target.kind === "landmark") setSelectedCandId(target.id);
        },
      });
      mapHandleRef.current.setPoiCandidates(curatedPins, selectedCandId);
      mapHandleRef.current.resize();
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        if (!mapConfigRef.current) {
          const resp = await fetch("/api/map/config", { credentials: "same-origin" });
          mapConfigRef.current = resp.ok
            ? ((await resp.json()) as MapConfig)
            : {
                mode: "offline-vector",
                styleUrl: null,
                attribution: "© OpenStreetMap contributors",
                mapLibreLicenseUrl: "",
                tileCreditCost: 0,
                routingCreditCost: 0,
                freeDailyCredits: 0,
              };
        }
        const { mountStudioMapEditor } = await import("./studio-map-editor");
        if (cancelled || !mapHostRef.current) return;
        const handle = await mountStudioMapEditor({
          container: mapHostRef.current,
          config: mapConfigRef.current,
          record: previewRecord,
          mode: "select",
          editable: false,
          selectedTarget: selectedCandId ? { kind: "landmark", id: selectedCandId } : null,
          onMapClick: () => {},
          onSelectTarget: (target) => {
            if (target.kind === "landmark") setSelectedCandId(target.id);
          },
          onSelectPoiCandidate: (id) => setSelectedCandId(id),
          onError: () => setMapFailed(true),
        });
        if (cancelled) {
          handle.destroy();
          return;
        }
        mapHandleRef.current = handle;
        handle.setPoiCandidates(curatedPins, selectedCandId);
      } catch {
        if (!cancelled) setMapFailed(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [stage, session?.plan?.approvalSnapshotHash, job?.events.length, selectedCandId, mapFailed]);

  const validateFile = (file: File): string | null => {
    if (!KELANA_ACCEPTED_FILE_RE.test(file.name)) return "Pilih file PDF, TXT, atau MD.";
    if (file.size > KELANA_MAX_FILE_BYTES) return "Ukuran file melebihi batas 2 MiB.";
    return null;
  };

  const handleCreateSession = async (directToPlan: boolean) => {
    const kind: PendingActionKind = directToPlan ? "direct-plan" : "start-brief";
    let filePayload: { fileName: string; mimeType: string; fileBase64: string } | undefined;
    if (stagedFile) {
      const invalid = validateFile(stagedFile);
      if (invalid) {
        setError(invalid);
        return;
      }
    }
    const controller = beginPending({
      kind,
      label: stagedFile
        ? "Membaca file panduan…"
        : directToPlan
          ? "Langkah 1/2 · Menyusun Creative Brief…"
          : "Menyiapkan sesi Creative Brief…",
      detail: stagedFile
        ? "Panduan diproses lokal di server aplikasi."
        : "Menghubungi Kelana AI untuk merangkum ide awal.",
      cancellable: true,
    });
    setError(null);
    try {
      if (stagedFile) {
        filePayload = {
          fileName: stagedFile.name,
          mimeType: stagedFile.type || "application/octet-stream",
          fileBase64: await fileToBase64(stagedFile),
        };
        if (controller.signal.aborted) return;
        setPendingAction({
          kind,
          label: directToPlan ? "Langkah 1/2 · Menyimpan panduan & brief…" : "Menyimpan panduan & menyiapkan brief…",
          detail: "Panduan pribadi tidak dikirim ke penyedia AI eksternal.",
          cancellable: true,
        });
      }
      const created = await kelanaApi.createSession(
        {
          prompt,
          ...(areaPresetId ? { areaPresetId } : {}),
          ...(areaLabel.trim() ? { areaLabel: areaLabel.trim() } : {}),
          format,
          ...(communitySlug ? { communitySlug } : {}),
          ...(guideText.trim() ? { guideTitle: guideTitle.trim() || "Panduan awal", guideText: guideText.trim() } : {}),
          ...(filePayload ?? {}),
        },
        { signal: controller.signal },
      );
      setSession(created.session);
      if (created.quota) setQuota(created.quota);
      onSessionUrlChange(created.session.sessionId);
      setStagedFile(null);
      setGuideText("");
      setGuideTitle("");
      try { sessionStorage.removeItem(stageStorageKey(userId)); } catch { /* ignore */ }
      if (directToPlan && created.session.brief.readyForPlan) {
        setPendingAction({
          kind: "direct-plan",
          label: "Langkah 2/2 · Menyusun Rencana Desain…",
          detail: "Menyiapkan 6 bagian rencana terstruktur dari brief.",
          cancellable: true,
        });
        setStatusMsg("Langkah 2/2 · Menyusun Rencana Desain…");
        const planRes = await kelanaApi.upsertPlan(created.session.sessionId, {}, { signal: controller.signal });
        setSession(planRes.session);
        if (planRes.quota) setQuota(planRes.quota);
        syncPlanDraftInputs(planRes.plan);
        setStage("plan");
        setStatusMsg(`Rencana desain v${planRes.plan.planVersion} siap ditinjau.`);
      } else {
        setStage("brief");
        setStatusMsg("Sesi Creative Brief dibuat. Tidak ada draf yang diubah selama sesi brief.");
      }
    } catch (err) {
      if (err instanceof KelanaApiError && err.code === "request-cancelled") return;
      setError(err instanceof Error ? err.message : "Gagal memulai sesi Kelana AI.");
    } finally {
      endPending(controller);
    }
  };

  const handleOpenSavedSession = async (sessionId: string) => {
    const controller = beginPending({
      kind: "load-session",
      label: "Memuat sesi Kelana AI…",
      cancellable: true,
    });
    setError(null);
    try {
      const res = await kelanaApi.getSession(sessionId, { signal: controller.signal });
      setSession(res.session);
      onSessionUrlChange(res.session.sessionId);
      if (res.session.plan) syncPlanDraftInputs(res.session.plan);
      if (res.activeJob) {
        setJob(res.activeJob);
        if (res.activeJob.stagedChangeset) {
          setCheckedOps(new Set(res.activeJob.stagedChangeset.operations.filter((o) => o.selectedByDefault).map((o) => o.opId)));
        }
        subscribeToJob(res.activeJob);
        setStage("build");
      } else if (res.session.plan) {
        setStage("plan");
      } else {
        setStage("brief");
      }
    } catch (err) {
      if (err instanceof KelanaApiError && err.code === "request-cancelled") return;
      setError(err instanceof Error ? err.message : "Gagal memuat sesi.");
    } finally {
      endPending(controller);
    }
  };

  const handleDeleteSavedSession = async (sessionId: string) => {
    const controller = beginPending({
      kind: "delete-session",
      label: "Menghapus sesi…",
    });
    setError(null);
    try {
      await kelanaApi.deleteSession(sessionId);
      setSavedSessions((prev) => prev.filter((s) => s.sessionId !== sessionId));
      if (session?.sessionId === sessionId) {
        setSession(null);
        setJob(null);
        onSessionUrlChange(null);
        setStage("imagine");
      }
      setStatusMsg("Sesi dan panduan pribadinya telah dihapus permanen.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus sesi.");
    } finally {
      endPending(controller);
    }
  };

  const handleBriefUpdate = async (
    payload: { message?: string; briefPatch?: Record<string, unknown> },
    restoreMessageOnFailure?: string,
  ) => {
    if (!session) return;
    const isMessage = Boolean(payload.message);
    const controller = beginPending({
      kind: isMessage ? "send-brief" : "patch-brief",
      label: isMessage ? "Kelana AI sedang menyusun balasan…" : "Menyimpan perubahan Living Brief…",
      detail: isMessage ? "Memperbarui brief & menyiapkan pertanyaan lanjutan." : undefined,
      cancellable: isMessage,
    });
    if (isMessage && payload.message) setPendingBriefText(payload.message);
    setError(null);
    try {
      const res = await kelanaApi.updateBrief(session.sessionId, payload, { signal: controller.signal });
      setSession(res.session);
      if (res.quota) setQuota(res.quota);
      if (res.planMarkedStale) {
        setStatusMsg("Brief diperbarui. Rencana desain perlu ditinjau & disetujui ulang.");
      } else {
        setStatusMsg(`Living Brief diperbarui (r${res.session.brief.briefRevision}).`);
      }
    } catch (err) {
      if (restoreMessageOnFailure) setBriefReply(restoreMessageOnFailure);
      if (err instanceof KelanaApiError && err.code === "request-cancelled") return;
      setError(err instanceof Error ? err.message : "Gagal memperbarui brief.");
    } finally {
      setPendingBriefText(null);
      endPending(controller);
    }
  };

  const handleAttachBriefGuide = async (file: File | null, pasted?: { title: string; text: string }) => {
    if (!session) return;
    if (file) {
      const invalid = validateFile(file);
      if (invalid) {
        setError(invalid);
        return;
      }
    }
    const controller = beginPending({
      kind: "attach-guide",
      label: file ? `Membaca & menyimpan "${file.name}"…` : "Menyimpan panduan lokal…",
      detail: "Panduan diproses lokal dan tidak dikirim ke penyedia AI eksternal.",
      cancellable: true,
    });
    setError(null);
    try {
      if (file) {
        const res = await kelanaApi.attachGuide(
          session.sessionId,
          {
            title: file.name,
            fileName: file.name,
            mimeType: file.type || "application/octet-stream",
            fileBase64: await fileToBase64(file),
          },
          { signal: controller.signal },
        );
        setSession(res.session);
        setStatusMsg(`Panduan "${res.doc.title}" disimpan lokal (${res.doc.chunkCount} bagian).`);
      } else if (pasted) {
        const res = await kelanaApi.attachGuide(
          session.sessionId,
          { title: pasted.title, text: pasted.text },
          { signal: controller.signal },
        );
        setSession(res.session);
        setStatusMsg(`Panduan "${res.doc.title}" disimpan lokal.`);
      }
    } catch (err) {
      if (err instanceof KelanaApiError && err.code === "request-cancelled") return;
      setError(err instanceof Error ? err.message : "Gagal menyimpan panduan.");
    } finally {
      endPending(controller);
    }
  };

  const handleRemoveBriefGuide = async (docId: string) => {
    if (!session) return;
    const controller = beginPending({
      kind: "remove-guide",
      label: "Menghapus panduan pribadi…",
    });
    setError(null);
    try {
      const res = await kelanaApi.removeGuide(session.sessionId, docId);
      setSession(res.session);
      setStatusMsg("Panduan pribadi dihapus.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus panduan.");
    } finally {
      endPending(controller);
    }
  };

  const handleBuildPlan = async (
    opts?: { instruction?: string; planPatch?: Record<string, unknown> },
    trigger: "build-plan" | "build-plan-bottom" | "sync-plan" | "revise-plan" = "build-plan",
  ) => {
    if (!session) return;
    const labelMap = {
      "build-plan": "Menyusun Rencana Desain…",
      "build-plan-bottom": "Menyusun Rencana Desain…",
      "sync-plan": "Menyinkronkan rencana ke brief terbaru…",
      "revise-plan": "Menyusun revisi rencana desain…",
    };
    const controller = beginPending({
      kind: trigger,
      label: labelMap[trigger],
      detail: "Menyiapkan 6 bagian rencana, tema narasi, dan strategi kurasi.",
      cancellable: true,
    });
    setError(null);
    try {
      const res = await kelanaApi.upsertPlan(session.sessionId, opts ?? {}, { signal: controller.signal });
      setSession(res.session);
      if (res.quota) setQuota(res.quota);
      syncPlanDraftInputs(res.plan);
      setStage("plan");
      setPlanInstruction("");
      setStatusMsg(`Rencana Desain v${res.plan.planVersion} siap ditinjau.`);
    } catch (err) {
      if (err instanceof KelanaApiError && err.code === "request-cancelled") return;
      setError(err instanceof Error ? err.message : "Gagal menyusun rencana desain.");
    } finally {
      endPending(controller);
    }
  };

  const handleApproveAndBuild = async () => {
    if (!session?.plan) return;
    const controller = beginPending({
      kind: "approve-build",
      label: "Menyetujui rencana & memulai pembuatan peta…",
      cancellable: true,
    });
    setError(null);
    try {
      const approved = await kelanaApi.approvePlan(session.sessionId, session.plan.planVersion, { signal: controller.signal });
      setSession(approved.session);
      const started = await kelanaApi.startGeneration(session.sessionId, {}, { signal: controller.signal });
      setSession(started.session);
      setJob(started.job);
      setCheckedOps(new Set());
      setSelectedCandId(null);
      setStage("build");
      setStatusMsg("Rencana disetujui. Memulai pembuatan peta bertahap...");
      subscribeToJob(started.job);
    } catch (err) {
      if (err instanceof KelanaApiError && err.code === "request-cancelled") return;
      setError(err instanceof Error ? err.message : "Gagal menyetujui atau memulai pembuatan.");
    } finally {
      endPending(controller);
    }
  };

  const handleToggleOp = (opId: string, checked: boolean) => {
    const ops = job?.stagedChangeset?.operations ?? [];
    const next = new Set(checkedOps);
    if (checked) {
      next.add(opId);
      const target = ops.find((o) => o.opId === opId);
      for (const dep of target?.dependsOnOpIds ?? []) next.add(dep);
    } else {
      next.delete(opId);
      for (const other of ops) {
        if (other.dependsOnOpIds.includes(opId)) next.delete(other.opId);
      }
    }
    setCheckedOps(next);
  };

  const handleApplyJob = async () => {
    if (!job || !session || !job.stagedChangeset || checkedOps.size === 0) return;
    const controller = beginPending({
      kind: "apply-job",
      label: "Menyimpan pilihan ke draf pribadi…",
    });
    setError(null);
    try {
      const res = await kelanaApi.applyJob(job.jobId, {
        selectedOpIds: [...checkedOps],
        title: session.plan?.title,
        idempotencyKey: `job-${job.jobId}-${checkedOps.size}`,
      });
      const unresolvedNames = job.candidates
        .filter((c) => c.status === "unresolved" || c.status === "outside_boundary")
        .map((c) => c.name);
      await onAppliedDraft({
        record: res.record,
        applyId: res.applyId,
        sessionId: session.sessionId,
        appliedCount: res.appliedOpIds.length,
        excludedCount: res.excludedOpIds.length,
        unresolvedNames,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menerapkan pilihan ke draf.");
    } finally {
      endPending(controller);
    }
  };

  const plan = session?.plan;
  const ops = job?.stagedChangeset?.operations ?? [];
  const candidates = job?.candidates ?? [];
  const filteredCandidates = candidates.filter((c) => candFilter === "all" || c.status === candFilter);
  const inspectedCandidate = candidates.find((c) => c.id === selectedCandId) ?? filteredCandidates[0] ?? null;

  const quotaInfo = kelanaQuotaLabel(quota);
  const renderPendingBar = (kinds: readonly PendingActionKind[]) => {
    if (!pendingAction || !kinds.includes(pendingAction.kind)) return null;
    return (
      <div class="kai-pending-bar" role="status" aria-live="polite" data-testid="kelana-pending-bar">
        <span class="kai-pending-copy">
          <span class="kai-spinner" aria-hidden="true" />
          <span>
            <strong>{pendingAction.label}</strong>
            {pendingAction.detail ? ` — ${pendingAction.detail}` : ""}
          </span>
        </span>
        {pendingAction.cancellable && (
          <button
            type="button"
            class="studio-tool"
            data-testid="kelana-cancel-pending-btn"
            onClick={handleCancelPending}
          >
            Batalkan
          </button>
        )}
      </div>
    );
  };

  return (
    <div class="kai-workspace" data-testid="kelana-ai-workspace" aria-busy={busy ? "true" : undefined}>
      <div class="kai-brief-field-head">
        <button type="button" class="studio-tool" onClick={onExitHome}>← Kembali ke Studio</button>
        <div class="kai-ev-badges">
          <span class="rb-badge" data-testid="kelana-workspace-mode">
            {kelanaModeLabel(session?.mode ?? aiMode, session?.fallbackReason)}
          </span>
          {quotaInfo && (
            <span
              class="rb-badge kai-quota-badge"
              data-testid="kelana-quota-badge"
              data-exhausted={quotaInfo.exhausted ? "true" : "false"}
              title={quotaInfo.title}
            >
              {quotaInfo.text}
            </span>
          )}
          {session?.privateGuideLocalOnly && (
            <span class="kai-ev-pill" data-tone="warn">Panduan diproses lokal</span>
          )}
          <button type="button" class="studio-tool" onClick={onFallbackManual}>Buat manual / templat</button>
          <button type="button" class="studio-tool" onClick={onFallbackImport}>Impor JSON</button>
        </div>
      </div>

      <nav class="kai-stage-rail" aria-label="Tahap Kelana AI">
        {([
          ["imagine", "01", "Ide", true, Boolean(session)],
          ["brief", "02", "Creative Brief", Boolean(session), Boolean(plan)],
          ["plan", "03", "Rencana Desain", Boolean(plan), plan?.status === "approved"],
          ["build", "04", "Bangun Peta", Boolean(job || plan?.status === "approved"), job?.status === "completed"],
        ] as const).map(([key, num, label, enabled, done]) => (
          <button
            key={key}
            type="button"
            class="kai-stage-tab"
            data-kai-stage={key}
            aria-current={stage === key ? "step" : undefined}
            data-done={done ? "true" : "false"}
            disabled={!enabled}
            onClick={() => setStage(key)}
          >
            <span class="kai-stage-num">{done ? "✓" : num}</span>
            <span>{label}</span>
          </button>
        ))}
      </nav>

      <p role="status" aria-live="polite" class="sr-only">{statusMsg}</p>
      {error && <p role="alert" class="rb-errors" data-testid="kelana-workspace-error">{error}</p>}

      {pendingAction?.kind === "load-session" && !session && (
        <section class="kai-card kai-load-card" role="status" aria-live="polite" data-testid="kelana-session-loading">
          <span class="kai-spinner" aria-hidden="true" />
          <span>{pendingAction.label}</span>
        </section>
      )}

      {/* FLOW 01 — IMAGINE */}
      {stage === "imagine" && !(pendingAction?.kind === "load-session" && !session) && (
        <>
          <section class="kai-stage-hero">
            <p class="kai-eyebrow">KELANA AI · 01 IDE</p>
            <h2>Petualangan apa yang ingin kamu ciptakan?</h2>
            <p>
              Mulai dari ide singkat, kawasan, atau panduan PDF/TXT/MD milikmu. Judul, batas detail, dan format tidak wajib di awal — tidak ada draf yang diubah sebelum kamu menyetujui rencana.
            </p>
          </section>

          <section class="kai-card" data-testid="kelana-imagine-composer">
            <label for="kai-prompt-input" style="font-weight:700;">Ceritakan ide petualanganmu</label>
            <textarea
              id="kai-prompt-input"
              class="kai-composer-textarea"
              maxLength={1200}
              value={prompt}
              disabled={busy}
              placeholder="Contoh: Aku mau bikin game eksplorasi Blok M buat mahasiswa, fokus sejarah arsitektur dan ruang publik, santai 120 menit..."
              onInput={(e) => {
                const val = e.currentTarget.value;
                setPrompt(val);
                writeSavedComposer({ prompt: val, areaPresetId, areaLabel, format });
              }}
            />

            <div>
              <small style="font-weight:700; display:block; margin-bottom:0.3rem;">Atau mulai dari contoh:</small>
              <div class="kai-chip-row">
                {EXAMPLE_CHIPS.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    class="kai-chip"
                    data-example-chip={chip.id}
                    disabled={busy}
                    onClick={() => {
                      setPrompt(chip.prompt);
                      setAreaPresetId(chip.presetId);
                      const preset = presets.find((p) => p.id === chip.presetId);
                      setAreaLabel(preset?.label ?? "");
                      setFormat(chip.format);
                    }}
                  >
                    <strong>{chip.tag}:</strong> {chip.label}
                  </button>
                ))}
              </div>
            </div>

            <div class="kai-grid-2">
              <label class="rb-field">
                <span>Kawasan / Area (opsional)</span>
                <select
                  id="kai-area-preset"
                  value={areaPresetId}
                  disabled={busy}
                  onChange={(e) => {
                    const id = e.currentTarget.value;
                    setAreaPresetId(id);
                    const hit = presets.find((p) => p.id === id);
                    if (hit) setAreaLabel(hit.label);
                  }}
                >
                  <option value="">Tentukan nanti / deteksi dari ide</option>
                  {presets.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </label>

              <label class="rb-field">
                <span>Nama area kustom (opsional)</span>
                <input
                  id="kai-area-custom"
                  type="text"
                  maxLength={80}
                  value={areaLabel}
                  disabled={busy}
                  placeholder="Contoh: Blok M, Jakarta Selatan"
                  onInput={(e) => setAreaLabel(e.currentTarget.value)}
                />
              </label>
            </div>

            <div style="display:grid; gap:0.35rem;">
              <span style="font-size:0.86rem; font-weight:700;">Format permainan (opsional)</span>
              <div class="kai-chip-row" role="group" aria-label="Pilih format permainan">
                {(["undecided", "claim-the-city", "hide-and-seek"] as const).map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    class="kai-chip"
                    data-kai-format={choice}
                    aria-pressed={format === choice}
                    disabled={busy}
                    onClick={() => setFormat(choice)}
                  >
                    {formatFriendlyLabel(choice)}
                  </button>
                ))}
              </div>
            </div>

            {ownedCommunities.length > 0 && (
              <label class="rb-field">
                <span>Kepemilikan draf (opsional)</span>
                <select value={communitySlug} disabled={busy} onChange={(e) => setCommunitySlug(e.currentTarget.value)}>
                  <option value="">Pribadi</option>
                  {ownedCommunities.map((c) => (
                    <option key={c.slug} value={c.slug}>{c.name} (Komunitas)</option>
                  ))}
                </select>
              </label>
            )}

            <div style="display:grid; gap:0.4rem;">
              <div class="kai-chip-row">
                <button type="button" class="secondary" disabled={busy} onClick={() => entryFileRef.current?.click()}>
                  Lampirkan panduan PDF / TXT / MD
                </button>
                <button type="button" class="studio-tool" disabled={busy} onClick={() => setGuidePasteOpen((v) => !v)}>
                  {guidePasteOpen ? "Tutup kotak tempel" : "Tempel teks panduan"}
                </button>
                <input
                  ref={entryFileRef}
                  hidden
                  type="file"
                  accept=".pdf,.txt,.md"
                  aria-label="Lampirkan file panduan PDF, TXT, atau MD"
                  onChange={(e) => {
                    const f = e.currentTarget.files?.[0] ?? null;
                    e.currentTarget.value = "";
                    if (!f) return;
                    const errMsg = validateFile(f);
                    if (errMsg) { setError(errMsg); return; }
                    setError(null);
                    setStagedFile(f);
                  }}
                />
              </div>
              {stagedFile && (
                <div class="studio-ai-attachment">
                  <span>{stagedFile.name} <small>· Belum diunggah · {(stagedFile.size / 1024).toFixed(1)} KiB</small></span>
                  <button type="button" class="studio-tool" onClick={() => setStagedFile(null)}>Hapus</button>
                </div>
              )}
              {guidePasteOpen && (
                <div class="kai-card kai-guide-paste" style="padding:0.7rem;">
                  <input
                    id="kai-guide-title"
                    type="text"
                    maxLength={120}
                    value={guideTitle}
                    placeholder="Judul panduan (contoh: Catatan Jalan Kaki Blok M)"
                    onInput={(e) => setGuideTitle(e.currentTarget.value)}
                  />
                  <textarea
                    id="kai-guide-text"
                    rows={4}
                    maxLength={KELANA_MAX_GUIDE_CHARS}
                    value={guideText}
                    placeholder="Tempel teks atau daftar lokasi dari panduan pribadimu (maks 50.000 karakter)..."
                    onInput={(e) => setGuideText(e.currentTarget.value)}
                  />
                </div>
              )}
              <p class="kai-privacy-note">
                Batas file 2 MiB (maks 50.000 karakter). Panduan pribadi dan kunci jawaban tetap tersimpan &amp; diproses lokal di server aplikasi — tidak dikirim ke penyedia AI eksternal.
              </p>
            </div>

            {renderPendingBar(["start-brief", "direct-plan"])}

            <div class="kai-hero-actions">
              <button
                type="button"
                class="kai-cta-lime"
                data-testid="kelana-start-brief-btn"
                disabled={busy || (!prompt.trim() && !areaPresetId && !areaLabel.trim() && !stagedFile && !guideText.trim())}
                onClick={() => void handleCreateSession(false)}
              >
                {pendingAction?.kind === "start-brief" ? (
                  <><span class="kai-spinner" aria-hidden="true" />Menyiapkan…</>
                ) : (
                  "Mulai Creative Brief →"
                )}
              </button>
              <button
                type="button"
                class="secondary"
                data-testid="kelana-direct-plan-btn"
                disabled={busy || prompt.trim().length < 24}
                onClick={() => void handleCreateSession(true)}
              >
                {pendingAction?.kind === "direct-plan" ? (
                  <><span class="kai-spinner" aria-hidden="true" />Menyusun…</>
                ) : (
                  "Langsung Susun Rencana"
                )}
              </button>
            </div>
          </section>

          {savedSessions.length > 0 && (
            <section class="kai-card" data-testid="kelana-saved-sessions">
              <h3 style="margin:0; font-size:1.02rem;">Sesi Kelana AI yang tersimpan</h3>
              {savedSessions.map((item) => (
                <div key={item.sessionId} class="kai-resume-row">
                  <div class="kai-resume-meta">
                    <strong>{item.title}</strong>
                    <small>
                      {item.areaLabel} · {formatFriendlyLabel(item.format)} · Tahap: {item.stage}
                      {item.guideCount > 0 ? ` · ${item.guideCount} panduan lokal` : ""}
                    </small>
                  </div>
                  <div class="kai-resume-actions">
                    <button type="button" class="secondary" disabled={busy} onClick={() => void handleOpenSavedSession(item.sessionId)}>
                      Lanjutkan
                    </button>
                    <button type="button" class="studio-tool" disabled={busy} onClick={() => void handleDeleteSavedSession(item.sessionId)}>
                      Hapus
                    </button>
                  </div>
                </div>
              ))}
            </section>
          )}
        </>
      )}

      {/* FLOW 02 — CREATIVE BRIEF */}
      {stage === "brief" && session && (
        <div class="kai-brief-split" data-testid="kelana-brief-stage">
          <div style="display:grid; gap:0.8rem; min-width:0;">
            <details class="kai-card kai-mobile-only">
              <summary style="font-weight:700; cursor:pointer;">
                Living Brief (r{session.brief.briefRevision}) · {session.brief.areaLabel.value || "Area belum dipilih"} · {session.brief.openDecisions.length} terbuka
              </summary>
              <div style="margin-top:0.75rem;">
                <LivingBriefEditor
                  session={session}
                  presets={presets}
                  busy={busy}
                  idPrefix="m-"
                  testId="kelana-living-brief-mobile"
                  onPatch={(briefPatch) => handleBriefUpdate({ briefPatch })}
                  onAttachGuide={handleAttachBriefGuide}
                  onRemoveGuide={handleRemoveBriefGuide}
                />
              </div>
            </details>

            <section class="kai-card">
              <div class="kai-brief-field-head">
                <div>
                  <p class="kai-eyebrow kai-eyebrow-dark">02 KEMBANGKAN VISI</p>
                  <h3 style="margin:0.1rem 0 0;">Dialog Creative Brief</h3>
                </div>
                <span class="rb-badge">{session.brief.readyForPlan ? "✓ Siap ke Rencana" : `${session.brief.openDecisions.length} keputusan terbuka`}</span>
              </div>

              {session.brief.conflicts.map((conflict, idx) => (
                <div key={idx} role="alert" class="kai-privacy-note" style="background:#feece6; border-color:#dfa094; color:#7c2d12;" data-testid="kelana-brief-conflict">
                  <strong>▲ Potensi benturan:</strong> {conflict}
                </div>
              ))}

              {session.brief.readyForPlan && (
                <div class="kai-banner-applied" data-testid="kelana-brief-ready-banner">
                  <span>Brief sudah cukup lengkap — tidak perlu menjawab pertanyaan tambahan bila sudah sesuai.</span>
                  <button type="button" class="kai-cta-lime" data-testid="kelana-to-plan-btn" disabled={busy} onClick={() => void handleBuildPlan(undefined, "build-plan")}>
                    {pendingAction?.kind === "build-plan" ? (
                      <><span class="kai-spinner" aria-hidden="true" />Menyusun…</>
                    ) : (
                      "Susun Rencana Desain →"
                    )}
                  </button>
                </div>
              )}

              <div class="kai-thread" aria-label="Percakapan brief">
                {session.turns.map((turn) => (
                  <p key={turn.id} class="kai-turn" data-role={turn.role}>
                    {turn.content}
                    {turn.role === "assistant" && turn.mode && (
                      <span style="display:block; margin-top:0.25rem; font-size:0.72rem; opacity:0.78;">
                        {kelanaModeLabel(turn.mode, turn.fallbackReason)}
                      </span>
                    )}
                  </p>
                ))}
                {pendingBriefText && (
                  <>
                    <p class="kai-turn kai-turn-optimistic" data-role="user" data-testid="kelana-brief-optimistic-user">
                      {pendingBriefText}
                    </p>
                    <p class="kai-turn kai-turn-pending" data-role="assistant" role="status" aria-live="polite" data-testid="kelana-brief-typing">
                      <span class="kai-spinner" aria-hidden="true" />
                      Kelana AI sedang menyusun balasan…
                    </p>
                  </>
                )}
              </div>

              {session.brief.openDecisions.length > 0 && (
                <div style="display:grid; gap:0.55rem;" data-testid="kelana-open-decisions">
                  {session.brief.openDecisions.map((dec) => (
                    <div key={dec.id} class="kai-plan-section" style="padding:0.7rem;">
                      <strong style="font-size:0.9rem;">{dec.question}</strong>
                      <small style="color:#4f6457;">{dec.consequentialReason}</small>
                      <div class="kai-direction-grid">
                        {dec.options.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            class="kai-direction-card"
                            disabled={busy}
                            data-decision-option={`${dec.id}:${opt.value}`}
                            onClick={() => {
                              if (dec.field === "areaLabel") void handleBriefUpdate({ briefPatch: { areaPresetId: opt.value } });
                              else if (dec.field === "themeDirection") void handleBriefUpdate({ briefPatch: { directionId: opt.value } });
                              else if (dec.field === "format") void handleBriefUpdate({ briefPatch: { format: opt.value } });
                              else if (dec.field === "durationMinutes") {
                                const [d, t] = opt.value.split(":").map(Number);
                                void handleBriefUpdate({ briefPatch: { durationMinutes: d, teamCount: t } });
                              }
                            }}
                          >
                            <strong>{opt.label}</strong>
                            {opt.description && <small>{opt.description}</small>}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {!session.brief.themeDirection.value && (
                <div style="display:grid; gap:0.4rem;">
                  <small><strong>Usulan arah kreatif (bukan fakta lapangan):</strong></small>
                  <div class="kai-direction-grid">
                    {session.brief.directions.slice(0, 3).map((dir) => (
                      <button
                        key={dir.id}
                        type="button"
                        class="kai-direction-card"
                        disabled={busy}
                        onClick={() => void handleBriefUpdate({ briefPatch: { directionId: dir.id } })}
                      >
                        <strong>{dir.title}</strong>
                        <small>{dir.subtitle}</small>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {renderPendingBar(["send-brief", "patch-brief", "attach-guide", "remove-guide", "build-plan", "build-plan-bottom"])}

              <form
                style="display:grid; gap:0.45rem;"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!briefReply.trim() || busy) return;
                  const msg = briefReply.trim();
                  setBriefReply("");
                  void handleBriefUpdate({ message: msg }, msg);
                }}
              >
                <label class="rb-field">
                  <span>Jawab pertanyaan atau tambah catatan</span>
                  <textarea
                    id="kai-brief-message"
                    rows={2}
                    maxLength={1200}
                    value={briefReply}
                    disabled={busy}
                    placeholder="Contoh: Pilih arah Lintas Masa, 120 menit untuk 4 tim, tanpa pembelian wajib..."
                    onInput={(e) => setBriefReply(e.currentTarget.value)}
                  />
                </label>
                <div class="kai-hero-actions">
                  <button type="submit" class="secondary" disabled={busy || !briefReply.trim()}>
                    {pendingAction?.kind === "send-brief" ? (
                      <><span class="kai-spinner" aria-hidden="true" />Mengirim…</>
                    ) : (
                      "Kirim ke Brief"
                    )}
                  </button>
                  <button
                    type="button"
                    class="kai-cta-lime"
                    data-testid="kelana-generate-plan-btn"
                    disabled={busy || !session.brief.areaLabel.value.trim()}
                    onClick={() => void handleBuildPlan(undefined, "build-plan-bottom")}
                  >
                    {pendingAction?.kind === "build-plan-bottom" ? (
                      <><span class="kai-spinner" aria-hidden="true" />Menyusun…</>
                    ) : plan ? (
                      "Perbarui Rencana Desain →"
                    ) : (
                      "Susun Rencana Desain →"
                    )}
                  </button>
                </div>
              </form>
            </section>
          </div>

          <div class="kai-desktop-only" style="min-width:0;">
            <LivingBriefEditor
              session={session}
              presets={presets}
              busy={busy}
              onPatch={(briefPatch) => handleBriefUpdate({ briefPatch })}
              onAttachGuide={handleAttachBriefGuide}
              onRemoveGuide={handleRemoveBriefGuide}
            />
          </div>
        </div>
      )}

      {/* FLOW 03 — VERSIONED GAME DESIGN PLAN */}
      {stage === "plan" && session && plan && (
        <div style="display:grid; gap:0.85rem;" data-testid="kelana-plan-stage">
          <section class="kai-stage-hero">
            <div class="kai-brief-field-head">
              <p class="kai-eyebrow">
                03 RENCANA DESAIN · v{plan.planVersion} · TERIKAT BRIEF r{plan.briefRevision}
              </p>
              <span class="kai-hero-pill" data-testid="kelana-plan-status">
                {plan.status === "approved"
                  ? "✓ Disetujui"
                  : plan.status === "stale" || plan.briefRevision !== session.brief.briefRevision
                    ? "▲ Perlu persetujuan ulang"
                    : "○ Menunggu persetujuan"}
              </span>
            </div>
            <h2>{plan.title}</h2>
            <p>{plan.subtitle}</p>
            <div class="kai-hero-steps">
              <span class="kai-hero-pill">{plan.gameplayComposition.rulesetLabel}</span>
              <span class="kai-hero-pill">{plan.pacingAssumptions.durationMinutes} menit · {plan.pacingAssumptions.teamCount} tim</span>
              <span class="kai-hero-pill">Target {plan.spatialStrategy.targetCandidateCount} kandidat (batch awal {plan.spatialStrategy.initialBatchTarget})</span>
              <span class="kai-hero-pill">Belum terverifikasi lapangan</span>
            </div>
          </section>

          {(plan.status === "stale" || plan.briefRevision !== session.brief.briefRevision) && (
            <div class="kai-banner-applied" style="background:#fdf3dc; border-color:#c2872b;" data-testid="kelana-plan-stale-banner">
              <span>▲ Brief telah berubah (r{session.brief.briefRevision}) setelah rencana v{plan.planVersion}. Perbarui rencana dan setujui ulang sebelum membangun peta.</span>
              <button type="button" class="secondary" disabled={busy} onClick={() => void handleBuildPlan(undefined, "sync-plan")}>
                {pendingAction?.kind === "sync-plan" ? (
                  <><span class="kai-spinner" aria-hidden="true" />Menyinkronkan…</>
                ) : (
                  `Sinkronkan ke Brief r${session.brief.briefRevision}`
                )}
              </button>
            </div>
          )}

          {plan.revisionDiff.length > 0 && (
            <section class="kai-card" data-testid="kelana-plan-diff">
              <strong style="font-size:0.9rem;">Perubahan dari rencana sebelumnya (v{plan.planVersion - 1} → v{plan.planVersion})</strong>
              <div class="kai-diff-list">
                {plan.revisionDiff.map((d, i) => (
                  <div key={i} class="kai-diff-row">
                    <strong>{d.section} · {d.label}</strong>
                    <div class="kai-diff-before">{d.before}</div>
                    <div class="kai-diff-after">{d.after}</div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div class="kai-plan-grid">
            <article class="kai-plan-section">
              <small class="kai-eyebrow kai-eyebrow-dark">1 / 6 · PENGALAMAN</small>
              <h4>Tujuan &amp; Nuansa Emosi</h4>
              <p style="margin:0; font-size:0.88rem;">{plan.experienceObjective.summary}</p>
              <small><strong>Nuansa:</strong> {plan.experienceObjective.emotionalIntent}</small>
              <small><strong>Peserta:</strong> {plan.experienceObjective.targetAudience}</small>
              <small><strong>Kesan akhir:</strong> {plan.experienceObjective.playerTakeaway}</small>
            </article>

            <article class="kai-plan-section">
              <small class="kai-eyebrow kai-eyebrow-dark">2 / 6 · NARASI</small>
              <h4>Tema Non-Linear</h4>
              {plan.narrativeThemes.map((t) => (
                <div key={t.id} style="padding-bottom:0.35rem; border-bottom:1px solid #e5ece2;">
                  <strong>{t.name}</strong>
                  <p style="margin:0.1rem 0 0; font-size:0.84rem;">{t.description}</p>
                </div>
              ))}
              <small style="color:#4f6457;"><em>{plan.narrativeThemes[0]?.nonZoneNote}</em></small>
            </article>

            <article class="kai-plan-section">
              <small class="kai-eyebrow kai-eyebrow-dark">3 / 6 · SPASIAL</small>
              <h4>Strategi Kurasi Spasial</h4>
              <small><strong>Area:</strong> {plan.spatialStrategy.areaLabel}</small>
              <small><strong>Titik mulai awal:</strong> {plan.spatialStrategy.startAreaHint}</small>
              <small><strong>Cakupan batch:</strong> {plan.spatialStrategy.initialBatchTarget} awal dari target {plan.spatialStrategy.targetCandidateCount} kandidat</small>
              <p style="margin:0; font-size:0.84rem;">{plan.spatialStrategy.clusteringNotes}</p>
              <small><strong>Sumber data:</strong> {plan.spatialStrategy.dataSources.join(" · ")}</small>
            </article>

            <article class="kai-plan-section">
              <small class="kai-eyebrow kai-eyebrow-dark">4 / 6 · GAMEPLAY</small>
              <h4>Komposisi Tantangan</h4>
              <small><strong>Aturan aktif:</strong> {plan.gameplayComposition.rulesetLabel}</small>
              <small><strong>Tipe didukung:</strong> {plan.gameplayComposition.supportedPrimitives.join(", ")}</small>
              {plan.gameplayComposition.challengeMix.map((m) => (
                <small key={m.label}>• <strong>{m.label}</strong> (~{m.targetCount}): {m.rationale}</small>
              ))}
              <small style="color:#4f6457;">{plan.gameplayComposition.ownershipLabel}</small>
            </article>

            <article class="kai-plan-section">
              <small class="kai-eyebrow kai-eyebrow-dark">5 / 6 · PACING</small>
              <h4>Asumsi Pacing &amp; Upaya</h4>
              <small><strong>Durasi:</strong> {plan.pacingAssumptions.durationMinutes} mnt · <strong>Tim:</strong> {plan.pacingAssumptions.teamCount} ({plan.pacingAssumptions.minTeamSize}–{plan.pacingAssumptions.maxTeamSize} orang)</small>
              <small><strong>Kapasitas ilustratif:</strong> {plan.pacingAssumptions.illustrativeCapacityRange} (~{plan.pacingAssumptions.estimatedStopMinutes} mnt/titik + {plan.pacingAssumptions.estimatedWalkMinutesPerHop} mnt jalan)</small>
              <small>{plan.pacingAssumptions.queueAssumptions}</small>
              <p class="kai-privacy-note" style="font-size:0.78rem;">{plan.pacingAssumptions.illustrativeCapacityNote}</p>
            </article>

            <article class="kai-plan-section">
              <small class="kai-eyebrow kai-eyebrow-dark">6 / 6 · KELAYAKAN &amp; BUKTI</small>
              <h4>Batasan &amp; Kebutuhan Survei</h4>
              <div style="display:grid; gap:0.2rem;">
                {plan.feasibilityEvidence.assumptions.map((a, idx) => (
                  <small key={idx}>
                    <span class="kai-origin" data-origin={a.origin}>{originBadge(a.origin).symbol} {originBadge(a.origin).label}</span>{" "}
                    {a.text}
                  </small>
                ))}
              </div>
              {plan.feasibilityEvidence.limitations.map((lim, idx) => (
                <small key={idx} style="color:#6b4704;">▲ {lim}</small>
              ))}
            </article>
          </div>

          <section class="kai-card">
            <details>
              <summary style="font-weight:700; cursor:pointer;">Sunting rencana langsung atau minta revisi (membuat versi baru &amp; perlu persetujuan ulang)</summary>
              <div style="display:grid; gap:0.6rem; margin-top:0.7rem;">
                <div class="kai-grid-2">
                  <label class="rb-field">
                    <span>Judul rencana</span>
                    <input id="kai-plan-title-input" type="text" maxLength={80} value={planTitleEdit} disabled={busy} onInput={(e) => setPlanTitleEdit(e.currentTarget.value)} />
                  </label>
                  <label class="rb-field">
                    <span>Format</span>
                    <select
                      value={plan.format}
                      disabled={busy}
                      onChange={(e) => void handleBuildPlan({ planPatch: { format: e.currentTarget.value as RulebookFormat } }, "revise-plan")}
                    >
                      <option value="claim-the-city">Claim the City (Tim · tanpa zona)</option>
                      <option value="hide-and-seek">Hide &amp; Seek</option>
                    </select>
                  </label>
                </div>
                <label class="rb-field">
                  <span>Ringkasan tujuan pengalaman</span>
                  <textarea rows={2} maxLength={260} value={planObjectiveEdit} disabled={busy} onInput={(e) => setPlanObjectiveEdit(e.currentTarget.value)} />
                </label>
                <div class="kai-grid-2">
                  <label class="rb-field">
                    <span>Target total kandidat (3–24)</span>
                    <input type="number" min={3} max={24} value={planTargetEdit} disabled={busy} onInput={(e) => setPlanTargetEdit(e.currentTarget.value)} />
                  </label>
                  <label class="rb-field">
                    <span>Batch awal (3–8)</span>
                    <input type="number" min={3} max={8} value={planBatchEdit} disabled={busy} onInput={(e) => setPlanBatchEdit(e.currentTarget.value)} />
                  </label>
                </div>
                <label class="rb-field">
                  <span>Atau instruksi revisi percakapan (opsional)</span>
                  <input
                    id="kai-plan-revision-input"
                    type="text"
                    maxLength={400}
                    value={planInstruction}
                    disabled={busy}
                    placeholder="Contoh: Ubah jadi 90 menit untuk 3 tim dengan 10 kandidat..."
                    onInput={(e) => setPlanInstruction(e.currentTarget.value)}
                  />
                </label>
                <button
                  type="button"
                  class="secondary"
                  data-testid="kelana-save-plan-revision-btn"
                  disabled={busy}
                  onClick={() =>
                    void handleBuildPlan(
                      {
                        instruction: planInstruction.trim() || undefined,
                        planPatch: {
                          title: planTitleEdit.trim() || undefined,
                          objectiveSummary: planObjectiveEdit.trim() || undefined,
                          targetCandidateCount: Number(planTargetEdit) || undefined,
                          initialBatchTarget: Number(planBatchEdit) || undefined,
                        },
                      },
                      "revise-plan",
                    )
                  }
                >
                  {pendingAction?.kind === "revise-plan" ? (
                    <><span class="kai-spinner" aria-hidden="true" />Menyimpan revisi…</>
                  ) : (
                    `Simpan Revisi Rencana (v${plan.planVersion + 1})`
                  )}
                </button>
              </div>
            </details>

            {renderPendingBar(["sync-plan", "revise-plan", "approve-build"])}

            <div class="kai-hero-actions">
              <button type="button" class="secondary" disabled={busy} onClick={() => setStage("brief")}>← Kembali ke Brief</button>
              <button
                type="button"
                class="kai-cta-lime"
                data-testid="kelana-approve-plan-btn"
                disabled={busy || plan.status === "stale" || plan.briefRevision !== session.brief.briefRevision}
                onClick={() => void handleApproveAndBuild()}
              >
                {pendingAction?.kind === "approve-build" ? (
                  <><span class="kai-spinner" aria-hidden="true" />Memproses…</>
                ) : (
                  "Setujui Rencana & Mulai Bangun →"
                )}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* FLOW 04 — PROGRESSIVE MAP GENERATION & SELECTIVE APPLY */}
      {stage === "build" && session && plan && (
        <div style="display:grid; gap:0.85rem;" data-testid="kelana-build-stage">
          <section class="kai-card">
            <div class="kai-brief-field-head">
              <div>
                <p class="kai-eyebrow kai-eyebrow-dark">04 BANGUN PETA · {plan.title} (v{plan.planVersion})</p>
                <h3 style="margin:0.1rem 0 0;">
                  {job?.status === "running"
                    ? "Membangun pratinjau gamepack secara bertahap…"
                    : job?.status === "completed"
                      ? "Pratinjau siap ditinjau & dipilih"
                      : job?.status === "cancelled"
                        ? "Pembuatan dibatalkan — checkpoint valid tetap tersimpan"
                        : job?.status === "partial" || job?.status === "failed"
                          ? "Sebagian tahap gagal — kamu bisa mengulang tahap gagal saja"
                          : "Siap membangun pratinjau"}
                </h3>
              </div>
              <div class="kai-ev-badges">
                {job && (
                  <>
                    <span class="rb-badge" data-testid="kelana-job-status" data-status={job.status}>
                      {job.status === "completed"
                        ? "Selesai"
                        : job.status === "running"
                          ? "Berjalan"
                          : job.status === "queued"
                            ? "Antre"
                            : job.status === "partial"
                              ? "Parsial"
                              : job.status === "cancelled"
                                ? "Dibatalkan"
                                : "Gagal"}
                    </span>
                    <span class="rb-badge">{kelanaModeLabel(job.mode, job.fallbackReason)}</span>
                    <span class="rb-badge">
                      Panggilan AI: {job.budgetUsed.providerCalls}/{job.budgetUsed.maxProviderCalls} · OSM: {job.budgetUsed.osmCalls}
                    </span>
                  </>
                )}
              </div>
            </div>

            {job && (
              <div class="kai-build-progress" data-testid="kelana-job-stages">
                {job.stages.map((st, idx) => (
                  <div key={st.id} class="kai-prog-step" data-stage-id={st.id} data-status={st.status}>
                    <strong>
                      {st.status === "done" ? (
                        "✓"
                      ) : st.status === "running" ? (
                        <span class="kai-prog-dot" aria-hidden="true">●</span>
                      ) : st.status === "failed" ? (
                        "◆"
                      ) : st.status === "cancelled" ? (
                        "▲"
                      ) : (
                        `${idx + 1}.`
                      )}{" "}
                      {st.label}
                    </strong>
                    <small style="color:#4f6457;">{st.message || (st.status === "pending" ? "Menunggu" : st.status)}</small>
                  </div>
                ))}
              </div>
            )}

            {renderPendingBar(["cancel-job", "retry-job", "extend-batch", "apply-job"])}

            <div class="kai-chip-row">
              {job?.status === "running" && (
                <button
                  type="button"
                  class="secondary"
                  data-testid="kelana-cancel-job-btn"
                  disabled={busy}
                  onClick={async () => {
                    const controller = beginPending({
                      kind: "cancel-job",
                      label: "Membatalkan pembuatan peta…",
                    });
                    try {
                      const res = await kelanaApi.cancelJob(job.jobId, { signal: controller.signal });
                      setJob(res.job);
                      streamStopRef.current?.();
                      setStatusMsg("Pembuatan peta dibatalkan.");
                    } catch (err) {
                      if (!(err instanceof KelanaApiError && err.code === "request-cancelled")) {
                        setError(err instanceof Error ? err.message : "Gagal membatalkan.");
                      }
                    } finally {
                      endPending(controller);
                    }
                  }}
                >
                  {pendingAction?.kind === "cancel-job" ? (
                    <><span class="kai-spinner" aria-hidden="true" />Membatalkan…</>
                  ) : (
                    "Batalkan pembuatan"
                  )}
                </button>
              )}
              {(job?.status === "failed" || job?.status === "partial" || job?.status === "cancelled") && (
                <button
                  type="button"
                  class="secondary"
                  data-testid="kelana-retry-job-btn"
                  disabled={busy}
                  onClick={async () => {
                    const controller = beginPending({
                      kind: "retry-job",
                      label: "Mengulang tahap yang belum selesai…",
                    });
                    setError(null);
                    try {
                      const res = await kelanaApi.retryJob(job.jobId, { signal: controller.signal });
                      setJob(res.job);
                      subscribeToJob(res.job);
                    } catch (err) {
                      if (!(err instanceof KelanaApiError && err.code === "request-cancelled")) {
                        setError(err instanceof Error ? err.message : "Gagal mengulang tahap.");
                      }
                    } finally {
                      endPending(controller);
                    }
                  }}
                >
                  {pendingAction?.kind === "retry-job" ? (
                    <><span class="kai-spinner" aria-hidden="true" />Mengulang…</>
                  ) : (
                    "Coba ulang tahap gagal"
                  )}
                </button>
              )}
              {job?.status === "completed" && job.canExtendBatch && (
                <button
                  type="button"
                  class="secondary"
                  data-testid="kelana-extend-batch-btn"
                  disabled={busy}
                  onClick={async () => {
                    const controller = beginPending({
                      kind: "extend-batch",
                      label: "Memperluas batch kandidat berikutnya…",
                    });
                    setError(null);
                    try {
                      const started = await kelanaApi.startGeneration(session.sessionId, { extend: true }, { signal: controller.signal });
                      setSession(started.session);
                      setJob(started.job);
                      setCheckedOps(new Set());
                      subscribeToJob(started.job);
                    } catch (err) {
                      if (!(err instanceof KelanaApiError && err.code === "request-cancelled")) {
                        setError(err instanceof Error ? err.message : "Gagal memperluas batch.");
                      }
                    } finally {
                      endPending(controller);
                    }
                  }}
                >
                  {pendingAction?.kind === "extend-batch" ? (
                    <><span class="kai-spinner" aria-hidden="true" />Memperluas…</>
                  ) : (
                    "Perluas batch berikutnya"
                  )}
                </button>
              )}
              <button
                type="button"
                class="studio-tool"
                onClick={async () => {
                  if (!job) return;
                  try {
                    const fresh = await kelanaApi.getJob(job.jobId);
                    setJob(fresh.job);
                    if (fresh.job.stagedChangeset && checkedOps.size === 0) {
                      setCheckedOps(new Set(fresh.job.stagedChangeset.operations.filter((o) => o.selectedByDefault).map((o) => o.opId)));
                    }
                  } catch { /* ignore */ }
                }}
              >
                Muat ulang checkpoint
              </button>
            </div>

            {job?.shortfallNote && (
              <p class="kai-privacy-note" style="background:#fdf3dc; border-color:#dfc071;" data-testid="kelana-shortfall-note">
                {job.shortfallNote}
              </p>
            )}

            {job?.validationPreview && (
              <div class="kai-ev-badges" data-testid="kelana-validation-preview">
                <span class="kai-ev-pill" data-tone={job.validationPreview.structuralOk ? "ok" : "err"}>
                  {job.validationPreview.structuralOk ? "✓ Struktur aturan valid" : `◆ ${job.validationPreview.structuralErrors.length} error struktur`}
                </span>
                <span class="kai-ev-pill" data-tone="warn">
                  ▲ {job.validationPreview.fieldCheckPendingCount} titik belum dicek lapangan
                </span>
                <span class="kai-ev-pill">
                  Uji coba privat: {job.validationPreview.privatePlaytestEligible ? "Siap" : "Menunggu cek lapangan manual"}
                </span>
              </div>
            )}
          </section>

          <div class="kai-build-layout">
            <div style="display:grid; gap:0.75rem; min-width:0;">
              <div class="kai-card" style="padding:0.7rem;">
                <div class="kai-brief-field-head">
                  <strong style="font-size:0.9rem;">Pratinjau Peta Langsung</strong>
                  <small>{candidates.filter((c) => c.status === "curated").length} kandidat terpetakan</small>
                </div>
                {mapFailed ? (
                  <div class="kai-privacy-note" data-testid="kelana-map-fallback">
                    Peta tidak dapat dimuat di perangkat ini. Gunakan daftar kandidat di samping untuk meninjau dan memilih seluruh lokasi.
                  </div>
                ) : (
                  <div class="kai-map-canvas-wrap" data-testid="kelana-build-map">
                    <div ref={mapHostRef} class="board-map-canvas" />
                  </div>
                )}
                {job?.attribution?.notice && <small style="color:#4f6457;">{job.attribution.notice}</small>}
              </div>

              {inspectedCandidate && (
                <section class="kai-card" data-testid="kelana-candidate-inspector">
                  <div class="kai-brief-field-head">
                    <div>
                      <small class="kai-eyebrow kai-eyebrow-dark">INSPEKTOR KANDIDAT</small>
                      <h4 style="margin:0.1rem 0 0;">{inspectedCandidate.name}</h4>
                    </div>
                    <span class="kai-ev-pill" data-tone={inspectedCandidate.status === "curated" ? "ok" : "warn"}>
                      {inspectedCandidate.status === "curated"
                        ? "Terkurasi"
                        : inspectedCandidate.status === "unresolved"
                          ? "Belum terpetakan"
                          : inspectedCandidate.status === "outside_boundary"
                            ? "Di luar batas"
                            : inspectedCandidate.status === "duplicate"
                              ? "Duplikat"
                              : "Cadangan"}
                    </span>
                  </div>
                  <div class="kai-ev-badges">
                    <span class="kai-ev-pill" data-tone={inspectedCandidate.evidenceState.sourceGrounded ? "ok" : "err"}>
                      {inspectedCandidate.evidenceState.sourceGrounded ? `✓ Sumber: ${inspectedCandidate.osmId || inspectedCandidate.source}` : "◆ Koordinat belum ditemukan"}
                    </span>
                    <span class="kai-ev-pill">
                      {inspectedCandidate.evidenceState.aiAssisted ? "Dibantu AI / Templat" : "Data sumber"}
                    </span>
                    <span class="kai-ev-pill" data-tone={inspectedCandidate.evidenceState.structurallyValid ? "ok" : "warn"}>
                      Struktur: {inspectedCandidate.evidenceState.structurallyValid ? "Valid" : "Perlu tinjau"}
                    </span>
                    <span class="kai-ev-pill" data-tone="warn">Lapangan: Belum dicek</span>
                  </div>
                  <p style="margin:0; font-size:0.86rem;">{inspectedCandidate.discoveryValue || inspectedCandidate.reason}</p>
                  {inspectedCandidate.themeName && <small><strong>Tema narasi (non-zona):</strong> {inspectedCandidate.themeName}</small>}
                  {inspectedCandidate.unknowns.length > 0 && (
                    <small style="color:#6b4704;"><strong>Belum diketahui:</strong> {inspectedCandidate.unknowns.join(" · ")}</small>
                  )}
                  {inspectedCandidate.challengeOpId && (() => {
                    const chOp = ops.find((o) => o.opId === inspectedCandidate.challengeOpId);
                    if (!chOp) return null;
                    return (
                      <div class="kai-diff-row">
                        <strong>{chOp.label}</strong>
                        <small>{chOp.rationale}</small>
                        {chOp.diffs.map((d, i) => (
                          <small key={i}><strong>{d.label}:</strong> {d.after}</small>
                        ))}
                        <small style="color:#6b4704;"><strong>Tugas survei:</strong> {chOp.surveyTasks.join(" · ")}</small>
                      </div>
                    );
                  })()}
                </section>
              )}

              {job && job.events.length > 0 && (
                <details class="kai-card" style="padding:0.7rem;" data-testid="kelana-job-event-log">
                  <summary style="font-weight:700; cursor:pointer; font-size:0.86rem;">
                    Log progres tugas nyata ({job.events.length} kejadian)
                  </summary>
                  <ul style="margin:0.5rem 0 0; padding-left:1.1rem; font-size:0.8rem; display:grid; gap:0.2rem; max-height:160px; overflow-y:auto;">
                    {job.events.map((ev) => (
                      <li key={ev.seq}><strong>[{ev.stage}]</strong> {ev.text}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>

            <div style="display:grid; gap:0.75rem; min-width:0;">
              <section class="kai-card">
                <div class="kai-brief-field-head">
                  <strong>Kandidat &amp; Seleksi ({candidates.length})</strong>
                  <small>{checkedOps.size}/{ops.length} dipilih</small>
                </div>

                <div class="kai-chip-row" aria-label="Filter kandidat">
                  {([
                    ["all", `Semua (${candidates.length})`],
                    ["curated", `Terkurasi (${candidates.filter((c) => c.status === "curated").length})`],
                    ["unresolved", `Belum terpetakan (${candidates.filter((c) => c.status === "unresolved").length})`],
                    ["outside_boundary", `Luar batas (${candidates.filter((c) => c.status === "outside_boundary").length})`],
                    ["duplicate", `Duplikat (${candidates.filter((c) => c.status === "duplicate").length})`],
                  ] as const).map(([key, label]) => (
                    <button key={key} type="button" class="studio-tool" aria-pressed={candFilter === key} onClick={() => setCandFilter(key)}>
                      {label}
                    </button>
                  ))}
                </div>

                <div class="kai-cand-list">
                  {filteredCandidates.map((cand) => {
                    const lmOp = cand.linkedOpId ? ops.find((o) => o.opId === cand.linkedOpId) : undefined;
                    const chOp = cand.challengeOpId ? ops.find((o) => o.opId === cand.challengeOpId) : undefined;
                    const lmChecked = lmOp ? checkedOps.has(lmOp.opId) : false;
                    const chChecked = chOp ? checkedOps.has(chOp.opId) : false;
                    return (
                      <div key={cand.id} class="kai-cand-card" data-selected={selectedCandId === cand.id ? "true" : "false"} data-cand-status={cand.status}>
                        <div class="kai-brief-field-head">
                          <button
                            type="button"
                            class="studio-tool"
                            style="text-align:left; font-weight:700; border:0; padding:0.2rem 0; min-height:44px;"
                            onClick={() => setSelectedCandId(cand.id)}
                          >
                            {cand.name}
                          </button>
                          <span class="kai-ev-pill" data-tone={cand.status === "curated" ? "ok" : "warn"}>
                            {cand.themeName || cand.status}
                          </span>
                        </div>
                        <small style="color:#4f6457;">{cand.reason}</small>
                        {lmOp && (
                          <label style="display:flex; gap:0.45rem; align-items:center; font-size:0.82rem; cursor:pointer;">
                            <input
                              type="checkbox"
                              data-job-op={lmOp.opId}
                              checked={lmChecked}
                              onChange={(e) => handleToggleOp(lmOp.opId, e.currentTarget.checked)}
                            />
                            <span>Sertakan {cand.kind === "station" ? "stasiun" : cand.kind === "poi" ? "POI" : "landmark"}</span>
                          </label>
                        )}
                        {chOp && (
                          <label style="display:flex; gap:0.45rem; align-items:center; font-size:0.82rem; padding-left:1rem; cursor:pointer;">
                            <input
                              type="checkbox"
                              data-job-op={chOp.opId}
                              checked={chChecked}
                              disabled={Boolean(lmOp && !lmChecked && chOp.dependsOnOpIds.includes(lmOp.opId))}
                              onChange={(e) => handleToggleOp(chOp.opId, e.currentTarget.checked)}
                            />
                            <span>{chOp.label}{lmOp && !lmChecked ? " (otomatis dikecualikan)" : ""}</span>
                          </label>
                        )}
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  class="kai-cta-lime"
                  data-testid="kelana-apply-job-btn"
                  disabled={busy || !job?.stagedChangeset || checkedOps.size === 0 || job.status === "running"}
                  onClick={() => void handleApplyJob()}
                >
                  {pendingAction?.kind === "apply-job" ? (
                    <><span class="kai-spinner" aria-hidden="true" />Menyimpan ke draf…</>
                  ) : (
                    `Terapkan ${checkedOps.size} Pilihan ke Draf Pribadi`
                  )}
                </button>
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
