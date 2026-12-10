import type {
  ClaimTeamCardType,
  ClaimTeamChallenge,
  ClaimTeamChallengeStep,
  ClaimTeamLandmarkDefinition,
  ClaimTeamRewardPolicy,
  GeoAttribution,
  GeoCoordinate,
  GeoPoi,
  GeoStation,
  KelanaEditAction,
  RulebookValidationIssue,
  StudioPoiCandidate,
  StudioPoiCurateRequest,
  StudioPoiCurateResponse,
  TransitMode,
} from "@kelana-ria/contracts";
import { effect } from "@preact/signals";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { cardNames, claimTeamCardFaces } from "./claim/TabletopCardFace";
import { fetchMapConfig } from "./map-config";
import {
  challengePrimitiveTileMeta,
  mapPinIconSvg,
  renderGameCardPreviewHtml,
  studioUiIconSvg,
  type CardPreviewVariant,
  type StudioUiIcon,
} from "./studio-assets";
import {
  BOUNDARY_NUDGE_STEP,
  MAX_BOUNDARY_VERTICES,
  midpointOf,
  roundCoord,
  validBoundaryCoord,
  validateBoundaryPolygon,
} from "./studio-boundary-editor";
import type { StudioMapEditorHandle, StudioMapUpdate, StudioTransitMode, StudioTransitPin } from "./studio-map-editor";
import { mountStudioPoiDrawer, studioPoiAlreadyAdded } from "./studio-poi-drawer";
import { collectStudioPointErrors, formatStudioValidationMessage, type StudioPointErrorBadge, type StudioPointErrorMap } from "./studio-point-errors";
import { showStudioRuleErrors } from "./studio-rule-errors";
import {
  approxMeters,
  createNewPoi,
  findCatalogStationMatchIndex,
  pointInBoundary,
  type JakartaTransitCatalog,
  type JakartaTransitStation,
} from "./studio-step2-view";
import type { StudioStep, StudioTeamDraftRecord } from "./studio-types";

export type ClaimTeamFocusTarget = {
  kind: "start" | "landmark" | "poi" | "boundary" | "session" | "deck";
  id?: string;
  step3Tab?: ClaimTeamStep3Tab;
  nonce: number;
};

export type ClaimTeamStep3Tab = "session" | "challenges" | "deck";

type TeamMapLayer = "primary" | "pois" | "start" | "boundary";
type TeamMapTarget = { kind: "start" | "landmark" | "poi"; id: string };
type TeamMapUndoEntry = {
  record: StudioTeamDraftRecord;
  selected: TeamMapTarget | null;
  subTab: TeamMapLayer;
  vertex: number | null;
  label: string;
};

type Props = {
  record: StudioTeamDraftRecord;
  editable: boolean;
  showAnswers: boolean;
  step: StudioStep;
  focusLandmark?: string;
  focusTarget?: ClaimTeamFocusTarget;
  aiOpen?: boolean;
  previewPins?: ReadonlyArray<{ osmId: string; latitude: number; longitude: number }>;
  hoveredPreviewId?: string | null;
  highlightIds?: ReadonlyArray<string>;
  validationErrors?: ReadonlyArray<RulebookValidationIssue>;
  assistantPinName?: string;
  onAssistantPinPlaced?: () => void;
  transitCatalog?: JakartaTransitCatalog | null;
  transitStatus?: "idle" | "loading" | "ready" | "error";
  onEnsureTransitCatalog?: () => void;
  onRetryTransitCatalog?: () => void;
  onCuratePois?: (request: StudioPoiCurateRequest) => Promise<StudioPoiCurateResponse & { error?: string }>;
  onSelectLandmark?: (id: string | null) => void;
  onOpenStep?: (nextStep: StudioStep, focus?: Omit<ClaimTeamFocusTarget, "nonce">) => void;
  onChange: (record: StudioTeamDraftRecord) => void;
  onOpenKelanaEdit?: (input: { scope: "object" | "batch"; targetIds: string[]; action?: KelanaEditAction; prompt?: string }) => void;
  statusMsg?: string;
  saving?: boolean;
};

const MAX_UNDO = 10;
const LIST_PAGE_SIZE = 8;

const TRANSIT_MODE_META: { mode: StudioTransitMode; label: string }[] = [
  { mode: "mrt", label: "MRT" },
  { mode: "lrt", label: "LRT" },
  { mode: "krl", label: "KRL" },
  { mode: "transjakarta", label: "TJ" },
];

const TEAM_STEP_PRIMITIVES: { id: ClaimTeamChallengeStep["primitive"]; label: string }[] = [
  { id: "observation_mcq", label: "Pilihan ganda" },
  { id: "observation_input", label: "Jawaban teks atau angka" },
  { id: "photo_proof", label: "Bukti foto" },
];

const TEAM_CARD_COPIES: ReadonlyArray<[ClaimTeamCardType, number]> = [
  ["fog", 3], ["detour", 2], ["empty-pocket", 3], ["silent-hand", 2],
  ["fragile-shield", 2], ["memory", 2], ["broken-signal", 2], ["open-hand", 2],
  ["shield", 6], ["counter", 5], ["safe-passage", 4],
  ["fortune", 3], ["trade-off", 3], ["extra-draw", 3], ["recycle", 2], ["second-chance", 3], ["sacrifice-master", 1],
  ["undercover", 3], ["decoy", 2], ["double-agent", 3], ["wiretap", 2], ["stakeout", 2],
];
const REDUCED_DECK_EXCLUDED = new Set<ClaimTeamCardType>(["fog", "fragile-shield", "shield"]);

type TeamCardCategory = "curse" | "defense" | "power" | "espionage";
const CARD_CATEGORY_META: Record<TeamCardCategory, { label: string; tag: string; variant: CardPreviewVariant; tone: "danger" | "ok" | "warn" | "neutral" }> = {
  curse: { label: "Kutukan", tag: "KUTUKAN", variant: "curse", tone: "danger" },
  defense: { label: "Pertahanan", tag: "PERTAHANAN", variant: "tactical", tone: "ok" },
  power: { label: "Power-up", tag: "POWERUP", variant: "powerup", tone: "warn" },
  espionage: { label: "Spionase", tag: "SPIONASE", variant: "time_bonus", tone: "neutral" },
};

function RawSvg({ html }: { html: string }) {
  return <span class="studio-svg-slot" aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />;
}

function ErrorBadge({ error, count: rawCount, summary }: { error?: StudioPointErrorBadge; count?: number; summary?: string }) {
  const count = error?.count ?? rawCount ?? 0;
  if (count <= 0) return null;
  const text = count > 1 ? `!${count}` : "!";
  const title = error?.summary ?? summary ?? `${count} masalah perlu diperbaiki`;
  return (
    <span class="studio-error-badge" title={title} aria-label={`${count} masalah: ${title}`}>
      {text}
    </span>
  );
}

function InspectorErrorBox({ messages }: { messages?: readonly string[] }) {
  if (!messages || messages.length === 0) return null;
  return (
    <div class="studio-inspector-errors" role="alert" data-testid="studio-inspector-errors">
      <strong>Perlu diperbaiki ({messages.length})</strong>
      <ul>
        {messages.map((msg, idx) => <li key={idx}>{msg}</li>)}
      </ul>
    </div>
  );
}

function TextField({ label, value, onValue, multiline = false, id, placeholder }: {
  label: string; value: string; onValue: (value: string) => void; multiline?: boolean; id?: string; placeholder?: string;
}) {
  return <label class="rb-field"><span>{label}</span>{multiline
    ? <textarea id={id} rows={2} value={value} placeholder={placeholder} onInput={event => onValue(event.currentTarget.value)} />
    : <input id={id} value={value} placeholder={placeholder} onInput={event => onValue(event.currentTarget.value)} />}</label>;
}

function NumberField({ label, value, onValue, step = "1", min, max, hint, id, rulePath }: {
  label: string; value: number; onValue: (value: number) => void; step?: string; min?: number; max?: number; hint?: string; id?: string;
  rulePath?: string;
}) {
  return <label class="rb-field"><span>{label}</span><input id={id} data-rule-path={rulePath} type="number" value={value} step={step} min={min} max={max} onChange={event => {
    const field = event.currentTarget;
    if (field.validity.valid && Number.isFinite(field.valueAsNumber)) onValue(field.valueAsNumber);
    else field.value = String(value);
  }} />{hint && <small>{hint}</small>}</label>;
}

function OptionalNumberField({ label, value, onValue, min, max, placeholder, hint }: {
  label: string; value: number | undefined; onValue: (value: number | undefined) => void; min?: number; max?: number; placeholder?: string; hint?: string;
}) {
  return <label class="rb-field"><span>{label}</span><input type="number" value={value ?? ""} min={min} max={max} placeholder={placeholder} onChange={event => {
    const raw = event.currentTarget.value.trim();
    if (raw === "") {
      onValue(undefined);
      return;
    }
    const parsed = event.currentTarget.valueAsNumber;
    if (event.currentTarget.validity.valid && Number.isFinite(parsed)) onValue(parsed);
    else event.currentTarget.value = value === undefined ? "" : String(value);
  }} />{hint && <small>{hint}</small>}</label>;
}

function CoordinateAccordion({ id, value, onValue, disabled }: {
  id: string; value: GeoCoordinate; onValue: (value: GeoCoordinate) => void; disabled?: boolean;
}) {
  return (
    <details class="rb-accordion studio-coord-accordion" data-studio-accordion="coord-inspector" data-testid="coord-advanced">
      <summary>Koordinat &amp; ID (Lanjutan)</summary>
      <div class="studio-coord-body">
        <small>ID: <code>{id || "start"}</code></small>
        <div class="rb-grid-2">
          <label class="rb-field"><span>Lintang</span>
            <input type="number" value={value.latitude} step="0.00001" min={-90} max={90} disabled={disabled}
              onChange={event => {
                const f = event.currentTarget;
                if (f.validity.valid && Number.isFinite(f.valueAsNumber)) onValue({ latitude: f.valueAsNumber, longitude: value.longitude });
                else f.value = String(value.latitude);
              }} />
          </label>
          <label class="rb-field"><span>Bujur</span>
            <input type="number" value={value.longitude} step="0.00001" min={-180} max={180} disabled={disabled}
              onChange={event => {
                const f = event.currentTarget;
                if (f.validity.valid && Number.isFinite(f.valueAsNumber)) onValue({ latitude: value.latitude, longitude: f.valueAsNumber });
                else f.value = String(value.longitude);
              }} />
          </label>
        </div>
      </div>
    </details>
  );
}

function StageActions({ previous, next, editable, saving }: { previous: 1 | 2; next: 3 | 4; editable: boolean; saving?: boolean }) {
  return <div class="studio-stage-actions">
    <button type="button" class="studio-tool" data-step={previous}>{previous === 1 ? "← Draf & Info" : "← Peta & Lokasi"}</button>
    {editable && <button type="button" class="secondary" data-action="save-claim-editor" disabled={saving}>Simpan draf</button>}
    <button type="button" class="primary" data-step={next}>{next === 3 ? "Aturan & Kartu →" : "Validasi & Ajukan →"}</button>
  </div>;
}

function updateRecord(props: Props, update: (record: StudioTeamDraftRecord) => void) {
  if (!props.editable) return;
  const draft = structuredClone(props.record);
  update(draft);
  props.onChange(draft);
}

function describeRewardTier(effortMinutes: number, policy?: ClaimTeamRewardPolicy): string {
  const max = policy === "extended-effort" ? 30 : 10;
  if (!Number.isInteger(effortMinutes) || effortMinutes < 3 || effortMinutes > max) {
    return `Gunakan bilangan bulat 3–${max} menit.`;
  }
  if (effortMinutes <= 4) return "Hadiah: buka 1 kartu, simpan 1.";
  if (effortMinutes <= 6) return "Hadiah: buka 2 kartu, simpan 1.";
  if (effortMinutes <= 8) return "Hadiah: buka 3 kartu, simpan 2.";
  return "Hadiah: buka 4 kartu, simpan 2.";
}

function listPage(requested: number, count: number) {
  return Math.min(Math.max(0, requested), Math.max(0, Math.ceil(count / LIST_PAGE_SIZE) - 1));
}

function createTeamCatalogStation(item: JakartaTransitStation, startPoint: GeoCoordinate): GeoStation {
  const coord = { latitude: item.lat, longitude: item.lng };
  const travelMs = Math.round((approxMeters(startPoint, coord) / 5) * 1000 + 300_000);
  return {
    id: item.id,
    name: item.name,
    latitude: item.lat,
    longitude: item.lng,
    transitLines: [item.corridor],
    attributes: { mode: item.mode, corridor: item.corridor, source: "built-in-jakarta" },
    eligibleHidingAnchor: false,
    accessNotes: `Titik transit bawaan Jakarta (${item.mode.toUpperCase()}).`,
    publicHours: "05:00-24:00",
    estimatedTravelFromStartMs: Math.min(Math.max(travelMs, 180_000), 3_600_000),
  };
}

function addTransitMode(modes: TransitMode[], mode: TransitMode) {
  if (!modes.includes(mode)) modes.push(mode);
}

function ClaimTeamMap(props: Props) {
  const { record, editable, step, focusLandmark, focusTarget, validationErrors = [] } = props;
  const { snapshot, pack } = record;
  const initialHasLandmarks = pack.geography.landmarks.length > 0;
  const [subTab, setSubTab] = useState<TeamMapLayer>(initialHasLandmarks ? "primary" : "start");
  const [selected, setSelected] = useState<TeamMapTarget | null>(
    initialHasLandmarks
      ? { kind: "landmark", id: pack.geography.landmarks[0].id }
      : { kind: "start", id: snapshot.startPoint.id },
  );
  const [mode, setMode] = useState<"select" | "add" | "move" | "boundary">("select");
  const [drawer, setDrawer] = useState<"points" | "transit" | "osm-pois" | null>(null);
  const [leftRailCollapsed, setLeftRailCollapsed] = useState(false);
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const [pointQuery, setPointQuery] = useState("");
  const [pointPage, setPointPage] = useState(0);
  const [vertex, setVertex] = useState<number | null>(snapshot.boundaryPolygon.length > 0 ? 0 : null);
  const [boundaryInitial, setBoundaryInitial] = useState<GeoCoordinate[] | null>(null);
  const [boundaryUndo, setBoundaryUndo] = useState<{ points: GeoCoordinate[]; vertex: number | null }[]>([]);
  const [boundaryRedo, setBoundaryRedo] = useState<{ points: GeoCoordinate[]; vertex: number | null }[]>([]);
  const [undoStack, setUndoStack] = useState<TeamMapUndoEntry[]>([]);
  const [enabledTransitModes, setEnabledTransitModes] = useState<Record<StudioTransitMode, boolean>>({
    mrt: true,
    lrt: true,
    krl: true,
    transjakarta: false,
  });
  const [excludedTransitIds, setExcludedTransitIds] = useState<Set<string>>(() => new Set());
  const [transitFilter, setTransitFilter] = useState<StudioTransitMode | "all">("all");
  const [transitQuery, setTransitQuery] = useState("");
  const [transitPage, setTransitPage] = useState(0);
  const [visited, setVisited] = useState(step === 2);
  const [failed, setFailed] = useState(false);
  const [mapRetryKey, setMapRetryKey] = useState(0);
  const [lastPlacedMsg, setLastPlacedMsg] = useState("");

  const box = useRef<HTMLDivElement>(null);
  const poiHostRef = useRef<HTMLDivElement>(null);
  const poiDrawerRef = useRef<ReturnType<typeof mountStudioPoiDrawer> | undefined>(undefined);
  const stopPoiEffectRef = useRef<(() => void) | undefined>(undefined);
  const editor = useRef<StudioMapEditorHandle | undefined>(undefined);
  const latestPropsRef = useRef(props);
  latestPropsRef.current = props;

  const boundary = snapshot.boundaryPolygon;
  const boundaryIssues = useMemo(() => validateBoundaryPolygon(boundary, record), [boundary, record]);
  const boundaryIssue = boundaryIssues[0];
  const pointErrors: StudioPointErrorMap = useMemo(
    () => collectStudioPointErrors(record, validationErrors, mode === "boundary" ? boundary : undefined),
    [record, validationErrors, mode, boundary],
  );

  // Resolve valid active target
  const resolvedSelected: TeamMapTarget | null = useMemo(() => {
    if (selected) {
      if (selected.kind === "start") return { kind: "start", id: snapshot.startPoint.id };
      if (selected.kind === "landmark" && pack.geography.landmarks.some((l) => l.id === selected.id)) return selected;
      if (selected.kind === "poi" && snapshot.pois.some((p) => p.id === selected.id)) return selected;
    }
    if (subTab === "pois") {
      return snapshot.pois[0] ? { kind: "poi", id: snapshot.pois[0].id } : null;
    }
    if (subTab === "start") {
      return { kind: "start", id: snapshot.startPoint.id };
    }
    if (pack.geography.landmarks[0]) {
      return { kind: "landmark", id: pack.geography.landmarks[0].id };
    }
    return { kind: "start", id: snapshot.startPoint.id };
  }, [selected, subTab, pack.geography.landmarks, snapshot.pois, snapshot.startPoint.id]);

  const currentPoint = subTab === "pois" && resolvedSelected?.kind !== "poi"
    ? null
    : subTab === "start"
      ? { kind: "start" as const, id: snapshot.startPoint.id }
      : resolvedSelected;

  const selectedLandmark = currentPoint?.kind === "landmark"
    ? pack.geography.landmarks.find((item) => item.id === currentPoint.id)
    : undefined;
  const selectedPoi = currentPoint?.kind === "poi"
    ? snapshot.pois.find((item) => item.id === currentPoint.id)
    : undefined;

  useEffect(() => {
    if (step === 2) {
      setVisited(true);
      props.onEnsureTransitCatalog?.();
    }
  }, [step]);

  useEffect(() => {
    if (step === 2 && props.assistantPinName) {
      setSubTab("primary");
      setMode("add");
      setDrawer(null);
    }
  }, [step, props.assistantPinName]);

  useLayoutEffect(() => {
    if (step !== 2) return;
    if (focusTarget) {
      setDrawer(null);
      setInspectorCollapsed(false);
      if (focusTarget.kind === "boundary") {
        setSubTab("boundary");
        setMode("select");
      } else if (focusTarget.kind === "start") {
        setSubTab("start");
        setSelected({ kind: "start", id: snapshot.startPoint.id });
        setMode("select");
        editor.current?.panTo(snapshot.startPoint);
      } else if (focusTarget.kind === "poi" && focusTarget.id && snapshot.pois.some((p) => p.id === focusTarget.id)) {
        setSubTab("pois");
        setSelected({ kind: "poi", id: focusTarget.id });
        setMode("select");
        const poi = snapshot.pois.find((p) => p.id === focusTarget.id);
        if (poi) editor.current?.panTo(poi);
      } else if (focusTarget.kind === "landmark" && focusTarget.id && pack.geography.landmarks.some((l) => l.id === focusTarget.id)) {
        setSubTab("primary");
        setSelected({ kind: "landmark", id: focusTarget.id });
        setMode("select");
        const lm = pack.geography.landmarks.find((l) => l.id === focusTarget.id);
        if (lm) editor.current?.panTo(lm);
      }
      return;
    }
    if (focusLandmark && pack.geography.landmarks.some((item) => item.id === focusLandmark)) {
      setSubTab("primary");
      setSelected({ kind: "landmark", id: focusLandmark });
      setMode("select");
    }
  }, [step, focusLandmark, focusTarget?.nonce]);

  useEffect(() => {
    if (step === 2) props.onSelectLandmark?.(selectedLandmark?.id ?? null);
  }, [step, selectedLandmark?.id]);

  useEffect(() => {
    const aiHasPins = Boolean(props.previewPins && props.previewPins.length > 0);
    if (aiHasPins) {
      editor.current?.setPoiCandidates([...(props.previewPins ?? [])], props.hoveredPreviewId ?? null);
    } else if (drawer === "osm-pois" && poiDrawerRef.current) {
      editor.current?.setPoiCandidates(poiDrawerRef.current.candidates.peek(), poiDrawerRef.current.selected.peek());
    } else {
      editor.current?.setPoiCandidates([], null);
    }
  }, [props.previewPins, props.hoveredPreviewId, visited, drawer]);

  useEffect(() => {
    if (step !== 2 || !editor.current) return;
    const raf = requestAnimationFrame(() => editor.current?.resize());
    return () => cancelAnimationFrame(raf);
  }, [props.aiOpen, step, leftRailCollapsed, inspectorCollapsed]);

  // Mount/sync shared OSM POI curation drawer
  useEffect(() => {
    const host = poiHostRef.current;
    const visible = step === 2 && drawer === "osm-pois" && editable && Boolean(props.onCuratePois);
    if (!host || !visible) {
      stopPoiEffectRef.current?.();
      stopPoiEffectRef.current = undefined;
      poiDrawerRef.current?.destroy();
      poiDrawerRef.current = undefined;
      if (host) host.replaceChildren();
      if (!(latestPropsRef.current.previewPins?.length)) {
        editor.current?.setPoiCandidates([], null);
      }
      return;
    }
    if (!poiDrawerRef.current) {
      const mounted = mountStudioPoiDrawer(host, latestPropsRef.current.record, {
        search: (request) => latestPropsRef.current.onCuratePois!(request),
        add: async (candidate: StudioPoiCandidate, attribution: GeoAttribution, zoneToken?: string) => {
          const p = latestPropsRef.current;
          if (!p.editable || !pointInBoundary(candidate, p.record.snapshot.boundaryPolygon) || studioPoiAlreadyAdded(p.record, candidate)) {
            return false;
          }
          pushUndoSnapshot(p.record, "Impor POI");
          const asLandmark = zoneToken === "__team_landmark__";
          let nextTarget: TeamMapTarget;
          updateRecord(p, (draft) => {
            if (asLandmark) {
              const id = `lm-osm-${Date.now().toString(36)}-${draft.pack.geography.landmarks.length}`;
              draft.pack.geography.landmarks.push({
                id,
                name: candidate.name,
                latitude: candidate.latitude,
                longitude: candidate.longitude,
                transitSummary: "",
                accessNotes: candidate.publicAccessHint === "permissive"
                  ? "Akses publik dengan izin pengelola lokasi."
                  : "Area pejalan kaki publik bebas tiket masuk.",
                publicHours: candidate.openingHours ?? "06:00-22:00",
                source: candidate.source,
                osmId: candidate.osmId,
                osmCategory: candidate.category,
                osmTags: candidate.tags,
              });
              nextTarget = { kind: "landmark", id };
            } else {
              const created: GeoPoi = {
                ...createNewPoi(candidate, draft.snapshot.pois.length),
                name: candidate.name,
                category: candidate.category,
                source: candidate.source,
                osmId: candidate.osmId,
                attributes: candidate.tags,
              };
              draft.snapshot.pois.push(created);
              nextTarget = { kind: "poi", id: created.id };
            }
            if (!draft.snapshot.attributions.some((entry) => entry.source === attribution.source)) {
              draft.snapshot.attributions.push(attribution);
            }
          });
          setSelected(nextTarget!);
          setSubTab(asLandmark ? "primary" : "pois");
          setInspectorCollapsed(false);
          setLastPlacedMsg(`${candidate.name} ditambahkan ke draf.`);
          return true;
        },
        close: () => setDrawer(null),
      });
      poiDrawerRef.current = mounted;
      stopPoiEffectRef.current = effect(() => {
        const candidates = mounted.candidates.value;
        const sel = mounted.selected.value;
        if (!(latestPropsRef.current.previewPins?.length)) {
          editor.current?.setPoiCandidates(candidates, sel);
        }
      });
    }
    poiDrawerRef.current.update(record, Boolean(props.saving));
  }, [step, drawer, editable, record, props.saving]);

  useEffect(() => () => {
    stopPoiEffectRef.current?.();
    poiDrawerRef.current?.destroy();
  }, []);

  function pushUndoSnapshot(sourceRecord: StudioTeamDraftRecord, label: string) {
    setUndoStack((prev) => {
      const next = [...prev, { record: structuredClone(sourceRecord), selected: resolvedSelected, subTab, vertex, label }];
      return next.length > MAX_UNDO ? next.slice(next.length - MAX_UNDO) : next;
    });
  }

  function handleUndoMap() {
    if (!editable || undoStack.length === 0) return;
    const entry = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setSelected(entry.selected);
    setSubTab(entry.subTab);
    setVertex(entry.vertex);
    setMode("select");
    setBoundaryInitial(null);
    setBoundaryUndo([]);
    setBoundaryRedo([]);
    setLastPlacedMsg(`Dibatalkan: ${entry.label}.`);
    props.onChange(structuredClone(entry.record));
  }

  function setCoordinate(target: TeamMapTarget, coordinate: GeoCoordinate, recordUndoLabel?: string) {
    if (!validBoundaryCoord(coordinate) || !editable) return;
    if (recordUndoLabel) pushUndoSnapshot(record, recordUndoLabel);
    const rounded = roundCoord(coordinate);
    updateRecord(props, (draft) => {
      if (target.kind === "start") {
        const start = draft.snapshot.startPoint;
        draft.snapshot.startPoint = { ...start, ...rounded, id: start.id || "start" };
        return;
      }
      if (target.kind === "poi") {
        const poi = draft.snapshot.pois.find((item) => item.id === target.id);
        if (poi) Object.assign(poi, rounded);
        return;
      }
      const landmark = draft.pack.geography.landmarks.find((item) => item.id === target.id);
      if (landmark) Object.assign(landmark, rounded);
    });
  }

  function addLandmarkAt(coord?: GeoCoordinate, customName?: string) {
    if (!editable) return;
    pushUndoSnapshot(record, "Tambah landmark");
    const id = `landmark-${crypto.randomUUID()}`;
    const origin = coord ?? (snapshot.startPoint.id ? snapshot.startPoint : snapshot.boundaryPolygon[0]) ?? { latitude: -6.175, longitude: 106.827 };
    const rounded = roundCoord(origin);
    const nextName = customName?.trim() || `Landmark ${pack.geography.landmarks.length + 1}`;
    updateRecord(props, (draft) => {
      draft.pack.geography.landmarks.push({
        id,
        name: nextName,
        accessNotes: "",
        publicHours: "06:00-22:00",
        latitude: rounded.latitude,
        longitude: rounded.longitude,
        transitSummary: "",
        source: "manual",
      });
    });
    setSubTab("primary");
    setSelected({ kind: "landmark", id });
    setInspectorCollapsed(false);
    setMode("select");
    setLastPlacedMsg(`${nextName} ditambahkan.`);
    if (customName) props.onAssistantPinPlaced?.();
  }

  function addPoiAt(coord?: GeoCoordinate) {
    if (!editable) return;
    pushUndoSnapshot(record, "Tambah POI");
    const origin = coord ?? (snapshot.startPoint.id ? snapshot.startPoint : snapshot.boundaryPolygon[0]) ?? { latitude: -6.175, longitude: 106.827 };
    const created = createNewPoi(roundCoord(origin), snapshot.pois.length);
    updateRecord(props, (draft) => {
      draft.snapshot.pois.push(created);
    });
    setSubTab("pois");
    setSelected({ kind: "poi", id: created.id });
    setInspectorCollapsed(false);
    setMode("select");
    setLastPlacedMsg(`${created.name} ditambahkan.`);
  }

  function editLandmark(update: Partial<ClaimTeamLandmarkDefinition>) {
    if (!selectedLandmark) return;
    updateRecord(props, (draft) => {
      const landmark = draft.pack.geography.landmarks.find((item) => item.id === selectedLandmark.id);
      if (landmark) Object.assign(landmark, update);
    });
  }

  function editPoi(update: Partial<GeoPoi>) {
    if (!selectedPoi) return;
    updateRecord(props, (draft) => {
      const poi = draft.snapshot.pois.find((item) => item.id === selectedPoi.id);
      if (poi) Object.assign(poi, update);
    });
  }

  function beginBoundaryEdit(initialVertex?: number | null) {
    if (!editable) return;
    setBoundaryInitial(boundary.map((p) => ({ latitude: p.latitude, longitude: p.longitude })));
    setBoundaryUndo([]);
    setBoundaryRedo([]);
    setVertex(
      initialVertex !== undefined && initialVertex !== null && initialVertex < boundary.length
        ? initialVertex
        : boundary.length > 0 ? 0 : null,
    );
    setSubTab("boundary");
    setMode("boundary");
    setInspectorCollapsed(false);
  }

  function writeBoundary(next: GeoCoordinate[], selectedVertex: number | null, pushLocalUndo = true) {
    if (!editable || next.length > MAX_BOUNDARY_VERTICES || !next.every(validBoundaryCoord)) return;
    if (pushLocalUndo && mode === "boundary") {
      setBoundaryUndo((prev) => [...prev.slice(-29), { points: boundary.map((p) => ({ ...p })), vertex }]);
      setBoundaryRedo([]);
    } else if (!pushLocalUndo) {
      pushUndoSnapshot(record, "Ubah batas area");
    }
    const clampedVertex = selectedVertex !== null && selectedVertex >= 0 && selectedVertex < next.length
      ? selectedVertex
      : next.length > 0 ? Math.min(next.length - 1, Math.max(0, vertex ?? 0)) : null;
    setVertex(clampedVertex);
    updateRecord(props, (draft) => {
      draft.snapshot.boundaryPolygon = next.map(roundCoord);
    });
  }

  function handleBoundaryUndo() {
    if (!editable || boundaryUndo.length === 0) return;
    const prev = boundaryUndo[boundaryUndo.length - 1];
    setBoundaryUndo((list) => list.slice(0, -1));
    setBoundaryRedo((list) => [...list, { points: boundary.map((p) => ({ ...p })), vertex }]);
    setVertex(prev.vertex);
    updateRecord(props, (draft) => {
      draft.snapshot.boundaryPolygon = prev.points.map(roundCoord);
    });
  }

  function handleBoundaryRedo() {
    if (!editable || boundaryRedo.length === 0) return;
    const next = boundaryRedo[boundaryRedo.length - 1];
    setBoundaryRedo((list) => list.slice(0, -1));
    setBoundaryUndo((list) => [...list, { points: boundary.map((p) => ({ ...p })), vertex }]);
    setVertex(next.vertex);
    updateRecord(props, (draft) => {
      draft.snapshot.boundaryPolygon = next.points.map(roundCoord);
    });
  }

  function finishBoundaryEdit() {
    if (boundaryInitial) {
      const changed = boundaryInitial.length !== boundary.length ||
        boundaryInitial.some((p, i) => p.latitude !== boundary[i]?.latitude || p.longitude !== boundary[i]?.longitude);
      if (changed) {
        const snapshotBefore = structuredClone(record);
        snapshotBefore.snapshot.boundaryPolygon = boundaryInitial.map((p) => ({ ...p }));
        pushUndoSnapshot(snapshotBefore, "Sunting batas area");
      }
    }
    setBoundaryInitial(null);
    setBoundaryUndo([]);
    setBoundaryRedo([]);
    setMode("select");
  }

  function cancelBoundaryEdit() {
    if (boundaryInitial && editable) {
      updateRecord(props, (draft) => {
        draft.snapshot.boundaryPolygon = boundaryInitial.map((p) => ({ ...p }));
      });
    }
    setBoundaryInitial(null);
    setBoundaryUndo([]);
    setBoundaryRedo([]);
    setMode("select");
  }

  function nudgeVertex(dLat: number, dLng: number) {
    if (!editable || vertex === null || !boundary[vertex]) return;
    const curr = boundary[vertex];
    const next = roundCoord({ latitude: curr.latitude + dLat, longitude: curr.longitude + dLng });
    if (!validBoundaryCoord(next)) return;
    writeBoundary(boundary.map((pt, i) => (i === vertex ? next : pt)), vertex);
  }

  // Built-in Jakarta transit overlay pins
  const transitPins: StudioTransitPin[] = useMemo(() => {
    if (drawer !== "transit" && snapshot.stations.length === 0) return [];
    const stations = props.transitCatalog?.stations ?? [];
    return stations
      .filter((st) => enabledTransitModes[st.mode] && (transitFilter === "all" || st.mode === transitFilter))
      .map((st) => ({
        ...st,
        inBoundary: pointInBoundary({ latitude: st.lat, longitude: st.lng }, boundary),
        included: findCatalogStationMatchIndex(snapshot.stations, st) >= 0,
      }));
  }, [drawer, props.transitCatalog, enabledTransitModes, transitFilter, boundary, snapshot.stations]);

  function toggleTransitMode(tMode: StudioTransitMode) {
    const nextEnabled = !enabledTransitModes[tMode];
    setEnabledTransitModes((prev) => ({ ...prev, [tMode]: nextEnabled }));
    if (!editable || !props.transitCatalog) return;
    pushUndoSnapshot(record, `${nextEnabled ? "Aktifkan" : "Nonaktifkan"} transit ${tMode.toUpperCase()}`);
    const ofMode = props.transitCatalog.stations.filter((st) => st.mode === tMode);
    updateRecord(props, (draft) => {
      if (nextEnabled) {
        addTransitMode(draft.pack.geography.allowedTransitModes, tMode);
        for (const item of ofMode) {
          if (excludedTransitIds.has(item.id)) continue;
          if (!pointInBoundary({ latitude: item.lat, longitude: item.lng }, draft.snapshot.boundaryPolygon)) continue;
          if (findCatalogStationMatchIndex(draft.snapshot.stations, item) === -1) {
            draft.snapshot.stations.push(createTeamCatalogStation(item, draft.snapshot.startPoint));
          }
        }
      } else {
        draft.snapshot.stations = draft.snapshot.stations.filter((s) => {
          if (s.attributes?.source === "built-in-jakarta" && s.attributes?.mode === tMode) return false;
          return !ofMode.some((item) => item.id === s.id);
        });
      }
    });
  }

  function toggleTransitStation(stationId: string) {
    if (!editable || !props.transitCatalog) return;
    const item = props.transitCatalog.stations.find((s) => s.id === stationId);
    if (!item) return;
    const existingIdx = findCatalogStationMatchIndex(snapshot.stations, item);
    pushUndoSnapshot(record, `${existingIdx >= 0 ? "Matikan" : "Aktifkan"} ${item.name}`);
    if (existingIdx >= 0) {
      setExcludedTransitIds((prev) => new Set(prev).add(item.id));
      updateRecord(props, (draft) => {
        const idx = findCatalogStationMatchIndex(draft.snapshot.stations, item);
        if (idx >= 0) draft.snapshot.stations.splice(idx, 1);
      });
    } else {
      setExcludedTransitIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
      setEnabledTransitModes((prev) => ({ ...prev, [item.mode]: true }));
      updateRecord(props, (draft) => {
        addTransitMode(draft.pack.geography.allowedTransitModes, item.mode);
        if (findCatalogStationMatchIndex(draft.snapshot.stations, item) === -1) {
          draft.snapshot.stations.push(createTeamCatalogStation(item, draft.snapshot.startPoint));
        }
      });
    }
  }

  const settings: StudioMapUpdate = {
    record,
    editable,
    mode,
    selectedTarget: currentPoint ? { id: currentPoint.id, kind: currentPoint.kind } : null,
    transitStations: transitPins,
    errorBadges: pointErrors.byKey,
    boundaryPreview: mode === "boundary" ? { points: boundary, vertex, invalid: Boolean(boundaryIssue) } : undefined,
    onToggleTransitStation: (stationId) => toggleTransitStation(stationId),
    onSelectTarget: (item) => {
      if (item.kind === "start") {
        setSubTab("start");
        setSelected({ kind: "start", id: snapshot.startPoint.id });
        setInspectorCollapsed(false);
      } else if (item.kind === "landmark") {
        setSubTab("primary");
        setSelected({ kind: "landmark", id: item.id });
        setInspectorCollapsed(false);
      } else if (item.kind === "poi") {
        setSubTab("pois");
        setSelected({ kind: "poi", id: item.id });
        setInspectorCollapsed(false);
      }
      if (mode === "move") setMode("select");
    },
    onMoveTarget: (item, coordinate) => {
      if (item.kind === "start" || item.kind === "landmark" || item.kind === "poi") {
        setCoordinate({ kind: item.kind, id: item.id }, coordinate, "Geser titik");
      }
    },
    onMapClick: (coordinate) => {
      if (!editable) return;
      if (mode === "boundary") {
        writeBoundary([...boundary, coordinate], boundary.length);
        return;
      }
      if (mode === "add") {
        if (subTab === "pois" && !props.assistantPinName) addPoiAt(coordinate);
        else addLandmarkAt(coordinate, props.assistantPinName);
        return;
      }
      if (mode === "move" && currentPoint) {
        setCoordinate(currentPoint, coordinate, "Pindahkan titik");
        setMode("select");
      }
    },
    onSelectBoundaryVertex: setVertex,
    onMoveBoundaryVertex: (index, coordinate) =>
      writeBoundary(boundary.map((curr, i) => (i === index ? coordinate : curr)), index),
    onInsertBoundaryVertex: (index, coordinate) =>
      writeBoundary([...boundary.slice(0, index + 1), coordinate, ...boundary.slice(index + 1)], index + 1),
    onRemoveBoundaryVertex: (index) => {
      if (boundary.length <= 3) return;
      writeBoundary(boundary.filter((_, i) => i !== index), Math.min(index, boundary.length - 2));
    },
  };

  const currentSettings = useRef(settings);
  useLayoutEffect(() => {
    currentSettings.current = settings;
    editor.current?.update(settings);
  });

  useEffect(() => {
    if (!visited || !box.current) return;
    const controller = new AbortController();
    const container = box.current;
    setFailed(false);
    void Promise.all([fetchMapConfig(controller.signal), import("./studio-map-editor")])
      .then(([config, { mountStudioMapEditor }]) => {
        if (controller.signal.aborted) return;
        const handle = mountStudioMapEditor({
          ...currentSettings.current,
          config,
          container,
          onSelectPoiCandidate: (id) => poiDrawerRef.current?.focusCandidate(id),
          onError: () => setFailed(true),
        });
        editor.current = handle;
        if (latestPropsRef.current.previewPins?.length) {
          handle.setPoiCandidates([...latestPropsRef.current.previewPins], latestPropsRef.current.hoveredPreviewId ?? null);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      editor.current?.destroy();
      editor.current = undefined;
    };
  }, [visited, mapRetryKey]);

  const layers: { tab: TeamMapLayer; label: string; count: number; errCount: number; icon: StudioUiIcon }[] = [
    { tab: "primary", label: "Landmark", count: pack.geography.landmarks.length, errCount: pointErrors.layerCounts.primary, icon: "landmark" },
    { tab: "pois", label: "POI", count: snapshot.pois.length, errCount: pointErrors.layerCounts.pois, icon: "poi" },
    { tab: "start", label: "Titik mulai", count: 1, errCount: pointErrors.layerCounts.start, icon: "start" },
    { tab: "boundary", label: "Batas", count: boundary.length, errCount: pointErrors.layerCounts.boundary, icon: "boundary" },
  ];

  // Build rail rows for active layer
  type RailRow = { kind: "landmark" | "poi" | "start" | "vertex"; id: string; name: string; meta: string; active: boolean; error?: StudioPointErrorBadge };
  let railLabel = "Landmark";
  let railRows: RailRow[] = [];
  if (subTab === "boundary") {
    railLabel = "Sudut batas";
    railRows = boundary.map((p, idx) => ({
      kind: "vertex",
      id: String(idx),
      name: `Sudut ${idx + 1}`,
      meta: `${p.latitude.toFixed(4)}, ${p.longitude.toFixed(4)}`,
      active: vertex === idx,
    }));
  } else if (subTab === "start") {
    railLabel = "Titik mulai";
    railRows = [{
      kind: "start",
      id: snapshot.startPoint.id,
      name: snapshot.startPoint.name || "Titik mulai",
      meta: "Awal permainan",
      active: currentPoint?.kind === "start",
      error: pointErrors.byKey.get(`start:${snapshot.startPoint.id}`),
    }];
  } else if (subTab === "pois") {
    railLabel = "POI dalam draf";
    railRows = snapshot.pois.map((poi) => ({
      kind: "poi",
      id: poi.id,
      name: poi.name,
      meta: poi.category,
      active: currentPoint?.kind === "poi" && currentPoint.id === poi.id,
      error: pointErrors.byKey.get(`poi:${poi.id}`),
    }));
  } else {
    railLabel = "Landmark";
    railRows = pack.geography.landmarks.map((lm, idx) => ({
      kind: "landmark",
      id: lm.id,
      name: lm.name || `Landmark ${idx + 1}`,
      meta: lm.challenge ? `${lm.challenge.steps.length} langkah` : "Tanpa soal",
      active: currentPoint?.kind === "landmark" && currentPoint.id === lm.id,
      error: pointErrors.byKey.get(`landmark:${lm.id}`),
    }));
  }

  function handleSelectRow(row: RailRow) {
    setInspectorCollapsed(false);
    if (row.kind === "vertex") {
      const idx = Number(row.id);
      setVertex(idx);
      const pt = boundary[idx];
      if (pt) editor.current?.panTo(pt);
      return;
    }
    setSelected({ kind: row.kind, id: row.id });
    if (row.kind === "start") {
      setSubTab("start");
      editor.current?.panTo(snapshot.startPoint);
    } else if (row.kind === "landmark") {
      setSubTab("primary");
      const lm = pack.geography.landmarks.find((l) => l.id === row.id);
      if (lm) editor.current?.panTo(lm);
    } else if (row.kind === "poi") {
      setSubTab("pois");
      const poi = snapshot.pois.find((p) => p.id === row.id);
      if (poi) editor.current?.panTo(poi);
    }
    if (mode === "move") setMode("select");
  }

  // Search drawer matches (searches active layer)
  const q = pointQuery.trim().toLocaleLowerCase("id-ID");
  const filteredPoints = railRows.filter((row) => `${row.name} ${row.meta} ${row.id}`.toLocaleLowerCase("id-ID").includes(q));
  const clampedPointPage = listPage(pointPage, filteredPoints.length);

  // Transit drawer data
  const catalogStations = props.transitCatalog?.stations ?? [];
  const inAreaAllModes = catalogStations.filter((st) => pointInBoundary({ latitude: st.lat, longitude: st.lng }, boundary));
  const inAreaEnabled = inAreaAllModes.filter(
    (st) => enabledTransitModes[st.mode] && (transitFilter === "all" || st.mode === transitFilter),
  );
  const tq = transitQuery.trim().toLowerCase();
  const matchingTransit = tq
    ? inAreaEnabled.filter(
        (st) =>
          st.name.toLowerCase().includes(tq) ||
          st.corridor.toLowerCase().includes(tq) ||
          st.mode.toLowerCase().includes(tq),
      )
    : inAreaEnabled;
  const activeTransitCount = inAreaEnabled.filter((st) => findCatalogStationMatchIndex(snapshot.stations, st) >= 0).length;
  const clampedTransitPage = listPage(transitPage, matchingTransit.length);

  const mapActionHint = mode === "add"
    ? props.assistantPinName
      ? `Ketuk posisi ${props.assistantPinName} di peta.`
      : subTab === "pois"
        ? "Ketuk peta untuk menambah POI."
        : "Ketuk peta untuk menambah landmark."
    : mode === "move"
      ? "Ketuk lokasi baru untuk titik terpilih."
      : mode === "boundary"
        ? "Seret sudut batas di peta, klik + untuk menyisipkan sudut, atau klik peta untuk menambah sudut."
        : editable
          ? "Ketuk pin untuk menyunting, atau seret pin terpilih."
          : "Ketuk pin untuk melihat rincian titik.";
  const activeHintMode = mode !== "select" || Boolean(props.assistantPinName);
  const lastUndo = undoStack[undoStack.length - 1];

  const inspectorTitle = subTab === "boundary"
    ? "Batas permainan"
    : subTab === "start"
      ? "Titik mulai"
      : subTab === "pois"
        ? "Detail POI"
        : "Detail landmark";

  const selectedKey = currentPoint ? `${currentPoint.kind}:${currentPoint.id}` : "";
  const selectedErr = selectedKey ? pointErrors.byKey.get(selectedKey) : undefined;
  const activeVertexPoint = vertex !== null ? boundary[vertex] : undefined;
  const maxRailVisible = 10;
  const shownRailRows = railRows.slice(0, maxRailVisible);
  const extraRailRows = railRows.length - shownRailRows.length;

  return (
    <div class="studio-step-frame studio-team-map-frame" hidden={step !== 2}>
      <div class="studio-map-editor" data-studio-slot="map-editor" data-left-collapsed={String(leftRailCollapsed)}>
        <aside class="studio-map-source" data-collapsed={String(leftRailCollapsed)} aria-label="Sumber lokasi">
          <div>
            <div class="studio-rail-head">
              <span class="studio-rail-eyebrow">Objek peta</span>
              <button
                type="button"
                class="studio-tool studio-rail-collapse"
                aria-expanded={!leftRailCollapsed}
                aria-label={leftRailCollapsed ? "Buka panel objek" : "Ciutkan panel objek"}
                title={leftRailCollapsed ? "Buka panel objek" : "Ciutkan panel objek"}
                onClick={() => setLeftRailCollapsed((v) => !v)}
              >
                <RawSvg html={studioUiIconSvg("panel-left")} />
              </button>
            </div>
            <div class="studio-section-tabs studio-map-layers" role="group" aria-label="Jenis lokasi yang disunting">
              {layers.map(({ tab, label, count, errCount, icon }) => (
                <button
                  key={tab}
                  type="button"
                  data-map-tab={tab}
                  aria-pressed={subTab === tab}
                  title={errCount > 0 ? `${label} (${errCount} bermasalah)` : label}
                  onClick={() => {
                    if (mode === "boundary" && tab !== "boundary") finishBoundaryEdit();
                    setSubTab(tab);
                    setDrawer(null);
                    setPointPage(0);
                    if (tab === "start") setSelected({ kind: "start", id: snapshot.startPoint.id });
                    else if (tab === "primary" && pack.geography.landmarks[0] && selected?.kind !== "landmark") {
                      setSelected({ kind: "landmark", id: pack.geography.landmarks[0].id });
                    } else if (tab === "pois" && snapshot.pois[0] && selected?.kind !== "poi") {
                      setSelected({ kind: "poi", id: snapshot.pois[0].id });
                    }
                  }}
                >
                  <RawSvg html={studioUiIconSvg(icon)} />
                  <span class="studio-layer-label">{label}</span>
                  {errCount > 0 && <ErrorBadge count={errCount} summary={`${errCount} ${label.toLowerCase()} bermasalah`} />}
                  <span class="studio-count-pill">{count}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div class="studio-rail-section-head studio-sources-head">
              <span class="studio-rail-eyebrow">Sumber lokasi</span>
            </div>
            <div class="studio-section-tabs studio-source-tabs" role="group" aria-label="Sumber lokasi">
              <button
                type="button"
                data-map-drawer="transit"
                aria-controls="st-team-transit-source"
                aria-expanded={drawer === "transit"}
                title="Transit Jakarta"
                onClick={() => {
                  setLeftRailCollapsed(false);
                  props.onEnsureTransitCatalog?.();
                  setDrawer((curr) => (curr === "transit" ? null : "transit"));
                }}
              >
                <RawSvg html={studioUiIconSvg("transit")} />
                <span class="studio-layer-label">Transit Jakarta</span>
              </button>
              {editable && props.onCuratePois && (
                <button
                  type="button"
                  data-map-drawer="osm-pois"
                  aria-controls="st-team-poi-drawer"
                  aria-expanded={drawer === "osm-pois"}
                  title="Kurasi POI"
                  onClick={() => {
                    setLeftRailCollapsed(false);
                    setDrawer((curr) => (curr === "osm-pois" ? null : "osm-pois"));
                  }}
                >
                  <RawSvg html={studioUiIconSvg("curate")} />
                  <span class="studio-layer-label">Kurasi POI</span>
                </button>
              )}
            </div>
          </div>

          <div class="studio-rail-body">
            {drawer === "points" && (
              <section class="studio-point-list" aria-label="Daftar lokasi">
                <label class="rb-field">
                  <span>Cari lokasi</span>
                  <input
                    type="search"
                    id="st-team-point-search"
                    value={pointQuery}
                    placeholder={`Cari ${railLabel.toLowerCase()}…`}
                    onInput={(e) => {
                      setPointQuery(e.currentTarget.value);
                      setPointPage(0);
                    }}
                  />
                </label>
                <ul class="rb-list">
                  {filteredPoints.length === 0 ? (
                    <li>Tidak ada lokasi yang cocok.</li>
                  ) : (
                    filteredPoints
                      .slice(clampedPointPage * LIST_PAGE_SIZE, (clampedPointPage + 1) * LIST_PAGE_SIZE)
                      .map((row) => (
                        <li key={`${row.kind}:${row.id}`}>
                          <button
                            type="button"
                            class={`secondary studio-point-item${row.error ? " studio-point-item-error" : ""}`}
                            onClick={() => handleSelectRow(row)}
                          >
                            <strong>{row.name}</strong>
                            {row.meta && <small>{row.meta}</small>}
                            <ErrorBadge error={row.error} />
                          </button>
                        </li>
                      ))
                  )}
                </ul>
                {filteredPoints.length > LIST_PAGE_SIZE && (
                  <div class="rb-actions">
                    <button type="button" class="secondary" disabled={clampedPointPage === 0} onClick={() => setPointPage(clampedPointPage - 1)}>
                      Sebelumnya
                    </button>
                    <button
                      type="button"
                      class="secondary"
                      disabled={(clampedPointPage + 1) * LIST_PAGE_SIZE >= filteredPoints.length}
                      onClick={() => setPointPage(clampedPointPage + 1)}
                    >
                      Berikutnya
                    </button>
                  </div>
                )}
              </section>
            )}

            {drawer === null && (
              <div class="studio-rail-items" aria-label={railLabel}>
                <div class="studio-rail-section-head">
                  <span class="studio-rail-eyebrow">{railLabel}</span>
                  <span class="studio-count-pill">{railRows.length}</span>
                </div>
                {shownRailRows.length === 0 ? (
                  <p class="studio-rail-empty">Belum ada objek di lapisan ini.</p>
                ) : (
                  <ul class="studio-rail-list">
                    {shownRailRows.map((row) => (
                      <li key={`${row.kind}:${row.id}`}>
                        <button
                          type="button"
                          class={`studio-rail-item${row.error ? " studio-rail-item-error" : ""}`}
                          aria-current={row.active ? "true" : "false"}
                          onClick={() => handleSelectRow(row)}
                        >
                          <span class="studio-rail-item-name">{row.name}</span>
                          {row.meta && <small>{row.meta}</small>}
                          <ErrorBadge error={row.error} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {extraRailRows > 0 && (
                  <button type="button" class="studio-tool studio-rail-more" onClick={() => setDrawer("points")}>
                    Lihat semua ({railRows.length})…
                  </button>
                )}
              </div>
            )}

            <div id="st-team-transit-source" role="region" aria-label="Katalog transit" tabIndex={-1} hidden={drawer !== "transit"}>
              {drawer === "transit" && (
                <div class="st-transit-panel" data-testid="jakarta-transit-panel">
                  <div class="st-transit-panel-head">
                    <strong>Transit Jakarta Bawaan · {activeTransitCount}/{inAreaEnabled.length} aktif di area</strong>
                    <small class="st-attribution">{props.transitCatalog?.attribution ?? "© OpenStreetMap · Transjakarta"}</small>
                  </div>
                  <div class="st-transit-chips" role="group" aria-label="Moda transit dalam draf">
                    {TRANSIT_MODE_META.map(({ mode: tMode, label }) => (
                      <button
                        key={tMode}
                        type="button"
                        class="st-pill-icon st-transit-chip"
                        aria-pressed={enabledTransitModes[tMode]}
                        onClick={() => toggleTransitMode(tMode)}
                      >
                        <RawSvg html={mapPinIconSvg(tMode)} />
                        <span>{label} {inAreaAllModes.filter((item) => item.mode === tMode).length}</span>
                      </button>
                    ))}
                  </div>
                  <label class="rb-field">
                    <span>Filter tampilan transit</span>
                    <select value={transitFilter} onChange={(e) => { setTransitFilter(e.currentTarget.value as StudioTransitMode | "all"); setTransitPage(0); }}>
                      <option value="all">Semua moda</option>
                      {TRANSIT_MODE_META.map(({ mode: tMode, label }) => (
                        <option key={tMode} value={tMode}>{label}</option>
                      ))}
                    </select>
                  </label>
                  {props.transitStatus === "error" ? (
                    <>
                      <p role="alert">Katalog transit belum dapat dimuat.</p>
                      <button type="button" class="secondary" onClick={() => props.onRetryTransitCatalog?.()}>Coba lagi</button>
                    </>
                  ) : props.transitStatus !== "ready" ? (
                    <p role="status">Memuat katalog stasiun…</p>
                  ) : (
                    <>
                      <label class="rb-field">
                        <span>Cari stasiun di area</span>
                        <input
                          type="search"
                          placeholder="MRT, KRL, LRT, atau Halte TJ..."
                          value={transitQuery}
                          onInput={(e) => { setTransitQuery(e.currentTarget.value); setTransitPage(0); }}
                        />
                      </label>
                      <ul class="st-transit-list">
                        {matchingTransit.length === 0 ? (
                          <li><small>Tidak ada stasiun cocok di dalam batas area.</small></li>
                        ) : (
                          matchingTransit
                            .slice(clampedTransitPage * LIST_PAGE_SIZE, (clampedTransitPage + 1) * LIST_PAGE_SIZE)
                            .map((st) => {
                              const included = findCatalogStationMatchIndex(snapshot.stations, st) >= 0;
                              return (
                                <li key={st.id}>
                                  <div class="st-pill-icon">
                                    <RawSvg html={mapPinIconSvg(st.mode)} />
                                    <div><strong>{st.name}</strong><br /><small>{st.corridor}</small></div>
                                  </div>
                                  {editable ? (
                                    <button type="button" class="st-toggle-btn" aria-pressed={included} onClick={() => toggleTransitStation(st.id)}>
                                      {included ? "ON" : "OFF"}
                                    </button>
                                  ) : (
                                    <span class="rb-badge">{included ? "ON" : "OFF"}</span>
                                  )}
                                </li>
                              );
                            })
                        )}
                      </ul>
                      {matchingTransit.length > LIST_PAGE_SIZE && (
                        <div class="rb-actions">
                          <button type="button" class="secondary" disabled={clampedTransitPage === 0} onClick={() => setTransitPage(clampedTransitPage - 1)}>
                            Sebelumnya
                          </button>
                          <button
                            type="button"
                            class="secondary"
                            disabled={(clampedTransitPage + 1) * LIST_PAGE_SIZE >= matchingTransit.length}
                            onClick={() => setTransitPage(clampedTransitPage + 1)}
                          >
                            Berikutnya
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            <div id="st-team-poi-drawer" ref={poiHostRef} hidden={drawer !== "osm-pois" || !editable} />
          </div>
        </aside>

        <div class="studio-split-gutter" data-split-gutter="left" role="separator" aria-orientation="vertical" aria-label="Ubah lebar panel objek" tabIndex={0} />

        <section class="studio-map-board" aria-label="Peta permainan">
          <div class="studio-map-top">
            <div class="studio-map-overlay-bar" data-map-failed={String(failed)}>
              <div class="studio-map-toolbar">
                {!failed && editable && (
                  <div class="studio-section-tabs studio-map-modes" role="group" aria-label="Mode interaksi peta">
                    <button
                      type="button"
                      data-map-mode="select"
                      aria-pressed={mode === "select" && !props.assistantPinName}
                      onClick={() => {
                        if (mode === "boundary") finishBoundaryEdit();
                        else setMode("select");
                        if (props.assistantPinName) props.onAssistantPinPlaced?.();
                      }}
                    >
                      <RawSvg html={studioUiIconSvg("cursor")} />
                      <span>{mode === "move" || mode === "boundary" || props.assistantPinName ? "Kembali ke pilih titik" : "Pilih titik"}</span>
                    </button>
                    <button
                      type="button"
                      data-map-mode="add"
                      aria-pressed={mode === "add"}
                      onClick={() => {
                        if (mode === "boundary") finishBoundaryEdit();
                        setMode((curr) => (curr === "add" ? "select" : "add"));
                      }}
                    >
                      <RawSvg html={studioUiIconSvg("plus-pin")} />
                      <span>Tambah di peta</span>
                    </button>
                  </div>
                )}
                <div class="studio-map-tools" role="group" aria-label="Cari lokasi dan atur tampilan peta">
                  <button
                    type="button"
                    class="studio-tool studio-find-location"
                    aria-expanded={drawer === "points"}
                    onClick={() => {
                      setLeftRailCollapsed(false);
                      setDrawer((curr) => (curr === "points" ? null : "points"));
                    }}
                  >
                    <RawSvg html={studioUiIconSvg("search")} />
                    <span>Cari lokasi</span>
                  </button>
                  {!failed && (
                    <button type="button" class="studio-tool" onClick={() => editor.current?.recenter()}>
                      <RawSvg html={studioUiIconSvg("recenter")} />
                      <span>Pusatkan</span>
                    </button>
                  )}
                  {editable && (
                    <button
                      type="button"
                      class="studio-tool"
                      data-testid="studio-map-undo"
                      disabled={undoStack.length === 0}
                      aria-label={lastUndo ? `Urungkan: ${lastUndo.label}` : "Urungkan"}
                      onClick={handleUndoMap}
                    >
                      <RawSvg html={studioUiIconSvg("undo")} />
                      <span>Urungkan{undoStack.length > 0 ? ` (${undoStack.length})` : ""}</span>
                    </button>
                  )}
                  {!failed && (
                    <button type="button" class="studio-tool studio-legend-trigger" popovertarget="st-team-map-legend" aria-label="Legenda peta">
                      <RawSvg html={studioUiIconSvg("legend")} />
                      <span>Legenda</span>
                    </button>
                  )}
                </div>
              </div>
              <div class="studio-map-hint" data-active-mode={String(activeHintMode)}>
                <p>{failed ? "Pakai daftar lokasi untuk menyunting titik." : lastPlacedMsg && mode === "select" ? lastPlacedMsg : mapActionHint}</p>
              </div>
              <div id="st-team-map-legend" popover="auto" class="studio-popover studio-legend-popover" aria-label="Legenda simbol peta">
                <div class="studio-popover-head">
                  <strong>Simbol peta</strong>
                  <button type="button" class="studio-tool studio-popover-close" popovertarget="st-team-map-legend" popovertargetaction="hide" aria-label="Tutup legenda">×</button>
                </div>
                <ul class="studio-legend-list">
                  <li><span class="studio-legend-swatch" data-kind="start">A</span><span>Titik mulai permainan</span></li>
                  <li><span class="studio-legend-swatch" data-kind="landmark" /><span>Landmark (Claim the City)</span></li>
                  <li><span class="studio-legend-swatch" data-kind="poi" /><span>POI publik</span></li>
                  <li><span class="studio-legend-swatch" data-kind="boundary" /><span>Garis batas area permainan</span></li>
                  <li><span class="studio-legend-swatch" data-kind="error">!</span><span>Pin bermasalah (perlu diperbaiki)</span></li>
                </ul>
              </div>
            </div>
          </div>

          <div ref={box} class="rb-map-host studio-team-map-host" data-testid="studio-claim-map" hidden={failed} />
          <div class="studio-map-fallback" data-testid="studio-map-fallback" hidden={!failed}>
            <p role="status">Peta belum bisa dimuat. Pilih lokasi dari daftar untuk menyuntingnya.</p>
            <button type="button" class="secondary" onClick={() => setMapRetryKey((k) => k + 1)}>Coba muat peta</button>
          </div>
        </section>

        <div class="studio-split-gutter" data-split-gutter="right" role="separator" aria-orientation="vertical" aria-label="Ubah lebar panel detail" tabIndex={0} />

        <aside class="studio-map-side" data-inspector-collapsed={String(inspectorCollapsed)} aria-label="Editor lokasi dan peta">
          <div class="studio-inspector-heading">
            <div class="studio-inspector-title-group">
              <span class="studio-rail-eyebrow">Inspector</span>
              <h4>{inspectorTitle}</h4>
            </div>
            <button
              type="button"
              class="studio-tool studio-inspector-toggle"
              aria-controls="st-team-map-details"
              aria-expanded={!inspectorCollapsed}
              onClick={() => setInspectorCollapsed((v) => !v)}
            >
              {inspectorCollapsed ? "Buka detail" : "Tutup detail"}
            </button>
          </div>

          <div id="st-team-map-details" class="studio-map-details" data-collapsed={String(inspectorCollapsed)}>
            <fieldset data-point-fields aria-label="Editor lokasi">
              {subTab === "boundary" ? (
                <section
                  id="st-team-boundary"
                  tabIndex={-1}
                  class="studio-point-inspector studio-boundary-panel"
                  aria-label="Editor batas"
                  data-boundary-panel
                  data-boundary-editing={mode === "boundary" ? "true" : undefined}
                >
                  {mode !== "boundary" ? (
                    <>
                      <InspectorErrorBox messages={pointErrors.boundary} />
                      <h4 tabIndex={-1} data-studio-point-heading>
                        {vertex !== null && boundary[vertex] ? `Sudut ${vertex + 1}` : "Batas area permainan"}
                      </h4>
                      <p>
                        {boundary.length} sudut tersusun.
                        {editable ? " Masuk ke mode sunting untuk menyeret sudut di peta atau mengubah koordinat." : " Mode baca saja."}
                      </p>
                      {editable && (
                        <div class="rb-actions">
                          <button type="button" class="primary" data-testid="studio-boundary-begin" onClick={() => beginBoundaryEdit(vertex)}>
                            Sunting batas di peta
                          </button>
                        </div>
                      )}
                      {boundary.length > 0 && (
                        <ul class="rb-list studio-boundary-readonly-list" aria-label="Daftar sudut batas">
                          {boundary.slice(0, 8).map((p, i) => (
                            <li key={i}><small>Sudut {i + 1}: {p.latitude.toFixed(5)}, {p.longitude.toFixed(5)}</small></li>
                          ))}
                          {boundary.length > 8 && <li><small>+{boundary.length - 8} sudut lainnya</small></li>}
                        </ul>
                      )}
                    </>
                  ) : (
                    <>
                      <h4 tabIndex={-1} data-studio-point-heading>Sunting batas area</h4>
                      <p class="studio-zone-stage" role="status" data-testid="studio-boundary-stage">
                        Mode sunting batas aktif · {boundary.length} sudut{vertex !== null && boundary[vertex] ? ` · Sudut ${vertex + 1} terpilih` : ""}
                      </p>
                      <p>
                        <small>
                          {failed
                            ? "Peta belum dimuat. Gunakan kontrol koordinat dan tombol arah di bawah untuk menyunting sudut."
                            : "Seret titik sudut di peta, klik tanda + di tengah sisi, klik peta untuk menambah sudut, atau pakai tombol arah di bawah."}
                        </small>
                      </p>
                      {boundaryIssues.length > 0 && (
                        <div class="studio-boundary-issues" role="alert" data-testid="studio-boundary-issues">
                          {boundaryIssues.map((issue) => (
                            <p key={issue.code} data-boundary-issue={issue.code}>{issue.message}</p>
                          ))}
                        </div>
                      )}
                      {boundary.length > 0 && (
                        <label class="rb-field">
                          <span>Pilih sudut batas</span>
                          <select
                            data-testid="studio-boundary-select"
                            value={vertex ?? 0}
                            onChange={(e) => setVertex(Number(e.currentTarget.value))}
                          >
                            {boundary.map((coord, i) => (
                              <option key={i} value={i}>
                                Sudut {i + 1} · {coord.latitude.toFixed(5)}, {coord.longitude.toFixed(5)}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {activeVertexPoint && vertex !== null && (
                        <div class="rb-grid-2">
                          <label class="rb-field">
                            <span>Lintang</span>
                            <input
                              type="number"
                              step="any"
                              min={-90}
                              max={90}
                              data-testid="studio-boundary-lat"
                              value={activeVertexPoint.latitude}
                              onChange={(e) => {
                                const f = e.currentTarget;
                                if (f.validity.valid && Number.isFinite(f.valueAsNumber)) {
                                  writeBoundary(boundary.map((pt, i) => (i === vertex ? { latitude: f.valueAsNumber, longitude: pt.longitude } : pt)), vertex);
                                } else f.value = String(activeVertexPoint.latitude);
                              }}
                            />
                          </label>
                          <label class="rb-field">
                            <span>Bujur</span>
                            <input
                              type="number"
                              step="any"
                              min={-180}
                              max={180}
                              data-testid="studio-boundary-lng"
                              value={activeVertexPoint.longitude}
                              onChange={(e) => {
                                const f = e.currentTarget;
                                if (f.validity.valid && Number.isFinite(f.valueAsNumber)) {
                                  writeBoundary(boundary.map((pt, i) => (i === vertex ? { latitude: pt.latitude, longitude: f.valueAsNumber } : pt)), vertex);
                                } else f.value = String(activeVertexPoint.longitude);
                              }}
                            />
                          </label>
                        </div>
                      )}
                      <div class="rb-actions">
                        <button
                          type="button"
                          class="secondary"
                          disabled={boundary.length >= MAX_BOUNDARY_VERTICES}
                          onClick={() => {
                            const origin = boundary.at(-1) ?? (snapshot.startPoint.id ? snapshot.startPoint : { latitude: -6.175, longitude: 106.827 });
                            writeBoundary([...boundary, { latitude: origin.latitude, longitude: origin.longitude }], boundary.length);
                          }}
                        >
                          Tambah sudut
                        </button>
                        <button
                          type="button"
                          class="secondary"
                          data-testid="studio-boundary-insert"
                          disabled={boundary.length < 2 || boundary.length >= MAX_BOUNDARY_VERTICES || vertex === null}
                          onClick={() => {
                            if (vertex === null || boundary.length < 2) return;
                            const mid = midpointOf(boundary[vertex], boundary[(vertex + 1) % boundary.length]);
                            writeBoundary([...boundary.slice(0, vertex + 1), mid, ...boundary.slice(vertex + 1)], vertex + 1);
                          }}
                        >
                          Sisipkan sudut
                        </button>
                        <button
                          type="button"
                          class="secondary"
                          data-testid="studio-boundary-remove"
                          disabled={vertex === null || boundary.length <= 3}
                          onClick={() => {
                            if (vertex === null || boundary.length <= 3) return;
                            writeBoundary(boundary.filter((_, i) => i !== vertex), Math.min(vertex, boundary.length - 2));
                          }}
                        >
                          Hapus sudut
                        </button>
                      </div>
                      <div class="rb-actions" role="group" aria-label="Geser sudut dengan keyboard">
                        <button type="button" class="studio-tool" disabled={!activeVertexPoint} aria-label="Geser sudut ke utara" onClick={() => nudgeVertex(BOUNDARY_NUDGE_STEP, 0)}>↑ Utara</button>
                        <button type="button" class="studio-tool" disabled={!activeVertexPoint} aria-label="Geser sudut ke selatan" onClick={() => nudgeVertex(-BOUNDARY_NUDGE_STEP, 0)}>↓ Selatan</button>
                        <button type="button" class="studio-tool" disabled={!activeVertexPoint} aria-label="Geser sudut ke barat" onClick={() => nudgeVertex(0, -BOUNDARY_NUDGE_STEP)}>← Barat</button>
                        <button type="button" class="studio-tool" disabled={!activeVertexPoint} aria-label="Geser sudut ke timur" onClick={() => nudgeVertex(0, BOUNDARY_NUDGE_STEP)}>→ Timur</button>
                      </div>
                      <div class="rb-actions">
                        <button type="button" class="studio-tool" disabled={boundaryUndo.length === 0} onClick={handleBoundaryUndo}>Urungkan</button>
                        <button type="button" class="studio-tool" disabled={boundaryRedo.length === 0} onClick={handleBoundaryRedo}>Ulangi</button>
                      </div>
                      <div class="rb-actions">
                        <button type="button" class="primary" onClick={finishBoundaryEdit}>Selesai sunting batas</button>
                        <button type="button" class="secondary" onClick={cancelBoundaryEdit}>Batal</button>
                      </div>
                    </>
                  )}
                </section>
              ) : subTab === "start" || currentPoint?.kind === "start" ? (
                <details class="rb-accordion" open data-testid="step2-inspector">
                  <summary data-studio-point-heading>
                    <span>{snapshot.startPoint.name || "Titik mulai"} (Titik Awal)</span>
                    <ErrorBadge error={selectedErr} />
                  </summary>
                  <InspectorErrorBox messages={selectedErr?.messages} />
                  <fieldset disabled={!editable} class="studio-inspector-fieldset">
                    <div class="rb-grid-2">
                      <TextField
                        id="st-team-location-name"
                        label="Nama titik mulai"
                        value={snapshot.startPoint.name}
                        placeholder="Mis. Gerbang Utama Blok M"
                        onValue={(name) => updateRecord(props, (draft) => {
                          draft.snapshot.startPoint.name = name;
                          if (!draft.snapshot.startPoint.id) draft.snapshot.startPoint.id = "start";
                        })}
                      />
                      <TextField
                        label="Catatan akses"
                        multiline
                        value={snapshot.startPoint.accessNotes}
                        placeholder="Area berkumpul publik yang mudah dijangkau."
                        onValue={(accessNotes) => updateRecord(props, (draft) => {
                          draft.snapshot.startPoint.accessNotes = accessNotes;
                        })}
                      />
                    </div>
                    <CoordinateAccordion
                      id={snapshot.startPoint.id || "start"}
                      value={snapshot.startPoint}
                      disabled={!editable}
                      onValue={(coord) => setCoordinate({ kind: "start", id: snapshot.startPoint.id }, coord)}
                    />
                  </fieldset>
                </details>
              ) : subTab === "pois" ? (
                selectedPoi ? (
                  <details class="rb-accordion" open data-testid="step2-inspector">
                    <summary data-studio-point-heading>
                      <span>{selectedPoi.name || "POI"} (POI)</span>
                      <ErrorBadge error={selectedErr} />
                    </summary>
                    <InspectorErrorBox messages={selectedErr?.messages} />
                    <fieldset disabled={!editable} class="studio-inspector-fieldset">
                      <div class="rb-grid-2">
                        <TextField
                          id="st-team-location-name"
                          label="Nama POI"
                          value={selectedPoi.name}
                          onValue={(name) => editPoi({ name })}
                        />
                        <TextField
                          label="Kategori POI"
                          value={selectedPoi.category}
                          onValue={(category) => editPoi({ category })}
                        />
                      </div>
                      <CoordinateAccordion
                        id={selectedPoi.id}
                        value={selectedPoi}
                        disabled={!editable}
                        onValue={(coord) => setCoordinate({ kind: "poi", id: selectedPoi.id }, coord)}
                      />
                      {editable && (
                        <div class="rb-actions">
                          <button
                            type="button"
                            class="secondary"
                            onClick={() => {
                              pushUndoSnapshot(record, `Hapus ${selectedPoi.name}`);
                              const remaining = snapshot.pois.filter((p) => p.id !== selectedPoi.id);
                              updateRecord(props, (draft) => {
                                draft.snapshot.pois = draft.snapshot.pois.filter((p) => p.id !== selectedPoi.id);
                              });
                              setSelected(remaining[0] ? { kind: "poi", id: remaining[0].id } : null);
                            }}
                          >
                            Hapus POI
                          </button>
                        </div>
                      )}
                    </fieldset>
                  </details>
                ) : (
                  <p class="studio-rail-empty">Belum ada POI di draf. Tambahkan dari tombol di bawah, mode Tambah di peta, atau Kurasi POI.</p>
                )
              ) : selectedLandmark ? (
                <details
                  class="rb-accordion"
                  open
                  data-testid="step2-inspector"
                  data-ai-preview={props.highlightIds?.includes(selectedLandmark.id) ? "true" : undefined}
                >
                  <summary data-studio-point-heading>
                    <span>{selectedLandmark.name || "Landmark"}</span>
                    <ErrorBadge error={selectedErr} />
                  </summary>
                  <InspectorErrorBox messages={selectedErr?.messages} />
                  <button
                    type="button"
                    class="studio-challenge-cta"
                    onClick={() => props.onOpenStep?.(3, { kind: "landmark", id: selectedLandmark.id, step3Tab: "challenges" })}
                  >
                    <span>Sunting tantangan landmark</span>
                    <span class="studio-count-pill">
                      {selectedLandmark.challenge ? `${selectedLandmark.challenge.steps.length}` : "0"}
                    </span>
                  </button>
                  <fieldset disabled={!editable} class="studio-inspector-fieldset">
                    <div class="rb-grid-2">
                      <TextField
                        id="st-team-location-name"
                        label="Nama landmark"
                        value={selectedLandmark.name}
                        placeholder="Mis. Taman Literasi Martha Tiahahu"
                        onValue={(name) => editLandmark({ name })}
                      />
                      <TextField
                        label="Jam buka"
                        value={selectedLandmark.publicHours}
                        placeholder="Mis. 06:00-22:00"
                        onValue={(publicHours) => editLandmark({ publicHours })}
                      />
                      <TextField
                        label="Akses perjalanan"
                        value={selectedLandmark.transitSummary}
                        placeholder="Mis. 3 mnt dari MRT Blok M BCA"
                        onValue={(transitSummary) => editLandmark({ transitSummary })}
                      />
                      <TextField
                        label="Distrik / kawasan (opsional)"
                        value={selectedLandmark.district ?? ""}
                        placeholder="Mis. Melawai"
                        onValue={(district) => editLandmark({ district: district || undefined })}
                      />
                      <OptionalNumberField
                        label="Radius check-in khusus (m)"
                        value={selectedLandmark.interactionRadiusMeters}
                        min={10}
                        max={500}
                        placeholder={`Default ${pack.geography.checkInRadiusMeters} m`}
                        onValue={(interactionRadiusMeters) => editLandmark({ interactionRadiusMeters })}
                      />
                    </div>
                    <TextField
                      label="Catatan akses"
                      multiline
                      value={selectedLandmark.accessNotes}
                      placeholder="Sisi masuk publik bebas tiket dan titik aman berkumpul."
                      onValue={(accessNotes) => editLandmark({ accessNotes })}
                    />
                    <CoordinateAccordion
                      id={selectedLandmark.id}
                      value={selectedLandmark}
                      disabled={!editable}
                      onValue={(coord) => setCoordinate({ kind: "landmark", id: selectedLandmark.id }, coord)}
                    />
                    {editable && (
                      <div class="rb-actions">
                        <button
                          type="button"
                          class="secondary"
                          onClick={() => {
                            pushUndoSnapshot(record, `Hapus ${selectedLandmark.name}`);
                            const remaining = pack.geography.landmarks.filter((item) => item.id !== selectedLandmark.id);
                            updateRecord(props, (draft) => {
                              draft.pack.geography.landmarks = draft.pack.geography.landmarks.filter((item) => item.id !== selectedLandmark.id);
                            });
                            setSelected(remaining[0] ? { kind: "landmark", id: remaining[0].id } : { kind: "start", id: snapshot.startPoint.id });
                          }}
                        >
                          Hapus landmark
                        </button>
                      </div>
                    )}
                  </fieldset>
                </details>
              ) : (
                <>
                  <InspectorErrorBox messages={pointErrors.emptyLandmarks} />
                  <p class="studio-rail-empty">Belum ada landmark di draf. Tambahkan landmark dari tombol di bawah, mode Tambah di peta, atau Kurasi POI.</p>
                </>
              )}

              {editable && currentPoint && subTab !== "boundary" && !failed && (
                <button
                  type="button"
                  class="studio-tool studio-inline-action"
                  data-map-mode="move"
                  aria-pressed={mode === "move"}
                  onClick={() => setMode((curr) => (curr === "move" ? "select" : "move"))}
                >
                  {mode === "move" ? "Batal pindahkan titik" : "Pindahkan titik di peta"}
                </button>
              )}
              {editable && (subTab === "primary" || subTab === "pois") && (
                <button
                  type="button"
                  class="studio-tool studio-inline-action"
                  onClick={() => (subTab === "pois" ? addPoiAt() : addLandmarkAt())}
                >
                  {subTab === "pois" ? "+ Tambah POI" : "+ Tambah landmark"}
                </button>
              )}
            </fieldset>
          </div>
        </aside>

        <StageActions previous={1} next={3} editable={editable} saving={props.saving} />
      </div>
    </div>
  );
}

function newChallengeStep(primitive: ClaimTeamChallengeStep["primitive"], prompt = ""): ClaimTeamChallengeStep {
  if (primitive === "observation_mcq") return { primitive, prompt, choices: [{ id: "a", label: "" }, { id: "b", label: "" }], correctChoiceId: "a" };
  if (primitive === "observation_input") return { primitive, prompt, inputMode: "text", acceptedAnswers: [] };
  return { primitive, prompt };
}

function ChallengeStepFields({ value, onValue, showAnswers, editable }: {
  value: ClaimTeamChallengeStep; onValue: (step: ClaimTeamChallengeStep) => void; showAnswers: boolean; editable: boolean;
}) {
  return <>
    <div class="st-visual-grid studio-team-prim-grid" role="group" aria-label="Pilih tipe langkah tantangan">
      {TEAM_STEP_PRIMITIVES.map((prim) => {
        const meta = challengePrimitiveTileMeta(prim.id);
        return (
          <button
            key={prim.id}
            type="button"
            class="st-visual-tile"
            disabled={!editable}
            aria-pressed={value.primitive === prim.id}
            onClick={() => {
              if (value.primitive !== prim.id) onValue(newChallengeStep(prim.id, value.prompt));
            }}
          >
            <RawSvg html={meta.svg} />
            <strong>{meta.short}</strong>
            <span class="st-tile-meta">{meta.badge}</span>
          </button>
        );
      })}
    </div>
    <label class="rb-field"><span>Jenis langkah</span><select value={value.primitive} onChange={event => {
      onValue(newChallengeStep(event.currentTarget.value as ClaimTeamChallengeStep["primitive"], value.prompt));
    }}>
      {TEAM_STEP_PRIMITIVES.map((prim) => <option key={prim.id} value={prim.id}>{prim.label}</option>)}
    </select></label>
    <TextField label="Instruksi" multiline value={value.prompt} placeholder="Tulis instruksi pengamatan fisik di lokasi." onValue={prompt => onValue({ ...value, prompt })} />
    {value.primitive === "observation_mcq" && <>
      {value.choices.map((choice, index) => <div class="rb-actions studio-team-choice" key={choice.id}>
        <TextField label={`Pilihan ${index + 1}`} value={choice.label}
          onValue={label => onValue({ ...value, choices: value.choices.map(item => item.id === choice.id ? { ...item, label } : item) })} />
        <button type="button" class="studio-tool" disabled={!editable || value.choices.length <= 2} onClick={() => {
          const choices = value.choices.filter(item => item.id !== choice.id);
          onValue({ ...value, choices, correctChoiceId: value.correctChoiceId === choice.id ? choices[0].id : value.correctChoiceId });
        }}>Hapus pilihan {index + 1}</button>
      </div>)}
      <button type="button" class="secondary" disabled={!editable} onClick={() => onValue({
        ...value, choices: [...value.choices, { id: crypto.randomUUID(), label: "" }],
      })}>Tambah pilihan</button>
      {showAnswers && <label class="rb-field"><span>Jawaban benar</span><select value={value.correctChoiceId}
        onChange={event => onValue({ ...value, correctChoiceId: event.currentTarget.value })}>
        {value.choices.map((choice, index) => <option key={choice.id} value={choice.id}>{choice.label || `Pilihan ${index + 1}`}</option>)}
      </select></label>}
    </>}
    {value.primitive === "observation_input" && showAnswers && <>
      <label class="rb-field"><span>Format jawaban</span><select value={value.inputMode} onChange={event => {
        const inputMode = event.currentTarget.value === "number" ? "number" : "text";
        onValue({ ...value, inputMode, numericRange: inputMode === "text" ? undefined : value.numericRange });
      }}><option value="text">Teks</option><option value="number">Angka</option></select></label>
      <label class="rb-field"><span>Jawaban diterima (satu per baris)</span>
        <textarea rows={2} value={value.acceptedAnswers?.join("\n") ?? ""} onInput={event => {
          const acceptedAnswers = event.currentTarget.value.split("\n").map(answer => answer.trim()).filter(Boolean);
          onValue({ ...value, acceptedAnswers: acceptedAnswers.length || !value.numericRange ? acceptedAnswers : undefined });
        }} />
      </label>
      {value.inputMode === "number" && <>
        <label class="studio-team-check"><input type="checkbox" checked={Boolean(value.numericRange)} onChange={event =>
          onValue({ ...value, numericRange: event.currentTarget.checked ? { min: 0, max: 0 } : undefined,
            acceptedAnswers: event.currentTarget.checked && !value.acceptedAnswers?.length ? undefined : value.acceptedAnswers })} />
          Terima rentang angka
        </label>
        {value.numericRange && <div class="rb-grid-2">
          <NumberField label="Angka minimum" step="any" value={value.numericRange.min}
            onValue={min => onValue({ ...value, numericRange: { min, max: value.numericRange!.max } })} />
          <NumberField label="Angka maksimum" step="any" value={value.numericRange.max}
            onValue={max => onValue({ ...value, numericRange: { min: value.numericRange!.min, max } })} />
        </div>}
      </>}
    </>}
  </>;
}

function ClaimTeamRules(props: Props) {
  const { editable, record, focusLandmark, focusTarget, validationErrors = [] } = props;
  const { geography, session } = record.pack;
  const rulesRef = useRef<HTMLDivElement>(null);
  const [subTab, setSubTab] = useState<ClaimTeamStep3Tab>(focusTarget?.step3Tab ?? "session");
  const [target, select] = useState(focusTarget?.id ?? focusLandmark ?? "");
  const [challengeSearch, setChallengeSearch] = useState("");
  const [deckCategory, setDeckCategory] = useState<TeamCardCategory | "all">("all");

  useLayoutEffect(() => {
    if (focusTarget) {
      if (focusTarget.step3Tab) setSubTab(focusTarget.step3Tab);
      if (focusTarget.kind === "landmark" && focusTarget.id) select(focusTarget.id);
      return;
    }
    if (focusLandmark) {
      select(focusLandmark);
    }
  }, [focusLandmark, focusTarget?.nonce]);

  const pointErrors = useMemo(() => collectStudioPointErrors(record, validationErrors), [record, validationErrors]);
  const sessionErrors = useMemo(
    () => validationErrors.filter(({ path }) => (path.startsWith("session") && path !== "session.tacticalDeckPreset") ||
      path === "geography" || path === "geography.checkInRadiusMeters"),
    [validationErrors],
  );
  const challengeErrorCount = pointErrors.challengeByLandmark.size;

  const landmark = geography.landmarks.find((item) => item.id === target) ?? geography.landmarks[0];
  useEffect(() => {
    props.onSelectLandmark?.(landmark?.id ?? null);
  }, [landmark?.id]);

  const challenge = landmark?.challenge;
  const challengePath = landmark ? `geography.landmarks[${geography.landmarks.indexOf(landmark)}].challenge` : undefined;
  const withChallengeCount = geography.landmarks.filter((lm) => Boolean(lm.challenge)).length;

  useLayoutEffect(() => {
    if (rulesRef.current) {
      const issues = subTab === "session" ? sessionErrors : validationErrors;
      return showStudioRuleErrors(rulesRef.current, issues, issue => formatStudioValidationMessage(issue, "Aturan & Kartu", record));
    }
  }, [record, validationErrors, sessionErrors, subTab, challengePath]);

  function updateChallenge(value: ClaimTeamChallenge) {
    updateRecord(props, (draft) => {
      const selected = draft.pack.geography.landmarks.find((item) => item.id === landmark?.id);
      if (selected) selected.challenge = value;
    });
  }

  const preset = session.tacticalDeckPreset ?? "standard";
  const activeDeckEntries = useMemo(() => {
    return TEAM_CARD_COPIES
      .filter(([cardType]) => preset === "standard" || !REDUCED_DECK_EXCLUDED.has(cardType))
      .map(([cardType, copies]) => {
        const face = claimTeamCardFaces[cardType];
        return { cardType, copies, name: cardNames[cardType], category: face.category, effect: face.effect };
      });
  }, [preset]);
  const totalDeckCards = activeDeckEntries.reduce((sum, entry) => sum + entry.copies, 0);
  const visibleDeckEntries = deckCategory === "all"
    ? activeDeckEntries
    : activeDeckEntries.filter((entry) => entry.category === deckCategory);

  const cq = challengeSearch.trim().toLocaleLowerCase("id-ID");
  const filteredLandmarks = cq
    ? geography.landmarks.filter((lm) => `${lm.name} ${lm.district ?? ""} ${lm.id}`.toLocaleLowerCase("id-ID").includes(cq))
    : geography.landmarks;

  return (
    <div class="studio-step-frame" ref={rulesRef}>
      <div class="studio-step-scroll">
        <div class="rb-card" data-studio-slot="rules-builder">
          <div class="studio-section-tabs" role="group" aria-label="Bagian aturan">
            <button type="button" data-ct3-tab="session" aria-pressed={subTab === "session"} onClick={() => setSubTab("session")}>
              Sesi &amp; Aturan
              {sessionErrors.length > 0 && <ErrorBadge count={sessionErrors.length} summary={`${sessionErrors.length} masalah aturan sesi`} />}
            </button>
            <button type="button" data-ct3-tab="challenges" aria-pressed={subTab === "challenges"} onClick={() => setSubTab("challenges")}>
              Tantangan ({withChallengeCount}/{geography.landmarks.length})
              {challengeErrorCount > 0 && <ErrorBadge count={challengeErrorCount} summary={`${challengeErrorCount} landmark butuh perbaikan tantangan`} />}
            </button>
            <button type="button" data-ct3-tab="deck" aria-pressed={subTab === "deck"} onClick={() => setSubTab("deck")}>
              Kartu ({totalDeckCards})
            </button>
          </div>

          {subTab === "session" && (
            <section class="studio-rule-panel" id="st-team-rules" tabIndex={-1} data-testid="claim-team-session-panel" aria-label="Sesi & Aturan">
              <h4>Sesi &amp; Aturan</h4>
              <fieldset disabled={!editable} class="studio-inspector-fieldset" data-rule-path="session">
                <fieldset class="rb-grid-2 studio-field-group">
                  <legend>Tim dan pemain</legend>
                  {([
                    ["minTeams", "Tim minimum", 2],
                    ["maxTeams", "Tim maksimum", 2],
                    ["minTeamSize", "Pemain minimum per tim", 1],
                    ["maxTeamSize", "Pemain maksimum per tim", 1],
                  ] as const).map(([key, label, min]) => (
                    <NumberField
                      key={key}
                      label={label}
                      rulePath={`session.${key}`}
                      min={min}
                      value={session[key]}
                      onValue={(value) => updateRecord(props, (draft) => { draft.pack.session[key] = value; })}
                    />
                  ))}
                </fieldset>
                <fieldset class="rb-grid-2 studio-field-group">
                  <legend>Waktu dan area</legend>
                  <NumberField
                    label="Durasi permainan (menit)"
                    rulePath="session.durationMs"
                    min={1}
                    value={Math.round(session.durationMs / 60_000)}
                    onValue={(duration) => updateRecord(props, (draft) => { draft.pack.session.durationMs = duration * 60_000; })}
                  />
                  <NumberField
                    label="Radius check-in default (m)"
                    rulePath="geography.checkInRadiusMeters geography"
                    min={10}
                    max={500}
                    value={geography.checkInRadiusMeters}
                    hint="Berlaku untuk semua landmark tanpa radius khusus (10–500 m)."
                    onValue={(radius) => updateRecord(props, (draft) => { draft.pack.geography.checkInRadiusMeters = radius; })}
                  />
                  <label class="rb-field">
                    <span>Titik mulai tim</span>
                    <select
                      data-rule-path="session.startPolicy"
                      value={session.startPolicy ?? "shared"}
                      onChange={(event) => {
                        const value = event.currentTarget.value;
                        updateRecord(props, (draft) => {
                          draft.pack.session.startPolicy = value === "dispersed" ? value : undefined;
                        });
                      }}
                    >
                      <option value="shared">Bersama</option>
                      <option value="dispersed">Terpisah</option>
                    </select>
                    <small>Mode terpisah memerlukan klaim pertama, durasi 480 mnt, maks. 4 tim, dan maks. 3 pemain/tim.</small>
                  </label>
                </fieldset>
                <fieldset class="rb-grid-2 studio-field-group">
                  <legend>Kepemilikan dan hadiah</legend>
                  <label class="rb-field">
                    <span>Kepemilikan landmark</span>
                    <select
                      data-rule-path="session.ownershipPolicy"
                      value={session.ownershipPolicy ?? "contestable"}
                      onChange={(event) => {
                        const value = event.currentTarget.value;
                        updateRecord(props, (draft) => {
                          draft.pack.session.ownershipPolicy = value === "first-claim" ? value : "contestable";
                        });
                      }}
                    >
                      <option value="contestable">Bisa direbut</option>
                      <option value="first-claim">Klaim pertama</option>
                    </select>
                  </label>
                  <label class="rb-field">
                    <span>Hadiah tantangan</span>
                    <select
                      data-rule-path="session.rewardPolicy"
                      value={session.rewardPolicy ?? "standard"}
                      onChange={(event) => {
                        const value = event.currentTarget.value;
                        updateRecord(props, (draft) => {
                          draft.pack.session.rewardPolicy = value === "extended-effort" ? value : "standard";
                        });
                      }}
                    >
                      <option value="standard">Standar (3–10 menit)</option>
                      <option value="extended-effort">Upaya panjang (3–30 menit)</option>
                    </select>
                  </label>
                </fieldset>
              </fieldset>
              {editable && (
                <div class="studio-form-save-row">
                  <button type="button" class="primary studio-save" data-action="save-claim-editor" disabled={props.saving}>
                    Simpan aturan sesi
                  </button>
                </div>
              )}
            </section>
          )}

          {subTab === "challenges" && (
            <section class="studio-rule-panel" data-testid="claim-team-challenges-panel" aria-label="Tantangan">
              <h4>Tantangan landmark</h4>
              {editable && landmark && props.onOpenKelanaEdit && (
                <div class="kai-inline-trigger" data-testid="kelana-team-inline-ai">
                  <button
                    type="button"
                    class="studio-tool"
                    data-testid="kelana-refine-selected-btn"
                    onClick={() => props.onOpenKelanaEdit!({
                      scope: "object",
                      targetIds: [landmark.id],
                      action: "improve_observation",
                      prompt: `Ubah tantangan ${landmark.name} agar membutuhkan observasi fisik langsung di ruang publik aman.`,
                    })}
                  >
                    ✦ Sempurnakan dengan Kelana AI
                  </button>
                  {geography.landmarks.length > 1 && (
                    <button
                      type="button"
                      class="studio-tool"
                      data-testid="kelana-batch-edit-btn"
                      onClick={() => props.onOpenKelanaEdit!({
                        scope: "batch",
                        targetIds: geography.landmarks.map((item) => item.id),
                        action: "fix_trivia",
                        prompt: "Ubah semua soal hafalan jarak jauh menjadi observasi fisik di lokasi.",
                      })}
                    >
                      Edit batch ({geography.landmarks.length})
                    </button>
                  )}
                </div>
              )}

              {geography.landmarks.length === 0 ? (
                <div class="studio-rule-link">
                  <div>
                    <strong>Belum ada landmark</strong>
                    <p>Tambahkan landmark terlebih dahulu di tab Peta &amp; Lokasi untuk menyusun tantangannya.</p>
                  </div>
                  <button type="button" class="secondary" data-step="2">← Buka Peta &amp; Lokasi</button>
                </div>
              ) : (
                <div class="studio-content-workbench" data-has-editor="true">
                  <details class="rb-accordion studio-content-list" open data-studio-accordion="claim-team-challenges">
                    <summary>Daftar Landmark ({withChallengeCount}/{geography.landmarks.length} punya tantangan)</summary>
                    {geography.landmarks.length > 6 && (
                      <label class="rb-field">
                        <span>Cari landmark</span>
                        <input
                          type="search"
                          value={challengeSearch}
                          placeholder="Ketik nama landmark…"
                          onInput={(e) => setChallengeSearch(e.currentTarget.value)}
                        />
                      </label>
                    )}
                    <ul class="rb-list">
                      {filteredLandmarks.length === 0 ? (
                        <li>Tidak ada landmark yang cocok.</li>
                      ) : (
                        filteredLandmarks.map((item, idx) => {
                          const isCurrent = landmark?.id === item.id;
                          const lmChalErrors = pointErrors.challengeByLandmark.get(item.id);
                          const firstPrim = item.challenge?.steps[0]?.primitive;
                          const badgeLabel = item.challenge
                            ? `${item.challenge.steps.length} langkah${firstPrim ? ` · ${challengePrimitiveTileMeta(firstPrim).short}` : ""}`
                            : "Belum ada";
                          return (
                            <li
                              key={item.id}
                              class={`studio-compact-row${isCurrent ? " st-editing-row" : ""}${lmChalErrors ? " studio-compact-row-error" : ""}`}
                            >
                              <div class="studio-compact-row-copy">
                                <div>
                                  <strong>{item.name || `Landmark ${idx + 1}`}</strong>{" "}
                                  <span class={`rb-badge${item.challenge ? "" : " rb-badge-warn"}`}>{badgeLabel}</span>
                                  {lmChalErrors && <ErrorBadge count={lmChalErrors.length} summary={lmChalErrors.join(" • ")} />}
                                </div>
                                <small>
                                  {item.challenge
                                    ? `${Math.round(item.challenge.timeLimitMs / 1000)} dtk · Upaya ${item.challenge.effortMinutes} mnt`
                                    : "Tambahkan tantangan agar siap dimainkan."}
                                </small>
                              </div>
                              <div class="rb-actions studio-compact-row-actions">
                                <button
                                  type="button"
                                  class={isCurrent ? "primary" : "secondary"}
                                  aria-current={isCurrent ? "true" : undefined}
                                  onClick={() => select(item.id)}
                                >
                                  {isCurrent ? "Dipilih" : "Sunting"}
                                </button>
                              </div>
                            </li>
                          );
                        })
                      )}
                    </ul>
                  </details>

                  {landmark && (
                    <div
                      class="rb-card"
                      id="st-team-challenges"
                      tabIndex={-1}
                      data-testid="claim-team-challenge-composer"
                      data-ai-preview={props.highlightIds?.includes(landmark.id) ? "true" : undefined}
                    >
                      <div class="studio-composer-head">
                        <div>
                          <h4>{landmark.name || "Landmark"}</h4>
                          {landmark.district && <small>{landmark.district}</small>}
                        </div>
                        <button
                          type="button"
                          class="studio-tool"
                          onClick={() => props.onOpenStep?.(2, { kind: "landmark", id: landmark.id })}
                        >
                          Lihat di Peta →
                        </button>
                      </div>
                      {challenge ? (
                        <fieldset disabled={!editable} key={landmark.id} class="studio-inspector-fieldset" data-rule-path={challengePath}>
                          <TextField
                            label="Pengantar tantangan"
                            value={challenge.narrativeHook ?? ""}
                            multiline
                            placeholder="Cerita singkat atau konteks menarik saat tim tiba."
                            onValue={(narrativeHook) => updateChallenge({ ...challenge, narrativeHook: narrativeHook || undefined })}
                          />
                          <div class="rb-grid-2">
                            <NumberField
                              label="Batas waktu (detik)"
                              value={Math.round(challenge.timeLimitMs / 1000)}
                              min={1}
                              onValue={(seconds) => updateChallenge({ ...challenge, timeLimitMs: seconds * 1000 })}
                            />
                            <NumberField
                              label="Upaya (menit)"
                              value={challenge.effortMinutes}
                              min={3}
                              max={session.rewardPolicy === "extended-effort" ? 30 : 10}
                              hint={describeRewardTier(challenge.effortMinutes, session.rewardPolicy)}
                              onValue={(effortMinutes) => updateChallenge({ ...challenge, effortMinutes })}
                            />
                          </div>
                          <TextField
                            label="Penjelasan penemuan"
                            value={challenge.learningExplanation ?? ""}
                            multiline
                            placeholder="Fakta singkat yang muncul setelah tim menyelesaikan tantangan."
                            onValue={(learningExplanation) => updateChallenge({ ...challenge, learningExplanation: learningExplanation || undefined })}
                          />
                          <TextField
                            label="Alamat gambar (opsional)"
                            value={challenge.imageUrl ?? ""}
                            placeholder="https://... atau /assets/..."
                            onValue={(imageUrl) => updateChallenge({ ...challenge, imageUrl: imageUrl || undefined })}
                          />
                          {challenge.steps.map((value, index) => (
                            <fieldset class="studio-team-vertex" key={index}>
                              <legend>Langkah {index + 1}</legend>
                              <ChallengeStepFields
                                value={value}
                                editable={editable}
                                showAnswers={props.showAnswers}
                                onValue={(replacement) =>
                                  updateChallenge({
                                    ...challenge,
                                    steps: challenge.steps.map((item, i) => (i === index ? replacement : item)),
                                  })
                                }
                              />
                              {editable && (
                                <button
                                  type="button"
                                  class="studio-tool"
                                  disabled={challenge.steps.length <= 1}
                                  onClick={() =>
                                    updateChallenge({
                                      ...challenge,
                                      steps: challenge.steps.filter((_, i) => index !== i),
                                    })
                                  }
                                >
                                  Hapus langkah {index + 1}
                                </button>
                              )}
                            </fieldset>
                          ))}
                          {editable && (
                            <div class="rb-actions">
                              <button
                                type="button"
                                class="secondary"
                                onClick={() =>
                                  updateChallenge({
                                    ...challenge,
                                    steps: [...challenge.steps, newChallengeStep("observation_mcq")],
                                  })
                                }
                              >
                                + Tambah langkah
                              </button>
                              <button type="button" class="primary studio-save" data-action="save-claim-editor" disabled={props.saving}>
                                Simpan tantangan
                              </button>
                            </div>
                          )}
                        </fieldset>
                      ) : editable ? (
                        <button
                          type="button"
                          class="primary"
                          data-rule-path={challengePath}
                          onClick={() =>
                            updateChallenge({
                              timeLimitMs: 180_000,
                              effortMinutes: 3,
                              steps: [newChallengeStep("observation_mcq")],
                            })
                          }
                        >
                          Tambah tantangan
                        </button>
                      ) : (
                        <p data-rule-path={challengePath}>Belum ada tantangan.</p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {subTab === "deck" && (
            <section class="studio-rule-panel" data-testid="claim-team-deck-panel" aria-label="Kartu">
              <h4>Kartu</h4>
              <p>
                <small>
                  Total kartu: <strong>{totalDeckCards}</strong> · {activeDeckEntries.length} jenis · Claim the City memakai paket kartu seimbang bawaan.
                </small>
              </p>
              <div class="studio-preset-grid" role="group" aria-label="Pilih paket kartu">
                <button
                  type="button"
                  class="studio-preset-tile"
                  disabled={!editable}
                  aria-pressed={preset === "standard"}
                  onClick={() => updateRecord(props, (draft) => { draft.pack.session.tacticalDeckPreset = "standard"; })}
                >
                  <strong>Standar · 60 kartu</strong>
                  <small>22 jenis lengkap: Kutukan, Pertahanan, Power-up, dan Spionase.</small>
                </button>
                <button
                  type="button"
                  class="studio-preset-tile"
                  disabled={!editable}
                  aria-pressed={preset === "no-fog-or-shields"}
                  onClick={() => updateRecord(props, (draft) => { draft.pack.session.tacticalDeckPreset = "no-fog-or-shields"; })}
                >
                  <strong>Tanpa Fog atau Shield · 49 kartu</strong>
                  <small>19 jenis · Mengecualikan Fog (3×), Fragile Shield (2×), dan Shield (6×).</small>
                </button>
              </div>
              <label class="rb-field">
                <span>Paket kartu</span>
                <select
                  data-rule-path="session.tacticalDeckPreset"
                  value={preset}
                  disabled={!editable}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    updateRecord(props, (draft) => {
                      draft.pack.session.tacticalDeckPreset = value === "no-fog-or-shields" ? value : "standard";
                    });
                  }}
                >
                  <option value="standard">Standar · 60 kartu</option>
                  <option value="no-fog-or-shields">Tanpa Fog atau Shield · 49 kartu</option>
                </select>
              </label>

              <div class="studio-section-tabs studio-deck-filter" role="group" aria-label="Filter kategori kartu">
                <button type="button" aria-pressed={deckCategory === "all"} onClick={() => setDeckCategory("all")}>
                  Semua ({activeDeckEntries.length})
                </button>
                {(Object.keys(CARD_CATEGORY_META) as TeamCardCategory[]).map((cat) => {
                  const count = activeDeckEntries.filter((e) => e.category === cat).length;
                  return (
                    <button key={cat} type="button" aria-pressed={deckCategory === cat} onClick={() => setDeckCategory(cat)}>
                      {CARD_CATEGORY_META[cat].label} ({count})
                    </button>
                  );
                })}
              </div>

              <div class="st-card-stack studio-team-card-grid" data-testid="claim-team-card-list">
                {visibleDeckEntries.map((entry) => {
                  const meta = CARD_CATEGORY_META[entry.category];
                  const cardHtml = renderGameCardPreviewHtml({
                    variant: meta.variant,
                    categoryLabel: meta.tag,
                    title: entry.name,
                    subtitle: entry.effect,
                    copies: entry.copies,
                    chips: [
                      { label: meta.label, tone: meta.tone },
                      { label: `${entry.copies} salinan`, tone: "neutral" },
                    ],
                  });
                  return <div key={entry.cardType} dangerouslySetInnerHTML={{ __html: cardHtml }} />;
                })}
              </div>

              {preset === "no-fog-or-shields" && (
                <p class="studio-deck-excluded-note">
                  <small>Dikecualikan di paket ini: <strong>Fog (3×)</strong>, <strong>Fragile Shield (2×)</strong>, <strong>Shield (6×)</strong>.</small>
                </p>
              )}

              {editable && (
                <div class="studio-form-save-row">
                  <button type="button" class="primary studio-save" data-action="save-claim-editor" disabled={props.saving}>
                    Simpan paket kartu
                  </button>
                </div>
              )}
            </section>
          )}

          {props.statusMsg && <p class="studio-save-feedback" role="status">{props.statusMsg}</p>}
        </div>
      </div>
      <StageActions previous={2} next={4} editable={editable} saving={props.saving} />
    </div>
  );
}

export function ClaimTeamAuthoring(props: Props) {
  return <>
    <ClaimTeamMap {...props} />
    {props.step === 3 && <ClaimTeamRules {...props} />}
  </>;
}
