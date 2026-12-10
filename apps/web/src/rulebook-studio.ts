import { isClaimTeamRulebook, MAX_CLAIM_ZONE_VERTICES } from "@kelana-ria/contracts";
import { effect, signal as preactSignal } from "@preact/signals";
import { h, render as renderPreact } from "preact";
import {
  BOUNDARY_NUDGE_STEP,
  createBoundaryEdit,
  insertBoundaryVertexAfter,
  moveBoundaryVertex,
  redoBoundaryEdit,
  removeBoundaryVertex,
  roundCoord,
  undoBoundaryEdit,
  validateBoundaryPolygon,
  validBoundaryCoord,
} from "./studio-boundary-editor";
import type {
  StudioChatProposal,
  StudioChatResponse,
  StudioResolvedPinpoint,
  AuthAdminsReply,
  AuthMeReply,
  ClaimCardEffect,
  ClaimChallengePrimitive,
  ClaimRulebookPack,
  CommunityLedgerSummary,
  CommunityPayoutRequest,
  StudioCommunity,
  CurseClearCondition,
  GeoAttribution,
  GeoCoordinate,
  GeoSnapshot,
  HideSeekCardEffect,
  HideSeekQuestionFamily,
  HideSeekRegroupPolicy,
  HideSeekRepeatCostMode,
  MapConfig,
  RulebookFormat,
  RulebookValidationIssue,
  StudioPoiCandidate,
  StudioPointProvenance,
  StudioAiSuggestRequest,
  StudioAiSuggestResponse,
  StudioCreatorDashboard,
  StudioTemplateSummary,
} from "@kelana-ria/contracts";
import {
  fetchAuthMe,
  getCachedAuth,
  onAuthChange,
  openAuthModal,
  renderAccountChip,
} from "./auth-modal";
import { AccountChip } from "./ui/AccountChip";
import { escapeText } from "./escape-text";
import {
  renderAdminInspection,
  renderAdminReview,
  renderAdminReviewDialog,
  type AdminReviewRecord,
  type AdminReviewState,
  type AdminReviewPending,
} from "./studio-admin-review";
import {
  buildClaimCardFromForm,
  buildClaimChallengeFromForm,
  claimChallengeItems,
  CLAIM_CARD_MAX_COPIES,
  CLAIM_CARD_MIN_COPIES,
  renderClaimLiveCardPreview,
  renderClaimStep3,
  type ClaimStep3State,
} from "./studio-claim-builder";
import {
  parseStudioBundleJson,
  triggerStudioBundleDownload,
} from "./studio-json";
import {
  buildSeekCardFromForm,
  renderSeekLiveCardPreview,
  renderSeekStep3,
  SEEK_CARD_MAX_COPIES,
  SEEK_CARD_MIN_COPIES,
  type SeekStep3State,
} from "./studio-seek-builder";
import { formatHeroCardSvg, stepIconSvg, studioUiIconSvg } from "./studio-assets";
import { mountStudioPoiDrawer, studioPoiAlreadyAdded } from "./studio-poi-drawer";
import {
  evaluateClaimDryRunAnswer,
  evaluateSeekDryRunClue,
  renderInteractiveDryRunPanel,
  resolveValidationJump,
  type DryRunState,
} from "./studio-dry-run";
import {
  buildTransitOverlayPins,
  createNewLandmark,
  createNewPoi,
  createNewStation,
  createNewZone,
  ensureStep2Selection,
  pointInBoundary,
  renderStep2Bottom,
  renderStep2Layers,
  renderStep2RailList,
  renderStep2Top,
  renderStep2View,
  syncBoundaryTransitStationsInDraft,
  syncModeStationsInDraft,
  toggleCatalogStationInDraft,
  updateStationAttributes,
  approxMeters,
  formatStudioProximity,
  renderBuiltInTransitPanel,
  renderStudioSources,
  type JakartaTransitCatalog,
  type Step2State,
  type Step2Target,
  type Step2UndoEntry,
} from "./studio-step2-view";
import type {
  StudioMapEditorHandle,
  StudioMapMode,
  StudioTransitMode,
} from "./studio-map-editor";
import {
  isClaimStudioPack,
  isTeamDraft,
  type StudioLibraryRecord,
  type StudioEarningsRecord,
  type StudioPack,
  type StudioStep,
  type StudioTeamDraftRecord,
  type StudioVersionRecord,
} from "./studio-types";
import "./rulebook-seek-play.css";
import "./studio-entry.css";
import {
  changeZoneEdit, clearZoneEdits, openedZoneRing, readZoneEdit, studioZoneShapes, validZoneCoordinate, writeZoneEdit,
  zoneDraftAccountPrefix, zoneDraftStorageKey,
} from "./studio-zone-editor";
import "./studio-workspace.css";
import "./studio-field-analytics.css";
import "./studio-field-comparison.css";
import { signal as createSignal } from "@preact/signals";
import "./studio-ai-chat.css";
import "./studio-kelana-ai.css";
import {
  createKelanaSidebarState,
  StudioKelanaSidebar,
  type KelanaPrefillRequest,
  type KelanaSidebarState,
  type StudioCanvasSelection,
} from "./studio-ai-chat";
import { addAssistantPoint } from "./studio-chat-proposals";
import type { StudioKelanaAiWorkspace as StudioKelanaAiWorkspaceType } from "./studio-kelana-ai";
let loadedKelanaWorkspace: typeof StudioKelanaAiWorkspaceType | undefined;
import { kelanaApi } from "./studio-kelana-api";
import type {
  KelanaCreationSessionSummary,
  KelanaEditAction,
  KelanaOperationJumpTarget,
  KelanaReviewFinding,
} from "@kelana-ria/contracts";
import { renderStudioProvenance, studioDate, validFieldNote } from "./studio-field-evidence";
import { showStudioRuleErrors, studioRuleTarget } from "./studio-rule-errors";
import { mountPreact } from "./ui/mount";
import { ClaimStudioPlaytest } from "./claim/ClaimStudioPlaytest";
import { ClaimTeamAuthoring, type ClaimTeamFocusTarget } from "./studio-claim-team-authoring";
import { collectStudioPointErrors, formatStudioValidationMessage } from "./studio-point-errors";
import { mountSeekPlaytestSetup } from "./seek/SeekPlaytestSetup";
import { mountStudioCommunities, type CommunityEntryMode } from "./studio-communities";
import { mountStudioPayouts } from "./studio-payouts";

type StudioView = "home" | "ai-create" | "format" | "template" | "import" | "editor" | "review" | "community" | "payouts";
type StudioTemplate = StudioTemplateSummary;
type CloneFields = {
  templatePackId: string; packId: string; title: string; byline: string; priceIdr: string; communitySlug?: string;
};
type DraftValidation = { ok: boolean; errors: RulebookValidationIssue[]; warnings?: RulebookValidationIssue[] };
type ValidationFeedback = {
  state: "pending" | "passed" | "findings" | "failed";
  message: string;
};

const formatLabels = { "claim-the-city": "Claim the City", "hide-and-seek": "Hide & Seek" };

const SEEK_FAMILY_LABELS: Record<HideSeekQuestionFamily, string> = {
  radar: "Radar",
  thermometer: "Termometer",
  matching: "Cocokkan",
  measuring: "Bandingkan",
  tentacles: "Tempat Terdekat",
  photo: "Foto",
};

const AUTO_SAVE_FIELD_IDS = new Set([
  "ed-meta-title",
  "ed-meta-byline",
  "ed-meta-city",
  "ed-meta-price",
  "ed-meta-summary",
  "ed-claim-minp",
  "ed-claim-maxp",
  "ed-claim-team",
  "ed-claim-duration",
  "ed-claim-solo-locks",
  "ed-claim-solo-zones",
  "ed-claim-fail-policy",
  "ed-claim-cooldown",
  "ed-claim-hand",
  "ed-claim-reward-draw",
  "ed-cdeck-enabled",
  "ed-cdeck-maxc",
  "ed-seek-minp",
  "ed-seek-maxp",
  "ed-zone",
  "ed-head",
  "ed-search",
  "ed-regroup",
  "ed-regroup-policy",
  "ed-repeat-mode",
  "ed-hand",
  "ed-max-curses",
  "ed-fam-enabled",
  "ed-fam-draw",
  "ed-fam-keep",
]);

const STEP_META: { step: StudioStep; short: string; label: string }[] = [
  { step: 1, short: "1. Draf", label: "Draf & Info" },
  { step: 2, short: "2. Peta", label: "Peta & Lokasi" },
  { step: 3, short: "3. Aturan", label: "Aturan & Kartu" },
  { step: 4, short: "4. Validasi", label: "Validasi & Ajukan" },
];

const STATUS_LABELS: Record<string, string> = {
  draft: "Draf",
  "changes-requested": "Perlu Revisi",
  submitted: "Menunggu Tinjauan",
  published: "Terbit",
  paused: "Dijeda",
  archived: "Diarsipkan",
};

function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

function extractCommunityInviteHash(): string {
  const match = /^#invite=([A-Za-z0-9_-]{1,64})$/.exec(location.hash);
  if (!match) return "";
  const token = decodeURIComponent(match[1]);
  history.replaceState(null, "", `${location.pathname}${location.search}`);
  return token;
}

export function mountRulebookStudio(root: HTMLElement, onBack: () => void, mastSlot: HTMLElement): () => void {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const params = new URLSearchParams(location.search);
  let pendingCommunityInvite = extractCommunityInviteHash();
  let communityEntryIntent: { mode: CommunityEntryMode; slug?: string; tab?: "drafts" | "profile" | "members" | "finance" } | undefined;
  let preferredCommunitySlug = "";
  let homeOwnerFilter = "all";
  let format: RulebookFormat = params.get("format") === "hide-and-seek" ? "hide-and-seek" : "claim-the-city";
  const requestedView = params.get("studio");
  let kelanaSessionId: string | null = params.get("session");
  let kelanaSessions: KelanaCreationSessionSummary[] = [];
  const DESKTOP_AI_MIN_WIDTH = 1100;
  const AI_PREF_KEY = "kelana_ai_sidebar_pref_v1";
  const readAiPref = (): "open" | "closed" | null => {
    try {
      const val = sessionStorage.getItem(AI_PREF_KEY);
      return val === "open" || val === "closed" ? val : null;
    } catch {
      return null;
    }
  };
  const writeAiPref = (val: "open" | "closed") => {
    try {
      sessionStorage.setItem(AI_PREF_KEY, val);
    } catch {
      // Ignore storage restrictions.
    }
  };
  const assistantPrefill = createSignal<KelanaPrefillRequest | null>(null);
  const assistantRecordSignal = createSignal<StudioLibraryRecord | null>(null);
  const assistantEditableSignal = createSignal<boolean>(false);
  const assistantStepSignal = createSignal<StudioStep>(1);
  const assistantSelectionSignal = createSignal<StudioCanvasSelection | null>(null);
  let teamSelectedLandmarkId: string | null = null;
  let desktopAssistantOpen = true;
  let mobileAssistantExplicitOpen = false;
  let lastViewportWasDesktop = window.innerWidth >= DESKTOP_AI_MIN_WIDTH;
  let kelanaEditNonce = 0;
  let view: StudioView = requestedView === "ai-create" || requestedView === "format" || requestedView === "template" || requestedView === "import" ||
      requestedView === "editor" || requestedView === "review" || requestedView === "community" || requestedView === "payouts"
    ? requestedView
    : pendingCommunityInvite ? "community" : "home";
  let step: StudioStep = view === "editor" && params.get("step") === "4" ? 4 : 1;
  let teamDraftEdits: StudioTeamDraftRecord | undefined;
  let teamFocusLandmark: string | undefined;
  let teamFocusTarget: ClaimTeamFocusTarget | undefined;
  let teamFocusNonce = 0;
  let teamAssistantPinName: string | undefined;
  let cloneFields: CloneFields | undefined;
  let packIdManual = false;
  let deleteConfirm: { packId: string; version: number; title: string; dialog: HTMLDialogElement } | null = null;
  let archiveConfirm: { packId: string; version: number; title: string; dialog: HTMLDialogElement } | null = null;
  let jsonBuffer = "";
  let importCommunitySlug = "";
  let versions: StudioLibraryRecord[] = [];
  let templates: StudioTemplate[] = [];
  let earnings: StudioEarningsRecord[] = [];
  let communities: StudioCommunity[] = [];
  let communityEarnings: StudioEarningsRecord[] = [];
  let communityPayouts: CommunityPayoutRequest[] = [];
  let communityLedgers: CommunityLedgerSummary[] = [];
  let dashboard: StudioCreatorDashboard | undefined;
  let fieldPlaytests: { key: string; element: HTMLElement; unmount?: () => void } | undefined;
  let seekPlaytest: { key: string; element: HTMLElement; unmount?: () => void } | undefined;
  let isAdmin = false;
  let isOfficialManager = false;
  let createAsOfficial = false;
  let pendingOfficialLifecycle: {
    action: "publish" | "pause" | "resume";
    record: StudioLibraryRecord;
    dialog: HTMLDialogElement;
    trigger?: HTMLButtonElement;
  } | null = null;
  let reviewVersions: AdminReviewRecord[] = [];
  const review: AdminReviewState = {
    status: "submitted", format: "all", expanded: new Set(), manageOpen: false, busy: false, adminError: "",
  };
  let pendingReview: (AdminReviewPending & { record?: AdminReviewRecord; email?: string }) | undefined;
  let reviewDialog: HTMLDialogElement | undefined;
  let reviewTrigger: HTMLButtonElement | undefined;
  let selectedKey = view === "editor" ? `${params.get("draft") ?? ""}@${Number(params.get("version"))}` : "";
  let authState: AuthMeReply | null = getCachedAuth();
  let authRequired = false;
  let loading = true;
  let busy = false;
  let formDirty = false;
  let savingForm = false;
  let validationErrors: RulebookValidationIssue[] = [];
  let validationWarnings: RulebookValidationIssue[] = [];
  let saveFailed = false;
  let validationFeedback: ValidationFeedback | null = null;
  let dryRunSummary = "";
  let statusMsg = "";
  let errorMsg = "";
  let refreshSeq = 0;
  let studioMapHandle: StudioMapEditorHandle | undefined;
  let studioMapKey = "";
  let studioMapReq = 0;
  let poiDrawer: ReturnType<typeof mountStudioPoiDrawer> | undefined;
  let stopPoiPreview: (() => void) | undefined;
  let mapCfgPromise: Promise<MapConfig> | null = null;
  let savingMap = false;
  let mapEdits = new Map<string, Map<string, string>>();
  const mapEditsByDraft = new Map<string, typeof mapEdits>();
  const openAccordions = new Set<string>();
  const studioPanelUnmounts: (() => void)[] = [];
  const assistantDock = document.createElement("aside");
  assistantDock.id = "st-ai-dock";
  assistantDock.className = "studio-ai-dock";
  assistantDock.setAttribute("aria-label", "Panel samping Kelana AI");
  assistantDock.hidden = true;
  const assistantViewport = window.visualViewport;
  function syncAssistantViewport() {
    if (assistantViewport) {
      root.style.setProperty("--studio-ai-viewport", assistantViewport.height + "px");
      const inset = Math.max(0, window.innerHeight - assistantViewport.height - assistantViewport.offsetTop);
      root.style.setProperty("--studio-ai-inset", inset + "px");
    }
    const isDesktop = window.innerWidth >= DESKTOP_AI_MIN_WIDTH;
    if (isDesktop !== lastViewportWasDesktop) {
      lastViewportWasDesktop = isDesktop;
      if (assistant) {
        if (!isDesktop) mobileAssistantExplicitOpen = false;
        assistant.open.value = isDesktop ? desktopAssistantOpen : mobileAssistantExplicitOpen;
        layoutAssistant();
      }
    }
  }
  assistantViewport?.addEventListener("resize", syncAssistantViewport, { signal });
  assistantViewport?.addEventListener("scroll", syncAssistantViewport, { signal });
  window.addEventListener("resize", syncAssistantViewport, { signal });
  syncAssistantViewport();
  let assistant: KelanaSidebarState | undefined;
  let assistantKey = "";
  let zoneStorageKey = "";
  let stopAssistant: (() => void) | undefined;
  let leftRailWidth: number | null = null;
  let rightRailWidth: number | null = null;
  function syncSplitWidths(container: HTMLElement | null) {
    if (!container) return;
    if (leftRailWidth !== null) container.style.setProperty("--studio-left-w", `${leftRailWidth}px`);
    else container.style.removeProperty("--studio-left-w");
    if (rightRailWidth !== null) container.style.setProperty("--studio-right-w", `${rightRailWidth}px`);
    else container.style.removeProperty("--studio-right-w");
  }
  const step2: Step2State = {
    mapMode: "select",
    subTab: "primary",
    selected: null,
    mapFailed: false,
    lastClickedCoord: null,
    transitCatalog: null,
    transitStatus: "idle",
    transitPage: 0,
    enabledTransitModes: {
      mrt: true,
      lrt: true,
      krl: true,
      transjakarta: true,
    },
    excludedTransitIds: new Set<string>(),
    transitQuery: "",
    transitFilter: "all",
    drawer: null,
    pointQuery: "",
    pointPage: 0,
    zoneId: null,
    vertex: null,
    editingChallenges: false,
    inspectorCollapsed: false,
    leftRailCollapsed: false,
    saved: true,
    undoStack: [],
    locatingGps: false,
    gpsFeedback: "",
    gpsError: "",
  };
  const seekStep3: SeekStep3State = {
    subTab: "timers",
    family: "radar",
    cardPrimitive: "curse",
    curseClearType: "photo_challenge",
    editingQuestionIndex: null,
    editingQuestionDraft: null,
    editingCardIndex: null,
    editingCardDraft: null,
  };
  const claimStep3: ClaimStep3State = {
    subTab: "session",
    challengeTarget: "backup",
    challengePrimitive: "call_your_shot",
    cardPrimitive: "sabotage_curse",
    editingChallengeIndex: null,
    editingChallengeDraft: null,
    editingCardIndex: null,
    editingCardDraft: null,
  };
  const initialDryRun: DryRunState = {
    seekAnchorId: "",
    seekSeekerPosId: "start",
    seekClueKey: "",
    seekClueOutput: "",
    claimLandmarkId: "",
    claimVariantId: "",
    claimTimedDeadline: null,
    claimTestDone: false,
    claimTestOpen: false,
    claimShotTier: null,
    claimMultiStepIdx: 0,
    claimTestResult: "",
  };
  const dryRun = { ...initialDryRun };
  let dryClock: number | undefined;

  function updateDryClock() {
    const display = root.querySelector<HTMLElement>("[data-dry-claim-clock]");
    if (dryRun.claimTestDone || dryRun.claimTimedDeadline === null) {
      window.clearInterval(dryClock);
      return;
    }
    const seconds = Math.max(0, Math.ceil((dryRun.claimTimedDeadline - Date.now()) / 1000));
    if (display) display.textContent = `${seconds} detik`;
    if (!seconds) window.clearInterval(dryClock);
  }

  function resetClaimPreview(open: boolean) {
    window.clearInterval(dryClock);
    dryRun.claimTestOpen = open;
    dryRun.claimShotTier = null;
    dryRun.claimMultiStepIdx = 0;
    dryRun.claimTimedDeadline = null;
    dryRun.claimTestDone = false;
    dryRun.claimTestResult = "";
  }

  function resetStep3Editors() {
    seekStep3.editingQuestionIndex = null;
    seekStep3.editingQuestionDraft = null;
    seekStep3.editingCardIndex = null;
    seekStep3.editingCardDraft = null;
    claimStep3.editingChallengeIndex = null;
    claimStep3.editingChallengeDraft = null;
    claimStep3.editingCardIndex = null;
    claimStep3.editingCardDraft = null;
  }

  function go(next: StudioView, draft?: StudioLibraryRecord, message = "", errors: RulebookValidationIssue[] = [], firstStep: StudioStep = 1) {
    if (signal.aborted) return;
    refreshSeq++;
    if (next !== "review") closeReviewDialog();
    closeOfficialLifecycleDialog();
    if (next !== "format" && next !== "template" && next !== "import") {
      createAsOfficial = false;
      preferredCommunitySlug = "";
    }
    if (selectedKey) {
      if (mapEdits.size) mapEditsByDraft.set(selectedKey, mapEdits);
      else mapEditsByDraft.delete(selectedKey);
    }
    destroyPoiDrawer();
    destroyStep2Map();
    root.querySelector("#st-map-slot")?.replaceChildren();
    view = next;
    if (next === "home" || next === "review") loading = true;
    format = draft?.format ?? format;
    if (draft) versions = [draft, ...versions.filter(record => record.packId !== draft.packId || record.version !== draft.version)];
    selectedKey = draft ? `${draft.packId}@${draft.version}` : "";
    mapEdits = mapEditsByDraft.get(selectedKey) ?? new Map();
    step = firstStep;
    teamDraftEdits = undefined;
    teamFocusLandmark = undefined;
    teamFocusTarget = undefined;
    teamAssistantPinName = undefined;
    formDirty = false;
    savingForm = false;
    setValidationFeedback(null);
    resetStep3Editors();
    openAccordions.clear();
    step2.selected = null;
    if (draft && !isTeamDraft(draft) && isClaimStudioPack(draft.pack)) {
      claimStep3.challengeTarget = draft.pack.geography.landmarks[0]?.id ?? "backup";
    }
    step2.mapMode = "select";
    step2.subTab = "primary";
    step2.mapFailed = false;
    mapCfgPromise = null;
    step2.drawer = null;
    step2.inspectorCollapsed = false;
    step2.assistantPinName = undefined;
    step2.pointQuery = "";
    step2.transitQuery = "";
    step2.transitFilter = "all";
    step2.transitPage = 0;
    step2.pointPage = 0;
    step2.zoneId = null;
    zoneStorageKey = "";
    step2.zoneEdit = undefined;
    step2.boundaryEdit = undefined;
    step2.vertex = null;
    step2.editingChallenges = false;
    step2.saved = mapEdits.size === 0;
    step2.undoStack = [];
    step2.locatingGps = false;
    step2.gpsFeedback = "";
    step2.gpsError = "";
    Object.assign(dryRun, initialDryRun);
    dryRunSummary = "";
    cloneFields = undefined;
    packIdManual = false;
    closeDeleteDraftDialog();
    jsonBuffer = "";
    importCommunitySlug = next === "import"
      ? (createAsOfficial && hasOfficialAccess() ? "__official__" : preferredCommunitySlug)
      : "";
    validationErrors = errors;
    validationWarnings = [];
    saveFailed = false;
    errorMsg = "";
    statusMsg = message;
    const query = new URLSearchParams({ play: "rulebook-studio" });
    if (next !== "home") {
      query.set("studio", next);
      if (next === "ai-create") {
        if (kelanaSessionId) query.set("session", kelanaSessionId);
      } else {
        query.set("format", format);
      }
    }
    if (draft) {
      query.set("draft", draft.packId);
      query.set("version", String(draft.version));
      if (firstStep === 4) query.set("step", "4");
    }
    history.pushState(null, "", `/?${query}`);
    render();
    root.querySelector<HTMLElement>("#studio-page-heading")?.focus();
    if (loading) void refresh();
  }

  function slugifyPackTitle(title: string): string {
    const base = title
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36);
    const raw = base ? (base.startsWith("pack-") ? base : `pack-${base}`) : "pack-kreator";
    const used = new Set([...versions.map((v) => v.packId), ...templates.map((t) => t.packId)]);
    if (!used.has(raw)) return raw;
    for (let n = 2; n < 100; n++) {
      const candidate = `${raw}-${n}`;
      if (!used.has(candidate)) return candidate;
    }
    return `${raw}-${Date.now().toString(36).slice(-4)}`;
  }

  function formatPriceLabel(priceIdr: number): string {
    return Number.isFinite(priceIdr) && priceIdr > 0 ? `Rp ${Math.round(priceIdr).toLocaleString("id-ID")}` : "Gratis";
  }

  function editorSaveStatusInfo(): { state: "saving" | "dirty" | "saved" | "failed"; text: string } {
    if (savingForm || savingMap) return { state: "saving", text: "Menyimpan…" };
    if (saveFailed) return { state: "failed", text: "Penyimpanan gagal" };
    if (formDirty || !step2.saved || step2.zoneEdit || step2.boundaryEdit) return { state: "dirty", text: "Belum disimpan" };
    return { state: "saved", text: "Tersimpan ✓" };
  }

  function updateEditorSavePill() {
    if (signal.aborted) return;
    const pill = root.querySelector<HTMLElement>('[data-testid="studio-save-status"]');
    const info = editorSaveStatusInfo();
    if (pill) {
      if (pill.textContent !== info.text) pill.textContent = info.text;
      pill.dataset.saveState = info.state;
    }
    for (const saveBtn of root.querySelectorAll<HTMLButtonElement>('button[data-action="save-draft"]')) {
      saveBtn.disabled = savingForm || busy || Boolean(saveBtn.dataset.validateFrom && validationFeedback?.state === "pending");
    }
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="save-claim-editor"], [data-action="check-claim-editor"]')) {
      button.disabled = savingForm || busy || validationFeedback?.state === "pending";
    }
  }

  function validationZoneId(path: string) {
    const prefix = "snapshot.claimZonePolygons.";
    return path.startsWith(prefix) ? path.slice(prefix.length) : "";
  }

  function validationMessage(issue: RulebookValidationIssue, label: string, rec?: StudioLibraryRecord): string {
    return formatStudioValidationMessage(issue, label, rec);
  }

  function syncValidationFeedback() {
    const feedback = validationFeedback;
    const errors = validationErrors;
    const warnings = step === 4 ? validationWarnings : [];
    const state = feedback?.state ?? (errors.length ? "findings" : warnings.length ? "passed" : "");
    const message = feedback?.message ?? (errors.length ? `Ada ${errors.length} masalah yang perlu diperbaiki.` : warnings.length ? "Tidak ada temuan yang menghalangi pengajuan." : "");
    const announcement = root.querySelector("#st-validation-announcement");
    if (announcement && announcement.textContent !== (feedback?.message ?? "")) {
      announcement.textContent = feedback?.message ?? "";
    }
    const result = root.querySelector<HTMLElement>("[data-validation-feedback], [data-import-feedback]");
    if (!result) return;
    result.hidden = !state;
    result.dataset.state = state;
    result.querySelector("p")!.textContent = message;
    const selectedRec = currentLibraryRecord();
    const activeRecord = selectedRec && isTeamDraft(selectedRec) ? (teamDraftEdits ?? selectedRec) : selectedRec;
    const issueSlot = result.querySelector<HTMLElement>("[data-validation-issues]")!;
    issueSlot.innerHTML = errors.length ? `
      ${state === "failed" || state === "pending" ? "<p>Temuan dari pemeriksaan terakhir</p>" : ""}
      <ul id="st-validation-issues" class="studio-validation-issues" aria-label="Kesalahan validasi">
      ${errors.map(error => {
        if (view === "import") return `<li><div class="studio-validation-msg">${escapeText(error.path)}</div><small>${escapeText(error.message)}</small></li>`;
        const fieldVerification = /^(?:unverified-(?:osm|ai)|unedited-ai|unreviewed-challenge|osm-verification-note)/.test(error.code);
        const target = activeRecord && isTeamDraft(activeRecord) ? STEP_META[teamValidationStep(error.path) - 1]
          : resolveValidationJump(error.path, format, fieldVerification);
        const zone = validationZoneId(error.path) || (error.code === "empty-zone" ? /"([^"]+)"/.exec(error.message)?.[1] ?? "" : "");
        return `<li><div class="studio-validation-row">
          <div class="studio-validation-msg">${escapeText(validationMessage(error, target.label, activeRecord))}</div>
          <button type="button" class="secondary studio-validation-jump" data-jump-path="${escapeText(error.path)}" data-jump-zone="${escapeText(zone)}"
            ${fieldVerification ? "data-field-verification" : ""}>${escapeText(`Lompat & Perbaiki (${target.label})`)} →</button>
        </div>
        <details class="st-validation-detail"><summary>Detail teknis</summary><small>${escapeText(error.message)}</small></details></li>`;
      }).join("")}</ul>` : "";
    if (warnings.length) {
      issueSlot.insertAdjacentHTML("beforeend", `<details class="st-validation-detail studio-validation-warnings">
        <summary>Saran (${warnings.length})</summary>
        <ul class="studio-validation-issues">${warnings.map(warning => {
          const target = resolveValidationJump(warning.path, format);
          return `<li><div class="studio-validation-row"><span class="studio-validation-msg">${escapeText(validationMessage(warning, target.label, activeRecord))}</span>
            <button type="button" class="studio-tool studio-validation-jump" data-jump-path="${escapeText(warning.path)}">Lihat ${escapeText(target.label)} →</button></div>
            <details class="st-validation-detail"><summary>Detail teknis</summary><small>${escapeText(warning.message)}</small></details></li>`;
        }).join("")}</ul></details>`);
    }
  }

  function setValidationFeedback(feedback: ValidationFeedback | null) {
    validationFeedback = feedback;
    syncValidationFeedback();
    updateEditorSavePill();
    if (feedback) {
      requestAnimationFrame(() => {
        if (signal.aborted || validationFeedback !== feedback) return;
        const message = root.querySelector("[data-validation-feedback] p, [data-import-feedback] p");
        if (!message) return;
        const { top, bottom } = message.getBoundingClientRect();
        if (top < 0 || bottom > window.innerHeight) message.scrollIntoView({ block: "center" });
      });
    }
  }

  function syncOpenAccordions() {
    for (const details of root.querySelectorAll<HTMLDetailsElement>("details[data-studio-accordion]")) {
      const key = details.dataset.studioAccordion;
      if (!key) continue;
      if (details.open) openAccordions.add(key);
      else openAccordions.delete(key);
    }
  }

  function restoreOpenAccordions(container: ParentNode) {
    for (const details of container.querySelectorAll<HTMLDetailsElement>("details[data-studio-accordion]")) {
      const key = details.dataset.studioAccordion;
      if (key && openAccordions.has(key)) details.open = true;
    }
  }

  async function persistDraft(
    updatedPack: StudioLibraryRecord["pack"],
    updatedSnapshot: GeoSnapshot,
    successMessage?: string,
    savedMapKey?: string,
    onValidation?: (result: DraftValidation | undefined) => void,
  ): Promise<boolean> {
    const team = isClaimTeamRulebook(updatedPack);
    const mapSave = step === 2 && !team;
    saveFailed = false;
    if (mapSave && savingMap) return false;
    if (mapSave) {
      savingMap = true;
      updateMapSaveLabel();
    } else {
      savingForm = true;
      updateEditorSavePill();
      const record = team && currentLibraryRecord();
      const slot = root.querySelector<HTMLElement>("#st-claim-team-fields");
      if (slot && record && isTeamDraft(record)) renderTeamAuthoring(slot, record);
    }
    try {
      const res = await apiJson<{
        ok?: boolean;
        record?: StudioLibraryRecord;
        validation?: DraftValidation;
        error?: string;
      }>("/api/rulebooks", {
        type: "save-draft",
        pack: updatedPack,
        snapshot: updatedSnapshot,
        rehashSnapshot: true,
        ...(team && { intent: "studio-edit" }),
        ...(updatedPack.meta.isOfficial ? { isOfficial: true } : {}),
      });
      if (res.ok) {
        const saved = res.record;
        if (saved) versions = versions.map(record => record.packId === saved.packId && record.version === saved.version ? saved : record);
        if (savedMapKey) mapEdits.delete(savedMapKey);
        if (team) teamDraftEdits = undefined;
        step2.saved = mapEdits.size === 0;
        if (!mapSave) formDirty = false;
        errorMsg = "";
        if (res.validation || !onValidation) {
          validationErrors = res.validation?.errors ?? [];
          validationWarnings = res.validation?.warnings ?? [];
        }
        if (onValidation) {
          onValidation(res.validation);
        } else {
          validationFeedback = null;
          statusMsg = successMessage ?? (res.validation?.ok
            ? "Draf tersimpan dan lolos validator otomatis."
            : "Draf tersimpan.");
        }
        if (mapSave) savingMap = false;
        else savingForm = false;
        await refresh();
        return true;
      }
      saveFailed = true;
      if (!onValidation) errorMsg = "Perubahan belum tersimpan. Periksa draf, lalu coba simpan lagi.";
    } catch {
      saveFailed = true;
      if (!onValidation) errorMsg = "Perubahan belum tersimpan. Periksa koneksi, lalu coba lagi.";
    } finally {
      if (mapSave) savingMap = false;
      else savingForm = false;
      updateMapSaveLabel();
      updateEditorSavePill();
    }
    const fields = mapSave ? [] : [...root.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      "#st-editor-fields :is(input, select, textarea)[id]:enabled",
    )].map(field => [field.id, field instanceof HTMLInputElement && field.type === "checkbox" ? field.checked : field.value] as const);
    render();
    for (const [id, value] of fields) {
      const field = root.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`#${CSS.escape(id)}`);
      if (field instanceof HTMLInputElement && typeof value === "boolean") field.checked = value;
      if (field && typeof value === "string") field.value = value;
    }
    if (step === 1) updateStep1CatalogPreview();
    return false;
  }

  async function runAutomaticValidation(trigger: HTMLButtonElement) {
    const active = currentDraft();
    if (!active || !isEditable(active) || validationFeedback?.state === "pending") return;
    const restoreFocus = document.activeElement === trigger;
    const { pack, snapshot } = applyFormEdits(active);
    const pending: ValidationFeedback = { state: "pending", message: "Memeriksa draf…" };
    statusMsg = "";
    errorMsg = "";
    setValidationFeedback(pending);
    let report: DraftValidation | undefined;
    await persistDraft(pack, snapshot, undefined, undefined, result => { report = result; });
    if (signal.aborted || validationFeedback !== pending) return;
    if (!report) {
      setValidationFeedback({ state: "failed", message: "Draf belum bisa diperiksa. Coba lagi." });
    } else if (report.ok) {
      setValidationFeedback({ state: "passed", message: "Draf lolos validator otomatis." });
    } else {
      setValidationFeedback({ state: "findings", message: `Validator menemukan ${report.errors.length} masalah pada draf.` });
    }
    if (restoreFocus && document.activeElement === document.body) {
      root.querySelector<HTMLButtonElement>("[data-validate-from]")?.focus({ preventScroll: true });
    }
  }

  async function flushDirtyFormIfNeeded(): Promise<boolean> {
    if (!formDirty || view !== "editor") return true;
    if (savingForm) return false;
    const record = currentLibraryRecord();
    if (record && isTeamDraft(record)) {
      if (!canEditTeamDraft(record)) return false;
      const staged = teamDraftEdits ?? structuredClone(record);
      if (step === 1) {
        const meta = staged.pack.meta;
        const read = (key: string, previous: string) => root.querySelector<HTMLInputElement>(`#ed-meta-${key}`)?.value.trim() ?? previous;
        meta.title = read("title", meta.title);
        meta.byline = read("byline", meta.byline);
        meta.cityLabel = read("city", meta.cityLabel);
        meta.summary = read("summary", meta.summary);
        const difficulty = read("difficulty", meta.difficulty);
        if (difficulty === "starter" || difficulty === "standard" || difficulty === "expert") meta.difficulty = difficulty;
        const priceEl = root.querySelector<HTMLInputElement>("#ed-meta-price");
        if (record.isOfficial) {
          meta.priceIdr = 0;
        } else if (priceEl && !priceEl.readOnly) {
          meta.priceIdr = Number(priceEl.value || 0);
        }
      }
      return persistDraft(staged.pack, staged.snapshot);
    }
    const active = currentDraft();
    if (!active || !isEditable(active)) {
      formDirty = false;
      return true;
    }
    const { pack, snapshot } = applyFormEdits(active);
    return persistDraft(pack, snapshot);
  }

  function mapEditKey() {
    if (step2.subTab === "boundary") return `vertex:${step2.vertex ?? "new"}`;
    if (step2.subTab === "secondary" && format === "claim-the-city") return `zone:${step2.zoneId ?? "new"}`;
    return `${step2.selected?.kind}:${step2.selected?.id}`;
  }

  function updateMapSaveLabel() {
    if (signal.aborted) return;
    for (const fields of root.querySelectorAll<HTMLFieldSetElement>(
      "fieldset[data-point-fields], fieldset[data-challenge-fields]",
    )) {
      fields.disabled = savingMap;
    }
    const pendingDetail = root.querySelector<HTMLElement>("[data-map-edits-note]");
    if (pendingDetail) pendingDetail.hidden = !mapEdits.has(mapEditKey());
    const draft = currentDraft();
    if (draft) poiDrawer?.update(draft, savingMap);
    updateEditorSavePill();
  }

  function restoreMapFields() {
    for (const [id, value] of mapEdits.get(mapEditKey()) ?? []) {
      const field = root.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-point-fields] #${CSS.escape(id)}`);
      if (field instanceof HTMLInputElement && field.type === "checkbox") field.checked = value === "true";
      else if (field) field.value = value;
    }
    const proximity = mapEdits.get(mapEditKey())?.get("field-proximity");
    const badge = root.querySelector<HTMLElement>("[data-field-proximity]");
    if (badge && proximity !== undefined) {
      badge.hidden = false;
      badge.dataset.nearSite = String(Number(proximity) <= 100);
      badge.textContent = formatStudioProximity(Number(proximity));
    }
    updateMapSaveLabel();
  }

  function destroyStep2Map() {
    studioMapReq++;
    studioMapHandle?.destroy();
    studioMapHandle = undefined;
    studioMapKey = "";
  }

  function destroyPoiDrawer() {
    stopPoiPreview?.();
    stopPoiPreview = undefined;
    poiDrawer?.destroy();
    poiDrawer = undefined;
    studioMapHandle?.setPoiCandidates([], null);
  }

  function syncPoiDrawer(active: StudioVersionRecord) {
    const host = root.querySelector<HTMLElement>("#st-poi-drawer");
    if (!host) return;
    host.hidden = step2.drawer !== "osm-pois" || !isEditable(active);
    if (host.hidden) {
      studioMapHandle?.setPoiCandidates([], null);
      return;
    }
    if (!poiDrawer) {
      const drawer = mountStudioPoiDrawer(host, active, {
        search: request => apiJson("/api/rulebooks/studio/curate-pois", request),
        add: importStudioPoi,
        close: () => {
          step2.drawer = null;
          render();
          root.querySelector<HTMLButtonElement>('[data-map-drawer="osm-pois"]')?.focus({ preventScroll: true });
        },
      });
      poiDrawer = drawer;
      stopPoiPreview = effect(() => {
        const candidates = drawer.candidates.value;
        const selected = drawer.selected.value;
        const aiHasPins = Boolean(assistant?.open.peek() && assistant.previewPins.peek().length > 0);
        if (!host.hidden && !aiHasPins) studioMapHandle?.setPoiCandidates(candidates, selected);
      });
    }
    poiDrawer.update(active, savingMap);
    const aiHasPins = Boolean(assistant?.open.peek() && assistant.previewPins.peek().length > 0);
    if (!aiHasPins) studioMapHandle?.setPoiCandidates(poiDrawer.candidates.peek(), poiDrawer.selected.peek());
  }

  async function importStudioPoi(candidate: StudioPoiCandidate, attribution: GeoAttribution, zoneId?: string) {
    const active = currentDraft();
    if (signal.aborted || step !== 2 || savingMap || !active || !isEditable(active) ||
        !pointInBoundary(candidate, active.snapshot.boundaryPolygon) || studioPoiAlreadyAdded(active, candidate)) return false;

    const pack = structuredClone(active.pack);
    const snapshot = structuredClone(active.snapshot);
    const provenance = {
      source: candidate.source,
      osmId: candidate.osmId,
      fieldVerified: false,
      fieldVerificationNote: "",
    };
    let target: Step2Target;
    if (zoneId) {
      if (!isClaimStudioPack(pack) || !pack.geography.zones.some(zone => zone.id === zoneId)) return false;
      const landmark = {
        ...createNewLandmark(candidate, zoneId, pack.geography.landmarks.length),
        ...provenance,
        name: candidate.name,
        osmCategory: candidate.category,
        osmTags: candidate.tags,
        transitSummary: "",
        accessNotes: candidate.publicAccessHint ? "Periksa akses di lokasi." : "",
        publicHours: candidate.openingHours ?? "",
      };
      pack.geography.landmarks.push(landmark);
      target = { kind: "landmark", id: landmark.id };
    } else {
      const point = {
        ...createNewPoi(candidate, snapshot.pois.length),
        ...provenance,
        name: candidate.name,
        category: candidate.category,
        attributes: candidate.tags,
      };
      snapshot.pois.push(point);
      target = { kind: "poi", id: point.id };
    }
    if (!snapshot.attributions.some(entry => entry.source === attribution.source)) {
      snapshot.attributions.push(attribution);
    }
    const undoEntry = snapshotStep2Undo(active, "Impor POI");
    const ok = await persistStep2WithUndo(pack, snapshot, undoEntry, `${candidate.name} ditambahkan. Perlu cek lapangan.`);
    const latest = currentDraft();
    if (ok && !signal.aborted && view === "editor" && step === 2 &&
        latest?.packId === active.packId && latest.version === active.version) {
      step2.selected = target;
      step2.inspectorCollapsed = false;
      step2.subTab = target.kind === "landmark" ? "primary" : isClaimStudioPack(pack) ? "pois" : "secondary";
      step2.editingChallenges = false;
      openAccordions.delete("coord-inspector");
      render();
    }
    return ok;
  }

  function ensureTransitCatalog() {
    if (step2.transitStatus !== "idle") return;
    step2.transitStatus = "loading";
    void apiJson<JakartaTransitCatalog>("/api/transit/jakarta")
      .then(catalog => Array.isArray(catalog?.stations) ? catalog : null)
      .catch(() => null)
      .then(catalog => {
        if (signal.aborted) return;
        step2.transitCatalog = catalog;
        step2.transitStatus = catalog ? "ready" : "error";
        if (step === 2) render();
      });
  }

  const MAX_STEP2_UNDO = 10;

  function snapshotStep2Undo(active: StudioVersionRecord, label: string): Step2UndoEntry {
    const entry: Step2UndoEntry = {
      pack: structuredClone(active.pack),
      snapshot: structuredClone(active.snapshot),
      selected: step2.selected ? { ...step2.selected } : null,
      subTab: step2.subTab,
      zoneId: step2.zoneId,
      vertex: step2.vertex,
      label,
    };
    step2.undoStack.push(entry);
    return entry;
  }

  async function persistStep2WithUndo(
    pack: StudioPack,
    snap: GeoSnapshot,
    undoEntry: Step2UndoEntry,
    successMessage?: string,
    savedMapKey?: string,
  ): Promise<boolean> {
    const ok = await persistDraft(pack, snap, successMessage, savedMapKey);
    if (ok && step2.undoStack.length > MAX_STEP2_UNDO) {
      step2.undoStack.shift();
      render();
    } else if (!ok) {
      const idx = step2.undoStack.lastIndexOf(undoEntry);
      if (idx >= 0) {
        step2.undoStack.splice(idx, 1);
        render();
      }
    }
    return ok;
  }

  function fieldPoint(pack: StudioPack, snapshot: GeoSnapshot, target: Step2Target | null): (GeoCoordinate & StudioPointProvenance) | undefined {
    if (target?.kind === "landmark" && isClaimStudioPack(pack)) return pack.geography.landmarks.find(item => item.id === target.id);
    if (target?.kind === "poi") return snapshot.pois.find(item => item.id === target.id);
    if (target?.kind === "station") return snapshot.stations.find(item => item.id === target.id);
    return undefined;
  }

  function moveTargetCoordInDraft(
    pack: StudioPack,
    snap: GeoSnapshot,
    target: Step2Target,
    coord: GeoCoordinate,
  ): boolean {
    if (target.kind === "start") {
      snap.startPoint.latitude = coord.latitude;
      snap.startPoint.longitude = coord.longitude;
      return true;
    }
    const point = fieldPoint(pack, snap, target);
    if (point) {
      if (point.source === "osm-curated" && (point.latitude !== coord.latitude || point.longitude !== coord.longitude)) {
        delete point.gpsVerifiedProximityMeters;
        point.fieldVerified = false;
        point.fieldVerifiedAt = "";
      }
      point.latitude = coord.latitude;
      point.longitude = coord.longitude;
      return true;
    }
    return false;
  }

  function addPointAtCoordInDraft(
    pack: StudioPack,
    snap: GeoSnapshot,
    coord: GeoCoordinate,
    sourceLabel: string,
  ): string {
    if (step2.subTab === "pois" || (step2.subTab === "secondary" && !isClaimStudioPack(pack))) {
      const poi = createNewPoi(coord, snap.pois.length);
      snap.pois.push(poi);
      step2.selected = { kind: "poi", id: poi.id };
      return `POI ${poi.name} ditambahkan ${sourceLabel}.`;
    }
    if (isClaimStudioPack(pack)) {
      const emptyZone = pack.geography.zones.find(
        (z) => !pack.geography.landmarks.some((l) => l.zoneId === z.id),
      );
      const zoneId = emptyZone?.id ?? pack.geography.zones[0]?.id ?? "zone-1";
      const lm = createNewLandmark(coord, zoneId, pack.geography.landmarks.length);
      pack.geography.landmarks.push(lm);
      pack.challenges.landmarkChallenges[lm.id] = [
        {
          id: `chal-${lm.id}`,
          title: `Tantangan ${lm.name}`,
          verificationNotes: "Terverifikasi dari ruang publik.",
          reviewed: true,
          reviewedAt: new Date().toISOString().slice(0, 10),
          payload: {
            primitive: "photo_proof",
            prompt: `Ambil foto publik di ${lm.name}.`,
            verificationMode: "rival_or_timeout",
            autoApproveMs: 120_000,
          },
        },
      ];
      step2.selected = { kind: "landmark", id: lm.id };
      step2.subTab = "primary";
      claimStep3.challengeTarget = lm.id;
      return `Landmark ${lm.name} ditambahkan ${sourceLabel}.`;
    }
    const st = createNewStation(coord, snap.stations.length);
    snap.stations.push(st);
    step2.selected = { kind: "station", id: st.id };
    step2.subTab = "primary";
    return `Stasiun ${st.name} ditambahkan ${sourceLabel}.`;
  }

  function requestStudioGpsFix(): Promise<GeoCoordinate | null> {
    if (typeof navigator === "undefined" || !navigator.geolocation?.getCurrentPosition) {
      step2.locatingGps = false;
      step2.gpsFeedback = "";
      step2.gpsError = "GPS tidak tersedia di peramban ini.";
      render();
      return Promise.resolve(null);
    }
    step2.locatingGps = true;
    step2.gpsError = "";
    step2.gpsFeedback = "Mencari lokasi…";
    render();
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (signal.aborted) {
            resolve(null);
            return;
          }
          resolve({
            latitude: Number(pos.coords.latitude.toFixed(5)),
            longitude: Number(pos.coords.longitude.toFixed(5)),
          });
        },
        (err) => {
          if (signal.aborted) {
            resolve(null);
            return;
          }
          step2.locatingGps = false;
          step2.gpsFeedback = "";
          step2.gpsError =
            err.code === 1
              ? "Izin lokasi ditolak. Aktifkan izin lokasi di peramban untuk memakai GPS."
              : err.code === 3
                ? "Waktu pencarian GPS habis. Pastikan kamu di area terbuka lalu coba lagi."
                : "Lokasi GPS belum bisa ditemukan saat ini. Coba lagi beberapa saat.";
          render();
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 },
      );
    });
  }

  async function handleToggleTransitStation(stationId: string) {
    if (savingMap) return;
    const latest = currentDraft();
    if (!latest || !isEditable(latest)) return;
    const undoEntry = snapshotStep2Undo(latest, "Ubah stasiun transit");
    const pack = structuredClone(latest.pack);
    const snap = structuredClone(latest.snapshot);
    const toggled = toggleCatalogStationInDraft(pack, snap, step2, stationId);
    if (!toggled) {
      step2.undoStack.pop();
      return;
    }
    step2.gpsFeedback = "";
    step2.gpsError = "";
    await persistStep2WithUndo(
      pack,
      snap,
      undoEntry,
      `${toggled.name} ${toggled.included ? "diaktifkan ke" : "dikeluarkan dari"} draf.`,
    );
  }

  function handleStep2SelectTarget(target: Step2Target) {
    if (savingMap) return;
    const changed = step2.selected?.kind !== target.kind || step2.selected?.id !== target.id;
    step2.selected = target;
    step2.inspectorCollapsed = false;
    step2.editingChallenges = false;
    if (changed) openAccordions.delete("coord-inspector");
    if (target.kind === "landmark") claimStep3.challengeTarget = target.id;
    step2.subTab = target.kind === "start" ? "start" : target.kind === "poi" ? (format === "claim-the-city" ? "pois" : "secondary") : "primary";
    step2.drawer = null;
    render();
    root.querySelector<HTMLElement>("[data-studio-point-heading]")?.focus();
  }

  function handleStep2MoveTarget(target: Step2Target, coord: GeoCoordinate) {
    if (savingMap) return;
    const latest = currentDraft();
    if (!latest || !isEditable(latest)) return;
    const undoEntry = snapshotStep2Undo(latest, "Seret pin");
    const pack = structuredClone(latest.pack);
    const snap = structuredClone(latest.snapshot);
    if (!moveTargetCoordInDraft(pack, snap, target, coord)) {
      step2.undoStack.pop();
      return;
    }
    step2.selected = target;
    step2.gpsFeedback = "";
    step2.gpsError = "";
    void persistStep2WithUndo(
      pack,
      snap,
      undoEntry,
      `Titik dipindahkan ke (${coord.latitude}, ${coord.longitude}).`,
    );
  }

  function handleStep2MapClick(coord: GeoCoordinate) {
    if (savingMap) return;
    step2.lastClickedCoord = coord;
    if (step2.mapMode === "zone" && step2.subTab === "secondary" && step2.zoneEdit) {
      const edit = step2.zoneEdit;
      if (edit.tool === "append") changeZoneCoordinate(coord, true);
      else if (edit.tool === "move" && edit.vertex !== null) changeZoneCoordinate(coord);
      return;
    }
    const latest = currentDraft();
    if (!latest || !isEditable(latest) || step2.mapMode === "select") {
      render();
      return;
    }
    const pack = structuredClone(latest.pack);
    const snap = structuredClone(latest.snapshot);
    if (step2.mapMode === "boundary") {
      if (step2.boundaryEdit) {
        const afterIndex = step2.boundaryEdit.vertex ?? Math.max(0, step2.boundaryEdit.points.length - 1);
        if (insertBoundaryVertexAfter(step2.boundaryEdit, afterIndex, coord)) {
          step2.vertex = step2.boundaryEdit.vertex;
          step2.gpsFeedback = `Sudut batas ditambahkan (${coord.latitude}, ${coord.longitude}).`;
          step2.gpsError = "";
          renderBoundaryEdit();
        }
        return;
      }
      const undoEntry = snapshotStep2Undo(latest, "Tambah sudut batas");
      snap.boundaryPolygon.push(coord);
      syncBoundaryTransitStationsInDraft(pack, snap, step2);
      step2.gpsFeedback = "";
      step2.gpsError = "";
      void persistStep2WithUndo(pack, snap, undoEntry, `Sudut batas ditambahkan (${coord.latitude}, ${coord.longitude}).`);
      return;
    }
    if (step2.mapMode === "add") {
      const undoEntry = snapshotStep2Undo(latest, "Tambah titik di peta");
      const name = step2.assistantPinName;
      if (name && !pointInBoundary(coord, snap.boundaryPolygon)) {
        step2.undoStack.pop();
        step2.gpsError = "Pilih titik di dalam batas permainan.";
        render();
        return;
      }
      let msg: string;
      if (name) {
        step2.selected = addAssistantPoint(pack, snap, isClaimStudioPack(pack) ? "landmark" : "poi", coord, name);
        msg = `${name} ditambahkan dari peta.`;
      } else {
        msg = addPointAtCoordInDraft(pack, snap, coord, "di peta");
      }
      step2.gpsFeedback = "";
      step2.gpsError = "";
      void persistStep2WithUndo(pack, snap, undoEntry, msg).then(saved => {
        if (saved && name && step2.assistantPinName === name) {
          step2.mapMode = "select";
          step2.assistantPinName = undefined;
          render();
        }
      });
      return;
    }
    if (step2.mapMode === "move" && step2.selected) {
      const undoEntry = snapshotStep2Undo(latest, "Pindah titik");
      if (!moveTargetCoordInDraft(pack, snap, step2.selected, coord)) {
        step2.undoStack.pop();
        return;
      }
      step2.gpsFeedback = "";
      step2.gpsError = "";
      void persistStep2WithUndo(pack, snap, undoEntry, `Titik dipindahkan ke (${coord.latitude}, ${coord.longitude}).`);
    }
  }

  async function mountStep2Map(host: HTMLElement, active: StudioVersionRecord, draftKey: string) {
    const reqId = ++studioMapReq;
    studioMapKey = draftKey;
    ensureTransitCatalog();
    function mapFailed() {
      if (reqId !== studioMapReq) return;
      step2.mapFailed = true;
      step2.inspectorCollapsed = false;
      if (step2.drawer !== "osm-pois") step2.drawer = "points";
      destroyStep2Map();
      studioMapKey = draftKey;
      if (step === 2) render();
    }
    try {
      if (!mapCfgPromise) mapCfgPromise = apiJson<MapConfig>("/api/map/config");
      const [{ mountStudioMapEditor }, cfg] = await Promise.all([
        import("./studio-map-editor"),
        mapCfgPromise,
      ]);
      if (reqId !== studioMapReq || !host.isConnected) return;
      const latest = currentDraft() ?? active;
      const selected = ensureStep2Selection(latest, step2);
      const initialErrors = collectStudioPointErrors(latest, validationErrors, step2.boundaryEdit?.points);
      const handle = mountStudioMapEditor({
        container: host,
        config: cfg,
        record: latest,
        mode: step2.mapMode,
        editable: isEditable(latest),
        selectedTarget: selected,
        transitStations: buildTransitOverlayPins(latest, step2),
        errorBadges: initialErrors.byKey,
        ...zoneMapOptions(),
        ...boundaryMapOptions(),
        onToggleTransitStation: (stationId) => {
          void handleToggleTransitStation(stationId);
        },
        onSelectTarget: handleStep2SelectTarget,
        onMoveTarget: handleStep2MoveTarget,
        onMapClick: handleStep2MapClick,
        onSelectPoiCandidate: id => {
          if (assistant?.open.peek() && assistant.previewPins.peek().some(pin => pin.osmId === id)) {
            focusField(`[data-op-id="${CSS.escape(id)}"] summary`, "#st-ai-heading");
          } else {
            poiDrawer?.focusCandidate(id);
          }
        },
        onError: mapFailed,
      });
      if (reqId !== studioMapReq) {
        handle.destroy();
        return;
      }
      studioMapHandle = handle;
      updateAssistantPins();
    } catch {
      mapFailed();
    }
  }

  function openStudioAuthModal() {
    openAuthModal({
      reason: "Masuk dengan email untuk menyimpan draf, publikasi, dan pendapatan kreator.",
    });
  }

  function openStudioAccount(action: string) {
    if (busy || savingMap || savingForm) return;
    if (action === "open-account" && authState?.authenticated) {
      openAuthModal({ mode: "account" });
    } else {
      openStudioAuthModal();
    }
  }

  function clearStagedMapEdits() {
    const account = authState?.user?.userId;
    if (account) clearZoneEdits(zoneDraftAccountPrefix(account));
    zoneStorageKey = "";
    step2.zoneEdit = undefined;
    step2.boundaryEdit = undefined;
    destroyAssistant();
    mapEdits.clear();
    mapEditsByDraft.clear();
    step2.saved = true;
    teamDraftEdits = undefined;
    teamFocusLandmark = undefined;
    teamFocusTarget = undefined;
    teamAssistantPinName = undefined;
  }

  function handleStudioAuthRequired() {
    closeDeleteDraftDialog();
    closeArchiveVersionDialog();
    closeOfficialLifecycleDialog();
    destroySeekPlaytest();
    clearStagedMapEdits();
    importCommunitySlug = "";
    createAsOfficial = false;
    preferredCommunitySlug = "";
    communityEntryIntent = undefined;
    homeOwnerFilter = "all";
    refreshSeq++;
    authRequired = true;
    authState = {
      authenticated: false,
      user: null,
      allowSandboxOtp: Boolean(authState?.allowSandboxOtp),
    };
    versions = [];
    kelanaSessions = [];
    assistantRecordSignal.value = null;
    assistantSelectionSignal.value = null;
    teamSelectedLandmarkId = null;
    earnings = [];
    communities = [];
    communityEarnings = [];
    communityPayouts = [];
    communityLedgers = [];
    dashboard = undefined;
    clearReview();
    isAdmin = false;
    isOfficialManager = false;
    errorMsg = "";
    loading = false;
    render();
  }

  async function apiJson<T>(path: string, body?: unknown): Promise<T> {
    const headers = new Headers();
    if (body !== undefined) headers.set("content-type", "application/json");
    const res = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const parsed = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status === 401 && !parsed.error) {
      parsed.error = "auth-required";
    }
    return parsed as T;
  }

  async function refresh() {
    const seq = ++refreshSeq;
    try {
      if (view === "review") {
        const data = await apiJson<{ versions?: AdminReviewRecord[]; error?: string }>("/api/rulebooks?role=reviewer");
        if (seq !== refreshSeq || signal.aborted) return;
        if (data.error === "auth-required") {
          handleStudioAuthRequired();
          return;
        }
        if (data.error) {
          clearReview();
          if (data.error === "admin-only") isAdmin = false;
          else errorMsg = "Antrean tinjauan belum bisa dibuka.";
        } else {
          authRequired = false;
          isAdmin = true;
          reviewVersions = data.versions ?? [];
        }
      } else {
        const data = await apiJson<{
          versions?: StudioLibraryRecord[];
          earnings?: StudioEarningsRecord[];
          communities?: StudioCommunity[];
          communityEarnings?: StudioEarningsRecord[];
          communityPayouts?: CommunityPayoutRequest[];
          communityLedgers?: CommunityLedgerSummary[];
          listings?: StudioTemplate[];
          templates?: StudioTemplate[];
          dashboard?: StudioCreatorDashboard;
          isAdmin?: boolean;
          isOfficialManager?: boolean;
          error?: string;
        }>(
          "/api/rulebooks?role=writer",
        );
        if (seq !== refreshSeq || signal.aborted) return;
        if (data.error === "auth-required") {
          handleStudioAuthRequired();
          return;
        }
        authRequired = false;
        versions = data.versions ?? [];
        earnings = data.earnings ?? [];
        communities = data.communities ?? [];
        communityEarnings = data.communityEarnings ?? [];
        communityPayouts = data.communityPayouts ?? [];
        communityLedgers = data.communityLedgers ?? [];
        dashboard = data.dashboard;
        if (Array.isArray(data.templates) && data.templates.length > 0) {
          templates = data.templates;
        } else {
          const official = (data.listings ?? []).filter(item => item.isOfficial);
          templates = official.filter((item, i) => official.findIndex(template => template.packId === item.packId) === i);
        }
        isAdmin = Boolean(data.isAdmin);
        isOfficialManager = Boolean(data.isOfficialManager);
        if (view === "home") {
          void kelanaApi.listSessions().then((res) => {
            if (seq !== refreshSeq || signal.aborted) return;
            kelanaSessions = res.sessions;
            if (view === "home") render();
          }).catch(() => {});
        }
      }
    } catch {
      if (seq !== refreshSeq || signal.aborted) return;
      errorMsg = "Studio belum bisa dibuka. Periksa koneksi, lalu coba lagi.";
    }
    loading = false;
    render();
  }

  function currentLibraryRecord() {
    return versions.find(v => v.format === format && `${v.packId}@${v.version}` === selectedKey);
  }

  function currentDraft(): StudioVersionRecord | undefined {
    const record = currentLibraryRecord();
    return record && !isTeamDraft(record) ? record : undefined;
  }

  function isEditable(rec: StudioLibraryRecord): boolean {
    return rec.status === "draft" || rec.status === "changes-requested";
  }

  function draftCommunity(record: StudioLibraryRecord) {
    return communities.find(community => community.slug === record.communitySlug);
  }

  function hasOfficialAccess(): boolean {
    return isOfficialManager && Boolean(authState?.user?.isOfficialManager);
  }

  function isVirtualOfficialBundle(record: StudioLibraryRecord): boolean {
    return Boolean(record.isOfficial && record.reviewNote?.startsWith("official-bundle:"));
  }

  function canManageDraft(record: StudioLibraryRecord): boolean {
    if (record.isOfficial) return hasOfficialAccess();
    return !record.communitySlug || draftCommunity(record)?.role === "owner";
  }

  function canEditTeamDraft(record: StudioTeamDraftRecord): boolean {
    if (!isEditable(record)) return false;
    if (record.isOfficial) return hasOfficialAccess();
    const role = draftCommunity(record)?.role;
    return !record.communitySlug || role === "owner" || role === "editor";
  }

  function canTestTeamDraft(record: StudioTeamDraftRecord): boolean {
    return record.isOfficial ? hasOfficialAccess() || isEditable(record) : isEditable(record) && canManageDraft(record);
  }

  function teamValidationStep(path: string): StudioStep {
    if (path.startsWith("meta")) return 1;
    if (path.startsWith("session") || path === "geography" || path === "geography.checkInRadiusMeters" || /\.challenge\b/.test(path)) return 3;
    return 2;
  }

  function isStepDone(stepNum: StudioStep, rec: StudioLibraryRecord | undefined): boolean {
    if (!rec) return false;
    if (stepNum === 1) return true;
    if (isTeamDraft(rec)) {
      if (stepNum === 2) return Boolean(rec.snapshot.startPoint.id && rec.snapshot.boundaryPolygon.length >= 3 && rec.pack.geography.landmarks.length);
      if (stepNum === 3) return rec.pack.geography.landmarks.length > 0 && rec.pack.geography.landmarks.every(place => place.challenge?.steps.length);
      return validationFeedback?.state === "passed" || rec.status === "published" || rec.status === "paused" || rec.status === "archived";
    }
    if (stepNum === 2) {
      return rec.snapshot.boundaryPolygon.length >= 3 && (isClaimStudioPack(rec.pack)
        ? rec.pack.geography.landmarks.length > 0 : rec.snapshot.stations.length > 0);
    }
    if (stepNum === 3) {
      return isClaimStudioPack(rec.pack)
        ? Object.keys(rec.pack.challenges.landmarkChallenges).length > 0
        : rec.pack.deck.cards.length > 0;
    }
    return validationFeedback?.state === "passed" || rec.status === "submitted" || rec.status === "published" || rec.status === "paused" || rec.status === "archived";
  }

  function renderStepper(active: StudioLibraryRecord): string {
    const findings = new Set(validationErrors.map(issue => isTeamDraft(active)
      ? teamValidationStep(issue.path) : resolveValidationJump(issue.path, format).step));
    return `<nav class="rb-stepper studio-workspace-steps" aria-label="Tahap penyusunan paket">
      ${STEP_META.map(({ step: number, short, label }) => {
        const current = step === number;
        const state = findings.has(number) ? "Perlu perhatian" : isStepDone(number, active) ? "Terisi" : "";
        return `<button type="button" class="rb-step-btn ${current ? "rb-step-active" : ""}" data-step="${number}"
          ${current ? 'aria-current="step"' : ""} title="${escapeText(label)}">
          ${stepIconSvg(number)}
          <span class="studio-step-text"><span class="studio-step-short">${escapeText(short)}</span><span class="studio-step-full">${escapeText(label)}</span>
          ${state ? `<small>${state}</small>` : ""}</span>
          ${state ? `<span class="studio-step-indicator" aria-hidden="true" data-finding="${findings.has(number)}">${findings.has(number) ? "!" : "✓"}</span>` : ""}
        </button>`;
      }).join("")}
    </nav>`;
  }

  function renderCloneCard(officialTemplates: StudioTemplate[]): string {
    if (officialTemplates.length === 0) {
      if (loading) {
        return `<div class="rb-card" data-testid="clone-template-card"><h3>Mulai dari Templat Resmi</h3><p role="status">Memuat templat resmi…</p></div>`;
      }
      if (format === "claim-the-city") {
        return `<div class="rb-card" data-testid="clone-template-card">
          <h3>Mulai Draf Tim Claim the City</h3>
          <p>Belum ada templat resmi Claim the City yang diterbitkan. Impor bundel JSON tim untuk membuat atau memeriksa draf privat.</p>
          <div class="rb-actions">
            <button type="button" class="primary" data-studio-view="import">Impor Bundel JSON</button>
          </div>
        </div>`;
      }
      return `<div class="rb-card" data-testid="clone-template-card"><h3>Mulai dari Templat Resmi</h3><p role="status">Belum ada templat resmi untuk format ini.</p></div>`;
    }
    const defaultTitle =
      format === "claim-the-city" ? "Blok M Demo" : "Senopati Seek";
    const defaultByline = authState?.user?.displayName?.trim() || "Kreator Kelana";
    const defaultPackId = slugifyPackTitle(defaultTitle);
    const defaultOfficial = createAsOfficial && hasOfficialAccess();
    const ownedCommunities = communities.filter(community => community.role === "owner");
    const preferredCommunity = !defaultOfficial && preferredCommunitySlug
      ? ownedCommunities.find(community => community.slug === preferredCommunitySlug)
      : undefined;
    const fields: CloneFields = cloneFields ?? {
      templatePackId: officialTemplates[0]?.packId ?? "",
      packId: defaultPackId,
      title: defaultTitle,
      byline: defaultOfficial ? "Kelana Ria" : (preferredCommunity?.name ?? defaultByline),
      priceIdr: defaultOfficial ? "0" : format === "claim-the-city" ? "35000" : preferredCommunity ? "0" : "30000",
      communitySlug: defaultOfficial ? "__official__" : preferredCommunity?.slug,
    };
    const activeTemplateId = officialTemplates.some(t => t.packId === fields.templatePackId)
      ? fields.templatePackId
      : (officialTemplates[0]?.packId ?? "");
    const activeTemplate = officialTemplates.find(t => t.packId === activeTemplateId);
    const showOwnerSelect = ownedCommunities.length > 0 || hasOfficialAccess();
    const isOfficialSelection = hasOfficialAccess() && fields.communitySlug === "__official__";
    const priceLocked = isOfficialSelection;
    return `<div class="rb-card" data-testid="clone-template-card">
      <h3>Mulai dari Templat</h3>
      ${showOwnerSelect ? `<label class="rb-field"><span>Pemilik draf</span>
        <select id="st-community"><option value="">Pribadi</option>
          ${hasOfficialAccess() ? `<option value="__official__" ${isOfficialSelection ? "selected" : ""}>Edisi Resmi (Gratis · Rp0)</option>` : ""}
          ${ownedCommunities.map(community => `<option value="${escapeText(community.slug)}" ${fields.communitySlug === community.slug ? "selected" : ""}>${escapeText(community.name)}</option>`).join("")}
        </select>
      </label>` : ""}
      <div class="rb-grid-2">
        <label class="rb-field"><span>Templat Edisi</span>
          <select id="st-template">
            ${officialTemplates.map(t => `<option value="${escapeText(t.packId)}" ${activeTemplateId === t.packId ? "selected" : ""}>${escapeText(t.title)}</option>`).join("")}
          </select>
          <small id="st-template-help">${escapeText(activeTemplate?.description ?? "")}</small>
        </label>
        <label class="rb-field"><span>Judul Paket</span><input id="st-title" value="${escapeText(fields.title)}"></label>
        <label class="rb-field"><span>Nama Kreator</span><input id="st-byline" value="${escapeText(fields.byline)}"></label>
        <label class="rb-field"><span>Harga Paket (IDR)</span><input id="st-price" type="number" value="${escapeText(fields.priceIdr)}" min="0" step="1000" ${priceLocked ? "readonly" : ""}><small id="st-price-help">${isOfficialSelection ? "Edisi resmi selalu gratis (Rp0)." : fields.communitySlug ? "Setelah terbit, edisi komunitas bisa gratis (Rp0) atau dijual sekali beli (kredit 85% masuk saldo komunitas)." : "Setelah terbit, paket bisa dijual sekali beli di katalog."}</small></label>
      </div>
      <details class="rb-accordion studio-slug-accordion" data-testid="pack-id-advanced">
        <summary>ID Paket (Lanjutan) · <code data-testid="slug-preview">${escapeText(fields.packId)}</code></summary>
        <div class="studio-coord-body">
          <label class="rb-field"><span>ID Paket Baru</span><input id="st-pack-id" value="${escapeText(fields.packId)}"><small>Otomatis dibuat dari judul paket. Ubah bila perlu ID khusus.</small></label>
        </div>
      </details>
      <div class="rb-actions">
        <button type="button" class="primary" data-action="clone" ${busy ? "disabled" : ""}>Buat draf</button>
      </div>
    </div>`;
  }

  function renderStep1(active: StudioLibraryRecord): string {
    const team = isTeamDraft(active);
    const editable = team ? canEditTeamDraft(active) : isEditable(active);
    const disabled = editable ? "" : "disabled";
    const nextVersion = Math.max(...versions.filter(record => record.packId === active.packId).map(record => record.version)) + 1;
    const shapeBadge = active.format === "claim-the-city" ? "◆ Claim the City" : "◎ Hide & Seek";
    return `<div class="studio-step-frame">
      <div class="studio-step-scroll">
        ${active.status === "changes-requested" && active.reviewNote
          ? `<div class="rb-banner-warn" role="alert" data-testid="revision-note-banner"><strong>Catatan Peninjau</strong><p>${escapeText(active.reviewNote)}</p></div>` : ""}
        <section class="rb-card studio-identity">
          <div class="studio-identity-form">
          <h4>Identitas paket</h4>
          ${editable ? "" : canManageDraft(active) ? `<p>Versi ini terkunci. Buat versi berikutnya untuk melanjutkan penyuntingan.</p>
            <button type="button" class="primary" data-action="clone-next-version" ${busy ? "disabled" : ""}>Buat Versi Berikutnya (v${nextVersion})</button>` : "<p>Versi ini terkunci. Pemilik komunitas dapat membuat versi berikutnya.</p>"}
          <div class="rb-grid-2">
            <label class="rb-field"><span>Judul Paket</span><input id="ed-meta-title" value="${escapeText(active.pack.meta.title)}" ${disabled}></label>
            <label class="rb-field"><span>Nama Kreator</span><input id="ed-meta-byline" value="${escapeText(active.pack.meta.byline)}" ${disabled}></label>
            <label class="rb-field"><span>Kota / Wilayah</span><input id="ed-meta-city" value="${escapeText(active.pack.meta.cityLabel)}" ${disabled}></label>
            ${team ? `<label class="rb-field"><span>Tingkat kesulitan</span><select id="ed-meta-difficulty" ${disabled}>
              ${[["starter", "Pemula"], ["standard", "Standar"], ["expert", "Ahli"]].map(([value, label]) =>
                `<option value="${value}" ${active.pack.meta.difficulty === value ? "selected" : ""}>${label}</option>`).join("")}
            </select></label>` : ""}
            <div class="rb-field studio-price-field">
              <label for="ed-meta-price"><span>Harga Paket (IDR)</span></label>
              <input id="ed-meta-price" type="number" min="0" step="1000" value="${active.isOfficial ? 0 : active.pack.meta.priceIdr}" ${disabled} ${active.isOfficial ? 'readonly aria-describedby="studio-official-price"' : active.communitySlug && !canManageDraft(active) ? 'readonly aria-describedby="studio-community-price"' : ""}>
              ${active.isOfficial ? '<small id="studio-official-price">Edisi resmi selalu gratis (Rp0).</small>' : active.communitySlug && !canManageDraft(active) ? '<small id="studio-community-price">Hanya pemilik komunitas yang dapat mengubah harga paket.</small>' : `<button type="button" class="studio-help-chip" popovertarget="st-price-popover">${studioUiIconSvg("info")}Panduan harga paket</button><div id="st-price-popover" popover="auto" class="studio-popover"><div class="studio-popover-head"><strong>Info harga</strong><button type="button" class="studio-tool studio-popover-close" popovertarget="st-price-popover" popovertargetaction="hide" aria-label="Tutup panduan harga">×</button></div><p>${active.communitySlug ? "Setelah terbit, edisi komunitas dapat gratis (Rp0) atau dijual sekali beli. Kredit 85% masuk saldo komunitas untuk dicairkan pemilik." : "Setelah terbit, paket bisa dijual sekali beli di katalog."}</p></div>`}
            </div>
          </div>
          <label class="rb-field"><span>Ringkasan Paket</span><textarea id="ed-meta-summary" rows="3" ${disabled}>
${escapeText(active.pack.meta.summary ?? "")}</textarea></label>
          ${editable ? `<div class="studio-form-save-row"><button type="button" class="secondary" data-action="${team ? "save-claim-editor" : "save-draft"}" ${savingForm || busy ? "disabled" : ""}>Simpan</button></div>` : ""}
          </div>
          <section class="studio-catalog-preview" data-testid="step1-catalog-preview" aria-label="Pratinjau Kartu Katalog">
            <div class="studio-preview-eyebrow">Pratinjau Kartu Katalog</div>
            <article class="studio-preview-card">
              <div class="studio-preview-art">${formatHeroCardSvg(active.format)}</div>
              <div class="studio-preview-body">
                <div class="studio-preview-top">
                  <span class="rb-badge">${shapeBadge}</span>
                  <span class="rb-badge studio-preview-price" data-preview-field="price">${escapeText(formatPriceLabel(active.pack.meta.priceIdr))}</span>
                </div>
                <strong class="studio-preview-title" data-preview-field="title">${escapeText(active.pack.meta.title)}</strong>
                <p class="studio-preview-meta">
                  <span data-preview-field="city">${escapeText(active.pack.meta.cityLabel)}</span> · oleh <span data-preview-field="byline">${escapeText(active.pack.meta.byline)}</span>
                </p>
                <p class="studio-preview-summary" data-preview-field="summary">${escapeText(active.pack.meta.summary || "Ringkasan singkat paket permainanmu.")}</p>
              </div>
            </article>
          </section>
        </section>
      </div>
      <div class="studio-stage-actions">
        <button type="button" class="primary" data-step="2">Peta &amp; Lokasi →</button>
      </div>
    </div>`;
  }

  function renderHomeEarningsCard(): string {
    const ownedCommunities = communities.filter(community => community.role === "owner");
    const summary = dashboard?.summary ?? {
      totalEditions: versions.filter(v => !v.isOfficial).length,
      publishedEditions: versions.filter(v => !v.isOfficial && v.status === "published").length,
      totalSales: earnings.length + communityEarnings.length,
      uniqueBuyers: earnings.length + communityEarnings.length,
      totalGrossIdr: [...earnings, ...communityEarnings].reduce((sum, item) => sum + item.grossAmountIdr, 0),
      totalCreatorShareIdr: [...earnings, ...communityEarnings].reduce((sum, item) => sum + item.creatorShareIdr, 0),
      availableCommunityBalanceIdr: communityLedgers.reduce((sum, ledger) => sum + ledger.availableBalanceIdr, 0),
      pendingPayoutIdr: communityLedgers.reduce((sum, ledger) => sum + ledger.pendingPayoutIdr, 0),
      paidOutIdr: communityLedgers.reduce((sum, ledger) => sum + ledger.paidOutIdr, 0),
      roomsCreated: 0,
      activeRooms: 0,
      completedMatches: 0,
      totalParticipants: 0,
    };
    const recentSales = dashboard?.recentSales ?? [...earnings, ...communityEarnings]
      .sort((a, b) => (b.settledAt ?? 0) - (a.settledAt ?? 0))
      .slice(0, 12);
    const editionMetrics = dashboard?.editions ?? [];
    const primaryFinanceCommunity = ownedCommunities.find(c =>
      (communityLedgers.find(l => l.communitySlug === c.slug)?.availableBalanceIdr ?? 0) > 0,
    ) ?? ownedCommunities[0];

    return `<section class="rb-card studio-earnings-card studio-creator-dashboard" data-testid="studio-home-earnings" aria-label="Dashboard Kreator">
      <div class="studio-dashboard-head">
        <div>
          <h3>Dashboard Kreator</h3>
          <p class="studio-context">Ringkasan penjualan, pendapatan, dan sesi bermain edisi pribadi &amp; komunitas.</p>
        </div>
      </div>
      <div class="studio-dashboard-kpis" data-testid="studio-dashboard-kpis">
        <div class="studio-stat-box">
          <small>Total Penjualan</small>
          <strong>${summary.totalSales}</strong>
          <small>${summary.uniqueBuyers} pembeli unik</small>
        </div>
        <div class="studio-stat-box">
          <small>Bagian Kreator (85%)</small>
          <strong>Rp ${summary.totalCreatorShareIdr.toLocaleString("id-ID")}</strong>
          <small>Bruto Rp ${summary.totalGrossIdr.toLocaleString("id-ID")}</small>
        </div>
        <div class="studio-stat-box">
          <small>Pertandingan Selesai</small>
          <strong>${summary.completedMatches}</strong>
          <small>${summary.activeRooms} ruang aktif · ${summary.totalParticipants} pemain</small>
        </div>
        ${ownedCommunities.length > 0 ? `<div class="studio-stat-box">
          <small>Saldo Komunitas Siap Cair</small>
          <strong>Rp ${summary.availableCommunityBalanceIdr.toLocaleString("id-ID")}</strong>
          <small>${summary.pendingPayoutIdr > 0 ? `Menunggu Rp ${summary.pendingPayoutIdr.toLocaleString("id-ID")}` : summary.paidOutIdr > 0 ? `Dicairkan Rp ${summary.paidOutIdr.toLocaleString("id-ID")}` : "Siap diajukan"}</small>
        </div>` : ""}
      </div>
      ${primaryFinanceCommunity ? `<div class="studio-dashboard-actions">
        <button type="button" class="secondary" data-community-finance-slug="${escapeText(primaryFinanceCommunity.slug)}">Kelola Saldo &amp; Pencairan</button>
        ${hasReviewAccess() || hasOfficialAccess() ? `<button type="button" class="secondary" data-studio-view="payouts">Antrean Pencairan Komunitas</button>` : ""}
      </div>` : ""}
      ${editionMetrics.length > 0 ? `<div class="studio-dashboard-section" data-testid="studio-dashboard-editions">
        <h4>Performa Edisi (${editionMetrics.length})</h4>
        <ul class="studio-dashboard-edition-list">
          ${editionMetrics.map(item => `<li class="studio-dashboard-edition-row">
            <div class="studio-dashboard-edition-head">
              <strong>${escapeText(item.title)}</strong>
              <span class="studio-version-badge" data-version-state="${escapeText(item.status)}">${escapeText(statusLabel(item.status))}</span>
            </div>
            <small>${escapeText(formatLabels[item.format])} · v${item.latestVersion} · ${escapeText(item.communityName ?? "Pribadi")} · ${item.priceIdr === 0 ? "Gratis" : `Rp ${item.priceIdr.toLocaleString("id-ID")}`}</small>
            <div class="studio-dashboard-edition-metrics">
              <span>${item.salesCount} terjual</span>
              <span>${item.completedMatches} selesai${item.activeRooms ? ` · ${item.activeRooms} aktif` : ""}</span>
              <span>${item.participants} pemain</span>
              <span>Rp ${item.creatorShareIdr.toLocaleString("id-ID")}</span>
            </div>
          </li>`).join("")}
        </ul>
      </div>` : ""}
      <div class="studio-dashboard-section" data-testid="studio-dashboard-sales">
        <h4>Riwayat Penjualan (${summary.totalSales})</h4>
        <ul class="rb-list studio-dashboard-sales-list">
          ${recentSales.length === 0
            ? "<li>Belum ada pesanan terbayar.</li>"
            : recentSales.map(sale => `<li class="studio-dashboard-sale-row"><div class="studio-dashboard-sale-head"><strong>${escapeText(sale.title)}</strong><span class="rb-badge">${escapeText(sale.communityName ?? "Pribadi")}</span></div><small>Order <code>${escapeText(sale.orderId)}</code></small><small>Bruto Rp ${sale.grossAmountIdr.toLocaleString("id-ID")} · Bagian Kreator Rp ${sale.creatorShareIdr.toLocaleString("id-ID")}</small></li>`).join("")}
        </ul>
      </div>
    </section>`;
  }

  function closeDeleteDraftDialog(restoreFocus = false) {
    const target = deleteConfirm;
    if (!target) return;
    deleteConfirm = null;
    target.dialog.close();
    target.dialog.remove();
    if (restoreFocus) {
      root.querySelector<HTMLButtonElement>(
        `[data-action="confirm-delete-draft"][data-pack="${CSS.escape(target.packId)}"][data-version="${target.version}"]`,
      )?.focus({ preventScroll: true });
    }
  }

  function openDeleteDraftDialog(packId: string, version: number, title: string) {
    const shell = root.querySelector(".studio-shell");
    if (!shell || deleteConfirm) return;
    const dialog = document.createElement("dialog");
    dialog.className = "studio-modal";
    dialog.dataset.testid = "delete-draft-dialog";
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "studio-delete-title");
    dialog.setAttribute("aria-describedby", "studio-delete-description");
    dialog.innerHTML = `
      <h3 id="studio-delete-title">Hapus Draf Permanen?</h3>
      <p id="studio-delete-description">Draf <strong>${escapeText(title)}</strong> (v${version}) dan ruang uji draf aktifnya akan dihapus permanen.</p>
      <div class="rb-actions">
        <button type="button" class="secondary" data-action="cancel-delete-draft" autofocus>Batal</button>
        <button type="button" class="primary studio-danger-btn" data-action="execute-delete-draft">Hapus Permanen</button>
      </div>`;
    dialog.addEventListener("cancel", event => {
      event.preventDefault();
      if (!busy) closeDeleteDraftDialog(true);
    });
    dialog.addEventListener("keydown", event => {
      if (event.key !== "Tab") return;
      const buttons = dialog.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      const edge = event.shiftKey ? first : last;
      if (!edge || document.activeElement !== edge) return;
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    });
    deleteConfirm = { packId, version, title, dialog };
    shell.append(dialog);
    dialog.showModal();
  }

  function closeArchiveVersionDialog(restoreFocus = false) {
    const target = archiveConfirm;
    if (!target) return;
    archiveConfirm = null;
    target.dialog.close();
    target.dialog.remove();
    if (restoreFocus) {
      root.querySelector<HTMLButtonElement>(
        `[data-action="confirm-archive-version"][data-pack="${CSS.escape(target.packId)}"][data-version="${target.version}"]`,
      )?.focus({ preventScroll: true });
    }
  }

  function openArchiveVersionDialog(packId: string, version: number, title: string) {
    const shell = root.querySelector(".studio-shell");
    if (!shell || archiveConfirm) return;
    const dialog = document.createElement("dialog");
    dialog.className = "studio-modal";
    dialog.dataset.testid = "archive-version-dialog";
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "studio-archive-title");
    dialog.setAttribute("aria-describedby", "studio-archive-description");
    dialog.innerHTML = `
      <h3 id="studio-archive-title">Arsipkan Edisi Ini?</h3>
      <p id="studio-archive-description">Edisi <strong>${escapeText(title)}</strong> (v${version}) akan disembunyikan dari katalog publik dan halaman komunitas. Pembelian baru dihentikan, tetapi pembeli lama tetap dapat memainkannya kembali. Kamu bisa mengaktifkannya kembali kapan saja.</p>
      <div class="rb-actions">
        <button type="button" class="secondary" data-action="cancel-archive-version" autofocus>Batal</button>
        <button type="button" class="primary" data-action="execute-archive-version">Ya, Arsipkan</button>
      </div>`;
    dialog.addEventListener("cancel", event => {
      event.preventDefault();
      if (!busy) closeArchiveVersionDialog(true);
    });
    dialog.addEventListener("keydown", event => {
      if (event.key !== "Tab") return;
      const buttons = dialog.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      const edge = event.shiftKey ? first : last;
      if (!edge || document.activeElement !== edge) return;
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    });
    archiveConfirm = { packId, version, title, dialog };
    shell.append(dialog);
    dialog.showModal();
  }

  function closeOfficialLifecycleDialog(restoreFocus = false) {
    const target = pendingOfficialLifecycle;
    if (!target) return;
    pendingOfficialLifecycle = null;
    if (target.dialog.open) target.dialog.close();
    target.dialog.remove();
    if (restoreFocus && target.trigger?.isConnected) {
      target.trigger.focus({ preventScroll: true });
    }
  }

  function openOfficialLifecycleDialog(
    action: "publish" | "pause" | "resume",
    record: StudioLibraryRecord,
    trigger?: HTMLButtonElement,
  ) {
    const shell = root.querySelector(".studio-shell");
    if (!shell || pendingOfficialLifecycle || !hasOfficialAccess()) return;
    const dialog = document.createElement("dialog");
    dialog.className = "studio-modal";
    dialog.dataset.testid = "official-lifecycle-dialog";
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "studio-official-dialog-title");
    const copy = {
      publish: {
        title: "Terbitkan Edisi Resmi?",
        description: `Versi ${record.pack.meta.title} (v${record.version}) akan langsung diterbitkan ke katalog publik sebagai Edisi Resmi gratis (Rp0).`,
        submit: "Terbitkan Edisi Resmi",
        needsReason: false,
      },
      pause: {
        title: "Jeda Edisi Resmi?",
        description: `Versi ${record.pack.meta.title} (v${record.version}) akan disembunyikan sementara dari katalog publik.`,
        submit: "Jeda Edisi Resmi",
        needsReason: true,
      },
      resume: {
        title: "Aktifkan Kembali Edisi Resmi?",
        description: `Versi ${record.pack.meta.title} (v${record.version}) akan kembali tampil di katalog publik.`,
        submit: "Aktifkan Kembali",
        needsReason: false,
      },
    }[action];
    dialog.innerHTML = `
      <form data-official-confirm novalidate>
        <h3 id="studio-official-dialog-title">${escapeText(copy.title)}</h3>
        <p>${escapeText(copy.description)}</p>
        ${copy.needsReason ? `<label class="rb-field"><span>Alasan jeda</span><textarea id="studio-official-reason" name="reason" rows="3" required placeholder="Contoh: Pembaruan lokasi stasiun atau pemeliharaan jadwal"></textarea></label>` : ""}
        <p role="alert" class="rb-errors" data-official-dialog-error hidden></p>
        <div class="rb-actions">
          <button type="button" class="secondary" data-action="cancel-official-lifecycle" autofocus>Batal</button>
          <button type="submit" class="primary">${escapeText(copy.submit)}</button>
        </div>
      </form>`;
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      if (!busy) closeOfficialLifecycleDialog(true);
    });
    dialog.addEventListener("keydown", (event) => {
      if (event.key !== "Tab") return;
      const focusables = dialog.querySelectorAll<HTMLElement>("button:not(:disabled), textarea:not(:disabled)");
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const edge = event.shiftKey ? first : last;
      if (!edge || document.activeElement !== edge) return;
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    });
    pendingOfficialLifecycle = { action, record, dialog, trigger };
    shell.append(dialog);
    dialog.showModal();
  }

  async function executeOfficialLifecycle(reason = "") {
    const target = pendingOfficialLifecycle;
    if (!target || busy || !hasOfficialAccess()) return;
    const { action, record, dialog } = target;
    const errorEl = dialog.querySelector<HTMLElement>("[data-official-dialog-error]");
    const submitBtn = dialog.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (action === "pause" && !reason.trim()) {
      if (errorEl) {
        errorEl.hidden = false;
        errorEl.textContent = "Isi alasan jeda terlebih dahulu.";
      }
      dialog.querySelector<HTMLTextAreaElement>("#studio-official-reason")?.focus();
      return;
    }
    busy = true;
    if (submitBtn) submitBtn.disabled = true;
    if (errorEl) {
      errorEl.hidden = true;
      errorEl.textContent = "";
    }
    const type = action === "publish"
      ? "publish-official-version"
      : action === "pause"
        ? "pause-official-version"
        : "resume-official-version";
    try {
      const res = await apiJson<{
        ok?: boolean;
        record?: StudioLibraryRecord;
        validation?: { errors: RulebookValidationIssue[] };
        error?: string;
      }>("/api/rulebooks", {
        type,
        packId: record.packId,
        version: record.version,
        ...(action === "pause" ? { reason: reason.trim() } : {}),
      });
      if (signal.aborted) return;
      busy = false;
      if (res.ok) {
        closeOfficialLifecycleDialog();
        statusMsg = action === "publish"
          ? "Edisi Resmi diterbitkan ke katalog publik."
          : action === "pause"
            ? "Edisi Resmi dijeda dari katalog publik."
            : "Edisi Resmi aktif kembali di katalog publik.";
        errorMsg = "";
        await refresh();
        return;
      }
      if (res.error === "auth-required") {
        closeOfficialLifecycleDialog();
        handleStudioAuthRequired();
        return;
      }
      if (res.error === "official-manager-only") {
        isOfficialManager = false;
        closeOfficialLifecycleDialog();
        errorMsg = "Akses khusus Pengelola Edisi Resmi.";
        render();
        return;
      }
      if (res.error === "validation-failed" && res.validation?.errors?.length) {
        validationErrors = res.validation.errors;
        closeOfficialLifecycleDialog();
        validationFeedback = {
          state: "findings",
          message: "Perbaiki temuan validasi sebelum menerbitkan Edisi Resmi.",
        };
        if (!isTeamDraft(record)) step = 4;
        render();
        return;
      }
      const message = res.error === "claim-edition-not-ready-for-free-release"
        ? "Edisi Resmi Claim memerlukan minimal satu landmark dan tantangan pada semua landmark sebelum diterbitkan."
        : res.error === "official-pack-must-be-free"
          ? "Edisi Resmi wajib gratis (Rp0)."
          : res.error === "pause-reason-required"
            ? "Isi alasan jeda terlebih dahulu."
            : res.error === "invalid-status"
              ? "Status edisi sudah berubah. Muat ulang Studio."
              : "Permintaan publikasi Edisi Resmi belum bisa diproses. Coba lagi.";
      if (errorEl) {
        errorEl.hidden = false;
        errorEl.textContent = message;
      }
    } catch {
      if (!signal.aborted && errorEl) {
        errorEl.hidden = false;
        errorEl.textContent = "Koneksi terganggu. Coba lagi.";
      }
    } finally {
      busy = false;
      if (submitBtn && submitBtn.isConnected) submitBtn.disabled = false;
    }
  }

  function renderHomeDraftItem(record: StudioLibraryRecord): string {
    const canDelete = isEditable(record) && canManageDraft(record) && !isVirtualOfficialBundle(record);
    const canArchive = !record.isOfficial && record.status === "published" && canManageDraft(record);
    const canUnarchive = !record.isOfficial && record.status === "archived" && canManageDraft(record);
    const canPlaytest = record.isOfficial ? (hasOfficialAccess() || isEditable(record)) : canManageDraft(record);
    const subtitle = `${formatLabels[record.format]} · v${record.version}${
      record.isOfficial
        ? " · Edisi Resmi"
        : record.communitySlug
          ? ` · ${draftCommunity(record)?.name ?? record.communitySlug}`
          : ""
    }`;
    return `<li class="studio-draft-item" data-pack-id="${escapeText(record.packId)}" data-version="${record.version}">
      <button type="button" class="secondary studio-draft" data-draft="${escapeText(record.packId)}@${record.version}">
        <span class="studio-draft-art">${formatHeroCardSvg(record.format)}</span>
        <span class="studio-draft-copy"><strong>${escapeText(record.pack.meta.title)}</strong>
        <small>${escapeText(subtitle)}</small>
        <span class="studio-version-badge" data-version-state="${escapeText(record.status)}">${escapeText(statusLabel(record.status))}</span></span>
      </button>
      ${canPlaytest || canDelete || canArchive || canUnarchive ? `<div class="studio-draft-actions">
        ${canPlaytest ? `<button type="button" class="secondary studio-draft-playtest" data-action="open-playtest" data-pack="${escapeText(record.packId)}" data-version="${record.version}" aria-label="Uji coba ${escapeText(record.pack.meta.title)}">Uji Coba</button>` : ""}
        ${canDelete ? `<button type="button" class="secondary studio-draft-delete" data-action="confirm-delete-draft" data-pack="${escapeText(record.packId)}" data-version="${record.version}" data-title="${escapeText(record.pack.meta.title)}" aria-label="Hapus draf ${escapeText(record.pack.meta.title)}">Hapus</button>` : ""}
        ${canArchive ? `<button type="button" class="secondary studio-draft-archive" data-action="confirm-archive-version" data-pack="${escapeText(record.packId)}" data-version="${record.version}" data-title="${escapeText(record.pack.meta.title)}" aria-label="Arsipkan ${escapeText(record.pack.meta.title)}">Arsipkan</button>` : ""}
        ${canUnarchive ? `<button type="button" class="secondary studio-draft-unarchive" data-action="unarchive-version" data-pack="${escapeText(record.packId)}" data-version="${record.version}" data-title="${escapeText(record.pack.meta.title)}" aria-label="Aktifkan kembali ${escapeText(record.pack.meta.title)}">Aktifkan Kembali</button>` : ""}
      </div>` : ""}
    </li>`;
  }

  function openRecordPlaytest(record: StudioLibraryRecord) {
    go("editor", record, "", [], 4);
    requestAnimationFrame(() => {
      if (!signal.aborted) {
        (root.querySelector<HTMLElement>("#st-claim-playtest-title, #seek-playtest-setup-title")
          ?? root.querySelector<HTMLElement>('[data-testid="studio-playtest-btn"]'))?.focus();
      }
    });
  }

  function renderHomeCommunityCard(): string {
    const count = communities.length;
    const roleLabels = { owner: "Pemilik", editor: "Penyunting" } as const;
    return `<section class="rb-card studio-home-community-card" data-testid="studio-home-community" aria-label="Profil Komunitas">
      <div class="studio-home-community-head">
        <h3>${count ? `Profil Komunitas (${count})` : "Profil Komunitas"}</h3>
      </div>
      ${loading
        ? '<p role="status">Memuat komunitas…</p>'
        : count
          ? `<p class="studio-context">Identitas penerbit publik di katalog, ruang Uji Lapangan, dan pengelolaan draf komunitas secara bergantian.</p>
             <ul class="studio-home-community-list" aria-label="Daftar komunitas saya">${communities.map(community => `<li>
               <button type="button" class="studio-home-community-item" data-community-entry-slug="${escapeText(community.slug)}">
                 <span class="studio-home-community-item-copy"><strong>${escapeText(community.name)}</strong><small>${roleLabels[community.role]} · ${community.isPublic ? "Publik" : "Privat"}</small></span>
                 <span aria-hidden="true">›</span>
               </button>
             </li>`).join("")}</ul>
             <div class="studio-home-community-actions">
               <button type="button" class="secondary" data-studio-view="community">Kelola Komunitas</button>
             </div>`
          : `<p class="studio-context">Terbitkan edisi gratis maupun berbayar atas nama komunitas di <code>/komunitas/...</code>, kelola pencairan saldo, dan jalankan Uji Lapangan privat.</p>
             <div class="studio-home-community-actions">
               <button type="button" class="secondary" data-community-entry="create">Buat Komunitas</button>
               <button type="button" class="studio-tool" data-community-entry="invite">Terima undangan</button>
             </div>`}
    </section>`;
  }

  function renderClaimStarter() {
    const owners = communities.filter(community => community.role === "owner");
    const showOwnerSelect = owners.length > 0 || hasOfficialAccess();
    const defaultOfficial = createAsOfficial && hasOfficialAccess();
    const preferredCommunity = !defaultOfficial && preferredCommunitySlug
      ? owners.find(owner => owner.slug === preferredCommunitySlug)
      : undefined;
    const defaultByline = defaultOfficial
      ? "Kelana Ria"
      : (preferredCommunity?.name ?? authState?.user?.displayName ?? "");
    return `<section class="rb-card" data-testid="studio-claim-starter">
      <h3>Mulai Draf Tim Claim the City</h3>
      <div class="rb-grid-2">
        <label class="rb-field">Judul Paket<input id="st-team-title" required minlength="3"></label>
        <label class="rb-field">Nama Kreator<input id="st-team-byline" required minlength="2"
          value="${escapeText(defaultByline)}"></label>
        <label class="rb-field">Kota / Wilayah<input id="st-team-city" required minlength="2"></label>
        <label class="rb-field">Harga Paket (IDR)<input id="st-team-price" type="number" min="0" step="1000" value="0" ${defaultOfficial ? "readonly" : ""}><small id="st-team-price-help">${defaultOfficial ? "Edisi resmi selalu gratis (Rp0)." : "Isi 0 untuk gratis atau tentukan harga sekali beli di katalog."}</small></label>
        ${showOwnerSelect ? `<label class="rb-field">Pemilik draf<select id="st-team-owner">
          <option value="">Pribadi</option>
          ${hasOfficialAccess() ? `<option value="__official__" ${defaultOfficial ? "selected" : ""}>Edisi Resmi</option>` : ""}
          ${owners.map(owner => `<option value="${escapeText(owner.slug)}" ${preferredCommunity?.slug === owner.slug ? "selected" : ""}>${escapeText(owner.name)}</option>`).join("")}
        </select></label>` : ""}
      </div>
      <div class="rb-actions">
        <button type="button" class="primary" data-action="create-claim-starter">Buat draf Claim</button>
        <button type="button" class="secondary" data-studio-view="import">Impor Bundel JSON</button>
      </div>
    </section>`;
  }

  function renderEntry(): string {
    if (view === "community") return loading || !authState?.user
      ? '<p role="status">Memuat komunitas…</p>' : '<div data-studio-communities></div>';
    if (view === "payouts") {
      if (loading) return '<p role="status">Memuat pencairan…</p>';
      if (hasReviewAccess() || hasOfficialAccess()) return '<div data-studio-payouts></div>';
      return `<section class="rb-card st-admin-denied">
        <h3>Akses khusus akun resmi atau admin</h3>
        <div class="rb-actions">
          ${authState?.authenticated ? "" : '<button type="button" class="primary" data-auth-action="open-studio-auth">Masuk dengan Email</button>'}
          <button type="button" class="secondary" data-studio-view="home">‹ Kembali ke Studio</button>
        </div></section>`;
    }
    if (view === "ai-create") {
      return '<div data-studio-kelana-workspace></div>';
    }
    if (view === "format") return `<div class="st-format-grid" role="group" aria-label="Pilih format permainan">
      ${(Object.keys(formatLabels) as RulebookFormat[]).map(item => `<button type="button" class="st-format-card" data-format="${item}">
        ${formatHeroCardSvg(item)}<strong>${escapeText(formatLabels[item])}</strong>
      </button>`).join("")}
    </div>`;
    if (view === "template") {
      const formatTemplates = templates.filter(item => item.format === format);
      return format === "claim-the-city"
        ? `<div class="studio-template-stack">${formatTemplates.length ? renderCloneCard(formatTemplates) : ""}${renderClaimStarter()}</div>`
        : renderCloneCard(formatTemplates);
    }
    if (view === "import") {
      const ownedCommunities = communities.filter(community => community.role === "owner");
      const showImportOwner = ownedCommunities.length > 0 || hasOfficialAccess();
      return `<div class="rb-card" data-testid="json-tools-card">
      ${showImportOwner ? `<label class="rb-field"><span>Pemilik draf</span>
        <select id="st-import-community"><option value="">Pribadi</option>
          ${hasOfficialAccess() ? `<option value="__official__"${importCommunitySlug === "__official__" ? " selected" : ""}>Edisi Resmi (Gratis · Rp0)</option>` : ""}
          ${ownedCommunities.map(community => `<option value="${escapeText(community.slug)}"${community.slug === importCommunitySlug ? " selected" : ""}>${escapeText(community.name)}</option>`).join("")}
        </select>
        <small>Pilihan pemilik berlaku untuk ID paket baru. Edisi Resmi selalu gratis (Rp0); edisi komunitas dapat gratis atau berbayar.</small>
      </label>` : ""}
      <label class="rb-field"><span>Pilih Berkas JSON</span><input id="st-json-file" type="file" accept="application/json,.json"></label>
      <label class="rb-field"><span>JSON Bundel</span><textarea id="st-json-text" class="rb-json-area" placeholder='{"pack": {}, "snapshot": {}}'>${escapeText(jsonBuffer)}</textarea></label>
      <button type="button" class="primary" data-action="import-json" ${busy ? "disabled" : ""}>Impor &amp; Validasi JSON</button>
    </div>`;
    }
    const officialAccess = hasOfficialAccess();
    const officialVersions = officialAccess ? versions.filter(v => v.isOfficial) : [];
    const creatorVersions = officialAccess ? versions.filter(v => !v.isOfficial) : versions;
    if (homeOwnerFilter !== "all" && homeOwnerFilter !== "personal" && !communities.some(c => c.slug === homeOwnerFilter)) {
      homeOwnerFilter = "all";
    }
    const filteredCreatorVersions = homeOwnerFilter === "all"
      ? creatorVersions
      : homeOwnerFilter === "personal"
        ? creatorVersions.filter(v => !v.communitySlug)
        : creatorVersions.filter(v => v.communitySlug === homeOwnerFilter);
    const personalDraftCount = creatorVersions.filter(v => !v.communitySlug).length;
    const showScopeFilter = !loading && communities.length > 0 && creatorVersions.length > 0;
    const isReturningCreator = creatorVersions.length > 0 || officialVersions.length > 0;
    const recoverableSessions = kelanaSessions.filter(s => s.stage !== "applied" || s.activeJobStatus === "running" || s.activeJobStatus === "partial" || s.activeJobStatus === "cancelled").slice(0, 3);
    const kelanaHeroHtml = `<section class="kai-home-hero" data-testid="kelana-ai-entry-hero" data-compact="${isReturningCreator ? "true" : "false"}" aria-label="Kelana AI">
      <div class="kai-hero-copy">
        <p class="kai-eyebrow">STUDIO KREATOR · KELANA AI</p>
        <h2>${isReturningCreator ? "Rancang petualangan baru dengan Kelana AI" : "Petualangan apa yang ingin kamu ciptakan?"}</h2>
        <p>${isReturningCreator
          ? "Mulai dari ide, kawasan, atau panduan lokal — susun brief, setujui rencana, lalu bangun peta secara bertahap."
          : "Ubah ide tentang sebuah kota menjadi draf gamepack yang terpetakan, terstruktur, dan siap disunting — tanpa wajib memilih format atau aturan di awal."}</p>
        <div class="kai-hero-steps">
          <span class="kai-hero-pill">01 Ide · area · panduan</span>
          <span class="kai-hero-pill">02 Living Brief</span>
          <span class="kai-hero-pill">03 Rencana Desain</span>
          <span class="kai-hero-pill">04 Peta Bertahap</span>
        </div>
        <div class="kai-hero-actions">
          <button type="button" class="kai-cta-lime" data-action="open-kelana-ai" data-testid="kelana-ai-start-btn"><span aria-hidden="true">✦</span> Buat game dengan AI</button>
          <button type="button" class="kai-cta-ghost" data-studio-view="format">Templat &amp; manual</button>
          <button type="button" class="kai-cta-ghost" data-studio-view="import">Impor JSON</button>
        </div>
      </div>
      <div class="kai-hero-art" aria-hidden="true">
        <svg viewBox="0 0 280 176"><rect width="280" height="176" fill="#0c3a32" rx="10"/><g fill="#19594d" stroke="#246e60" stroke-width="1"><rect x="14" y="16" width="54" height="36" rx="4"/><rect x="78" y="16" width="66" height="36" rx="4"/><rect x="154" y="16" width="52" height="36" rx="4"/><rect x="216" y="16" width="50" height="36" rx="4"/><rect x="14" y="64" width="76" height="44" rx="4"/><rect x="102" y="64" width="64" height="44" rx="4" fill="#216a52"/><rect x="178" y="64" width="88" height="44" rx="4"/><rect x="14" y="120" width="96" height="40" rx="4"/><rect x="122" y="120" width="62" height="40" rx="4"/><rect x="196" y="120" width="70" height="40" rx="4"/></g><rect x="26" y="24" width="228" height="128" rx="8" fill="none" stroke="#d9f181" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.7"/><path d="M52 132 L134 86 L208 42 L228 118" fill="none" stroke="#d9f181" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="52" cy="132" r="9" fill="#d9f181" stroke="#0c3a32" stroke-width="2.5"/><circle cx="134" cy="86" r="10" fill="#efc16c" stroke="#0c3a32" stroke-width="2.5"/><circle cx="208" cy="42" r="9" fill="#d9f181" stroke="#0c3a32" stroke-width="2.5"/><circle cx="228" cy="118" r="8" fill="#f5f2e9" stroke="#0c3a32" stroke-width="2.5"/></svg>
      </div>
    </section>
    ${recoverableSessions.length ? `<section class="kai-resume-bar" data-testid="kelana-ai-resume-bar" aria-label="Lanjutkan sesi Kelana AI">
      <small><strong>Lanjutkan sesi pra-draf Kelana AI (${recoverableSessions.length})</strong></small>
      ${recoverableSessions.map(s => `<div class="kai-resume-row">
        <div class="kai-resume-meta">
          <strong>${escapeText(s.title)}</strong>
          <small>${escapeText(s.areaLabel)} · Tahap ${escapeText(s.stage)}${s.guideCount > 0 ? ` · ${s.guideCount} panduan lokal` : ""}</small>
        </div>
        <div class="kai-resume-actions">
          <button type="button" class="secondary" data-action="resume-kelana-session" data-session-id="${escapeText(s.sessionId)}">Lanjutkan</button>
          <button type="button" class="studio-tool" data-action="delete-kelana-session" data-session-id="${escapeText(s.sessionId)}">Hapus</button>
        </div>
      </div>`).join("")}
    </section>` : ""}`;
    return `<div class="studio-home-stack">
      <div class="studio-home-main">
        ${kelanaHeroHtml}
        ${officialAccess ? `<section class="rb-card studio-home studio-official-card" data-testid="studio-official-editions" aria-label="Edisi Resmi">
          <div class="studio-library-heading">
            <div>
              <h3>Edisi Resmi</h3>
              <p class="studio-context">Kelola, versi ulang, terbitkan, dan uji edisi resmi di ruang uji privat.</p>
            </div>
            <div class="rb-actions">
              <button type="button" class="secondary" data-studio-view="payouts">Pencairan Komunitas</button>
              <button type="button" class="primary" data-action="create-official">Buat Edisi Resmi</button>
            </div>
          </div>
          ${loading ? '<p role="status">Memuat edisi resmi…</p>' : officialVersions.length ? `<ul class="studio-drafts">
            ${officialVersions.map(renderHomeDraftItem).join("")}
          </ul>` : '<p class="studio-context">Belum ada edisi resmi yang terdaftar.</p>'}
        </section>` : ""}
        <div class="rb-card studio-home">
          <div class="studio-library-heading">
            <h3>Draf Saya</h3>
            <div class="rb-actions">
              <button type="button" class="primary" data-studio-view="format">Buat Game</button>
            </div>
          </div>
          ${showScopeFilter ? `<div class="studio-scope-filter" role="group" aria-label="Filter pemilik draf">
            <button type="button" class="studio-tool" data-home-owner-filter="all" aria-pressed="${homeOwnerFilter === "all"}">Semua (${creatorVersions.length})</button>
            <button type="button" class="studio-tool" data-home-owner-filter="personal" aria-pressed="${homeOwnerFilter === "personal"}">Pribadi (${personalDraftCount})</button>
            ${communities.map(community => {
              const commCount = creatorVersions.filter(v => v.communitySlug === community.slug).length;
              return `<button type="button" class="studio-tool" data-home-owner-filter="${escapeText(community.slug)}" aria-pressed="${homeOwnerFilter === community.slug}">${escapeText(community.name)} (${commCount})</button>`;
            }).join("")}
          </div>` : ""}
          ${loading ? '<p role="status">Memuat draf…</p>' : creatorVersions.length
            ? filteredCreatorVersions.length
              ? `<ul class="studio-drafts">
                  ${filteredCreatorVersions.map(renderHomeDraftItem).join("")}
                </ul>`
              : `<p class="studio-context">Belum ada draf pada filter ini.</p>`
            : `<section class="studio-empty-onboarding" data-testid="studio-empty-onboarding" aria-label="Cara Buat Game">
            <div class="studio-empty-head">
              <span class="studio-preview-eyebrow">Cara Buat Game</span>
              <p class="studio-empty-sub">Empat tahap singkat untuk mengubah rute kotamu menjadi permainan nyata.</p>
            </div>
            <ol class="studio-empty-steps" data-testid="studio-empty-steps">
              <li class="studio-empty-step">${stepIconSvg(1)}<span><strong>1. Pilih Templat</strong><small>Kloning paket resmi</small></span></li>
              <li class="studio-empty-step">${stepIconSvg(2)}<span><strong>2. Tandai Peta</strong><small>Pin landmark &amp; stasiun</small></span></li>
              <li class="studio-empty-step">${stepIconSvg(3)}<span><strong>3. Atur Kartu</strong><small>Timer, tantangan &amp; dek</small></span></li>
              <li class="studio-empty-step">${stepIconSvg(4)}<span><strong>4. Uji &amp; Terbitkan</strong><small>Uji draf lalu ajukan</small></span></li>
            </ol>
            <div class="studio-empty-quickstarts">
              <button type="button" class="studio-quickstart-btn" data-quickstart-format="claim-the-city" data-testid="studio-quickstart-claim">
                <span class="studio-quickstart-art">${formatHeroCardSvg("claim-the-city")}</span>
                <span class="studio-quickstart-copy"><strong>Mulai Claim the City</strong><small>Draf tim · Sandbox dan Uji Lapangan</small></span>
              </button>
              <button type="button" class="studio-quickstart-btn" data-quickstart-format="hide-and-seek" data-testid="studio-quickstart-seek">
                <span class="studio-quickstart-art">${formatHeroCardSvg("hide-and-seek")}</span>
                <span class="studio-quickstart-copy"><strong>Mulai Hide &amp; Seek</strong><small>Stasiun transit, radar &amp; kartu</small></span>
              </button>
            </div>
            ${loading ? "" : '<p class="studio-empty-community-hint">Diundang bergabung ke komunitas? <button type="button" class="studio-inline-link" data-community-entry="invite">Masukkan kode undangan</button></p>'}
          </section>`}
          ${hasReviewAccess() ? `<div class="rb-actions"><button type="button" class="secondary st-admin-entry" data-studio-view="review"><span aria-hidden="true">◆</span> Panel Admin</button>${officialAccess ? "" : '<button type="button" class="secondary st-admin-entry" data-studio-view="payouts">Pencairan Komunitas</button>'}</div>` : ""}
        </div>
      </div>
      <aside class="studio-home-aside" aria-label="Komunitas dan pendapatan">
        ${renderHomeCommunityCard()}
        ${renderHomeEarningsCard()}
      </aside>
    </div>`;
  }

  function hasReviewAccess() {
    return isAdmin && authState?.user?.role === "admin";
  }

  function renderReview(): string {
    if (loading) return '<p role="status">Memuat antrean…</p>';
    if (hasReviewAccess()) {
      const error = review.adminError && !review.manageOpen
        ? `<p role="alert" class="rb-banner-error">${escapeText(review.adminError)}</p>` : "";
      return error + renderAdminReview(reviewVersions, review);
    }
    return `<section class="rb-card st-admin-denied">
      <h3>Akses khusus admin peninjau</h3>
      <div class="rb-actions">
        ${authState?.authenticated ? "" : '<button type="button" class="primary" data-auth-action="open-studio-auth">Masuk dengan Email</button>'}
        <button type="button" class="secondary" data-studio-view="home">‹ Kembali ke Studio</button>
      </div></section>`;
  }

  function closeReviewDialog() {
    const dialog = reviewDialog;
    reviewDialog = pendingReview = undefined;
    if (dialog?.open) dialog.close();
    dialog?.remove();
  }

  function clearReview() {
    closeReviewDialog();
    reviewVersions = [];
    review.admins = undefined;
    review.manageOpen = false;
    review.expanded.clear();
    review.adminError = "";
    review.busy = false;
  }

  function announceAdminError(error?: string) {
    if (error === "auth-required") {
      handleStudioAuthRequired();
      return;
    }
    if (error === "admin-only") {
      isAdmin = false;
      clearReview();
      render();
      return;
    }
    const messages: Record<string, string> = {
      "invalid-email": "Periksa alamat email.",
      "invalid-status": "Status paket sudah berubah. Muat ulang Panel Admin.",
      "validation-failed": "Paket belum lolos validasi. Periksa hasil validasi paket.",
      "user-not-found": "Email ini belum terdaftar.",
      "cannot-remove-last-admin": "Panel harus memiliki setidaknya satu admin.",
      "env-bootstrapped-admin": "Akses admin bawaan server dikelola melalui konfigurasi server.",
    };
    review.adminError = messages[error ?? ""] ?? "Permintaan belum bisa diproses. Coba lagi.";
  }

  async function updateAdminAccounts(action?: "grant" | "revoke", email?: string) {
    if (!hasReviewAccess() || view !== "review" || review.busy) return;
    const account = authState?.user?.userId;
    review.busy = true;
    review.adminError = "";
    const grant = root.querySelector<HTMLFormElement>("[data-admin-grant]");
    const trigger = action === "grant"
      ? (grant?.querySelector<HTMLButtonElement>('button[type="submit"]') ?? undefined)
      : action === "revoke" ? reviewTrigger : undefined;
    if (trigger) trigger.disabled = true;
    try {
      const data = await apiJson<AuthAdminsReply>("/api/auth/admins", action ? { action, email } : undefined);
      if (signal.aborted || account !== authState?.user?.userId) return;
      if (data.ok) {
        review.admins = data.admins;
        if (action) statusMsg = action === "grant" ? "Akses admin diberikan." : "Akses admin dicabut.";
        if (action === "revoke" && email === authState?.user?.email) {
          void fetchAuthMe(signal);
          isAdmin = false;
          clearReview();
        }
      } else announceAdminError(data.error);
    } catch {
      if (account === authState?.user?.userId) announceAdminError();
    } finally {
      if (trigger) trigger.disabled = false;
      if (!signal.aborted && account === authState?.user?.userId) {
        review.busy = false;
        if (view === "review") {
          render();
          const button = root.querySelector<HTMLButtonElement>(
            action === "grant" ? '[data-admin-grant] button[type="submit"]' : '[data-action="admin-manage"]',
          );
          button?.focus();
          if (action === "grant" && review.adminError) {
            const input = root.querySelector<HTMLInputElement>('[data-admin-grant] input[name="email"]');
            if (input) {
              input.value = email ?? "";
              input.focus();
            }
          }
        }
      }
    }
  }

  function confirmReview(pending: NonNullable<typeof pendingReview>, trigger: HTMLButtonElement) {
    if (review.busy || reviewDialog) return;
    const slot = document.createElement("div");
    slot.innerHTML = renderAdminReviewDialog(pending);
    const dialog = slot.querySelector<HTMLDialogElement>("[data-admin-dialog]");
    if (!dialog) return;
    pendingReview = pending;
    reviewDialog = dialog;
    reviewTrigger = trigger;
    root.querySelector(".studio-shell")?.append(dialog);
    dialog.addEventListener("close", () => {
      if (reviewDialog !== dialog) return;
      closeReviewDialog();
      trigger.focus();
    }, { once: true });
    dialog.addEventListener("cancel", event => {
      if (review.busy) event.preventDefault();
    });
    dialog.showModal();
  }

  async function submitModeration(record: AdminReviewRecord, action: "publish" | "request-changes" | "pause" | "resume" | "admin-playtest", note = "") {
    if (!hasReviewAccess() || view !== "review" || review.busy) return;
    const account = authState?.user?.userId;
    const form = reviewDialog?.querySelector<HTMLFormElement>("[data-admin-confirm]");
    const button = form?.querySelector<HTMLButtonElement>('button[type="submit"]');
    const trigger = reviewTrigger;
    review.busy = true;
    review.adminError = "";
    if (button) button.disabled = true;
    const actions = {
      publish: "publish-version", "request-changes": "request-changes", pause: "pause-version", resume: "resume-version",
      "admin-playtest": "start-admin-playtest",
    };
    try {
      const result = await apiJson<{ ok?: boolean; roomCode?: string; format?: RulebookFormat; error?: string }>(
        "/api/rulebooks", { type: actions[action], packId: record.packId, version: record.version, note, reason: note },
      );
      if (signal.aborted || view !== "review" || account !== authState?.user?.userId) return;
      if (!result.ok) {
        announceAdminError(result.error);
        return;
      }
      if (action === "admin-playtest" && result.roomCode) {
        const route = (result.format ?? record.format) === "claim-the-city" ? "rulebook-claim" : "rulebook-seek";
        location.assign(`/?play=${route}&room=${encodeURIComponent(result.roomCode)}&adminPlaytest=1`);
        return;
      }
      closeReviewDialog();
      const messages = {
        publish: "Paket diterbitkan ke katalog.", "request-changes": "Permintaan revisi dikirim ke kreator.",
        pause: "Penjualan paket dijeda.", resume: "Paket kembali tersedia di katalog.", "admin-playtest": "",
      };
      statusMsg = messages[action];
      await refresh();
      const target = root.querySelector<HTMLElement>(`[data-admin-pack="${CSS.escape(record.packId)}"][data-version="${record.version}"] summary`)
        ?? root.querySelector<HTMLButtonElement>('button[data-admin-status][aria-pressed="true"]');
      target?.focus();
    } catch {
      if (account === authState?.user?.userId) announceAdminError();
    } finally {
      if (button) button.disabled = false;
      if (!signal.aborted && view === "review" && account === authState?.user?.userId) {
        review.busy = false;
        if (review.adminError) {
          if (reviewDialog) {
            const feedback = reviewDialog.querySelector<HTMLElement>("[data-admin-dialog-error]");
            if (feedback) {
              feedback.hidden = false;
              feedback.textContent = review.adminError;
            }
          } else {
            render();
            root.querySelector<HTMLButtonElement>(
              `[data-action="${action}"][data-pack="${CSS.escape(record.packId)}"][data-version="${record.version}"]`,
            )?.focus();
          }
        } else if (trigger?.isConnected) trigger.focus();
      }
    }
  }

  function handleReviewButton(button: HTMLButtonElement) {
    if (!hasReviewAccess() || view !== "review") return false;
    const { adminStatus, adminFormat, action, pack, version, email } = button.dataset;
    if (review.busy) return true;
    if (adminStatus === "all" || adminStatus === "submitted" || adminStatus === "published" || adminStatus === "paused") {
      review.status = adminStatus;
      render();
      root.querySelector<HTMLButtonElement>(`[data-admin-status="${adminStatus}"]`)?.focus();
    } else if (adminFormat === "all" || adminFormat === "hide-and-seek" || adminFormat === "claim-the-city") {
      review.format = adminFormat;
      render();
      root.querySelector<HTMLButtonElement>(`[data-admin-format="${adminFormat}"]`)?.focus();
    } else if (action === "admin-manage") {
      review.manageOpen = !review.manageOpen;
      render();
      root.querySelector<HTMLButtonElement>('[data-action="admin-manage"]')?.focus();
      if (review.manageOpen) void updateAdminAccounts();
    } else if (action === "admin-revoke" && email) {
      const admin = review.admins?.find(item => item.email === email);
      if (admin) confirmReview({ action: "revoke", email, name: admin.displayName }, button);
    } else if (action === "admin-cancel") {
      reviewDialog?.close();
    } else if (action === "publish" || action === "request-changes" || action === "pause" || action === "resume" || action === "admin-playtest") {
      const record = reviewVersions.find(item => item.packId === pack && String(item.version) === version);
      if (record && action === "admin-playtest") {
        reviewTrigger = button;
        void submitModeration(record, action);
      } else if (record && action !== "admin-playtest") confirmReview({ action, record, name: record.pack.meta.title }, button);
    } else return false;
    return true;
  }

  function renderStep3(active?: StudioVersionRecord): string {
    if (!active) {
      return `<div class="rb-card"><p>Pilih atau kloning draf di Tahap 1 terlebih dahulu.</p><button type="button" class="primary" data-step="1">← Kembali ke Tahap 1</button></div>`;
    }
    const editable = isEditable(active);
    const content = isClaimStudioPack(active.pack)
      ? renderClaimStep3(active.pack, claimStep3, editable, statusMsg, savingForm || busy)
      : renderSeekStep3(active.pack, seekStep3, editable, statusMsg, savingForm || busy);
    return `<div class="studio-step-frame">
      <div class="studio-step-scroll">${content}</div>
      <div class="studio-stage-actions">
        <button type="button" class="studio-tool" data-step="2">← Peta &amp; Lokasi</button>
        <button type="button" class="primary" data-step="4">Validasi &amp; Ajukan →</button>
      </div>
    </div>`;
  }

  function renderValidationResult(): string {
    return `<section class="studio-validation-feedback" data-validation-feedback aria-labelledby="st-validation-title" hidden>
      <h4 id="st-validation-title">Hasil Validasi</h4>
      <p></p>
      <div data-validation-issues></div>
    </section>`;
  }

  function renderStep4(active?: StudioLibraryRecord): string {
    if (!active) {
      return `<div class="rb-card"><p>Pilih atau kloning draf di Tahap 1 terlebih dahulu.</p><button type="button" class="primary" data-step="1">← Kembali ke Tahap 1</button></div>`;
    }
    const team = isTeamDraft(active);
    const editable = team ? canEditTeamDraft(active) : isEditable(active);
    const pendingLocation = !step2.saved || !!step2.zoneEdit || !!step2.boundaryEdit;
    const validating = savingForm || busy || validationFeedback?.state === "pending";
    const isSeek = active.format === "hide-and-seek";
    const isOfficialManaged = Boolean(active.isOfficial && hasOfficialAccess());
    const nextVersion = Math.max(...versions.filter(record => record.packId === active.packId).map(record => record.version)) + 1;
    return `<div class="studio-step-frame">
      <div class="studio-step-scroll">
        <div class="studio-release-workspace" data-studio-slot="dry-run-panel">
          <section class="rb-card studio-release-readiness" aria-labelledby="st-readiness-title">
            <div class="studio-release-heading"><div>
              <h4 id="st-readiness-title">Kesiapan draf</h4>
              <p>Periksa lokasi, aturan, dan kartu sebelum ${isOfficialManaged ? "menerbitkan Edisi Resmi ini" : "mengirim versi ini"}.</p>
            </div>
            ${team || editable ? `<button type="button" class="secondary" data-action="${team ? "check-claim-editor" : "save-draft"}" data-validate-from="main" ${validating ? "disabled" : ""}>Periksa Draf</button>` : ""}
            </div>
            ${renderValidationResult()}
          </section>
          <aside class="studio-release-actions" aria-label="Uji coba dan tinjauan">
            <section class="rb-card">
              ${team && canTestTeamDraft(active) ? "" : "<h4>Uji permainan</h4>"}
              ${team
                ? canTestTeamDraft(active) ? '<div data-studio-tabletop></div>'
                  : '<p data-testid="studio-claim-editor-note">Hanya pemilik draf yang dapat membuka uji privat.</p>'
                : isSeek
                ? `<div data-studio-seek-playtest></div>
                   <div class="studio-release-btn-stack">
                     <button type="button" class="studio-tool" data-action="dry-run">Uji Coba Cepat</button>
                   </div>`
                : `<p>Simulasikan alur pemain dengan lokasi dan jam uji.</p>
                   <div class="studio-release-btn-stack">
                     <button type="button" class="secondary" data-action="start-draft-playtest" data-testid="studio-playtest-btn" ${savingForm || busy ? "disabled" : ""}>Main Uji Coba (Draf)</button>
                     <button type="button" class="studio-tool" data-action="dry-run">Uji Coba Cepat</button>
                   </div>`}
              ${dryRunSummary ? `<p role="status" class="rb-badge">${escapeText(dryRunSummary)}</p>` : ""}
            </section>
            <section class="rb-card" ${isOfficialManaged ? 'data-testid="studio-official-publish-card"' : ""}>
              ${isOfficialManaged
                ? `<h4>Publikasi Edisi Resmi</h4>
                   <p>${pendingLocation
                     ? "Simpan atau batalkan perubahan di Peta sebelum menerbitkan."
                     : editable
                       ? "Edisi Resmi diterbitkan langsung ke katalog publik (Gratis · Rp0) setelah lolos validasi."
                       : active.status === "published"
                         ? "Edisi Resmi sedang tayang di katalog publik."
                         : active.status === "paused"
                           ? `Edisi Resmi sedang dijeda${active.pausedReason ? `: ${escapeText(active.pausedReason)}` : "."}`
                           : escapeText(statusLabel(active.status))}</p>
                   <div class="studio-release-btn-stack" ${team ? 'data-testid="studio-official-claim-actions"' : ""}>
                     ${pendingLocation ? '<button type="button" class="secondary" data-step="2">Kembali ke Peta</button>' : ""}
                     ${editable ? `<button type="button" class="primary" data-action="official-publish" data-testid="studio-official-publish-btn" ${pendingLocation || busy ? "disabled" : ""}>Terbitkan Edisi Resmi</button>` : ""}
                     ${active.status === "published" ? `<button type="button" class="secondary" data-action="official-pause" data-testid="studio-official-pause-btn" ${busy ? "disabled" : ""}>Jeda Edisi Resmi</button>` : ""}
                     ${active.status === "paused" ? `<button type="button" class="primary" data-action="official-resume" data-testid="studio-official-resume-btn" ${busy ? "disabled" : ""}>Aktifkan Kembali</button>` : ""}
                     ${!editable ? `<button type="button" class="secondary" data-action="clone-next-version" ${busy ? "disabled" : ""}>Buat Versi Berikutnya (v${nextVersion})</button>` : ""}
                   </div>`
                : `<h4>Tinjauan</h4>
                   <p>${pendingLocation
                     ? "Simpan atau batalkan perubahan di Peta sebelum mengajukan."
                      : editable
                        ? "Selesaikan temuan validasi sebelum mengajukan."
                       : active.status === "published"
                         ? "Edisi ini sedang tayang di katalog publik."
                         : active.status === "archived"
                           ? "Edisi ini diarsipkan dari katalog publik. Pembeli lama tetap dapat memainkannya kembali."
                           : active.status === "paused"
                             ? `Edisi ini dijeda oleh admin${active.pausedReason ? `: ${escapeText(active.pausedReason)}` : "."}`
                             : escapeText(statusLabel(active.status))}</p>
                   <div class="studio-release-btn-stack">
                     ${pendingLocation ? '<button type="button" class="secondary" data-step="2">Kembali ke Peta</button>' : ""}
                     ${editable && canManageDraft(active) ? `<button type="button" class="primary" data-action="submit-draft" ${pendingLocation ? "disabled" : ""}>Ajukan untuk Tinjauan</button>` : editable ? "<p>Pemilik komunitas dapat mengajukan versi ini.</p>" : ""}
                     ${active.status === "published" && canManageDraft(active) ? `<button type="button" class="secondary" data-action="confirm-archive-version" data-pack="${escapeText(active.packId)}" data-version="${active.version}" data-title="${escapeText(active.pack.meta.title)}" ${busy ? "disabled" : ""}>Arsipkan Edisi</button>` : ""}
                     ${active.status === "archived" && canManageDraft(active) ? `<button type="button" class="primary" data-action="unarchive-version" data-pack="${escapeText(active.packId)}" data-version="${active.version}" data-title="${escapeText(active.pack.meta.title)}" ${busy ? "disabled" : ""}>Aktifkan Kembali</button>` : ""}
                     ${!editable && canManageDraft(active) ? `<button type="button" class="secondary" data-action="clone-next-version" ${busy ? "disabled" : ""}>Buat Versi Berikutnya (v${nextVersion})</button>` : ""}
                   </div>`}
            </section>
          </aside>
          ${team ? "" : `<div class="studio-release-dryrun">${renderInteractiveDryRunPanel(active, dryRun)}</div>`}
          ${!team && active.communitySlug ? '<div data-studio-field-playtests></div>' : ""}
        </div>
        <div class="kai-step4-callout" data-testid="kelana-step4-review-callout">
          <p><strong>✦ Tinjauan Pengalaman AI</strong> · Evaluasi 7 dimensi &amp; rencana survei tersedia di sidebar Kelana AI (terpisah dari gerbang wajib di atas).</p>
          <button type="button" class="secondary" data-action="open-kelana-review" data-testid="kelana-open-review-btn">Buka Tinjauan AI →</button>
        </div>
      </div>
      <div class="studio-stage-actions">
        <button type="button" class="studio-tool" data-step="3">← Aturan &amp; Kartu</button>
      </div>
    </div>`;
  }

  function render() {
    for (const unmount of studioPanelUnmounts.splice(0)) unmount();
    restoreZoneEdit();
    renderShell();
    if (signal.aborted) return;
    syncAssistant();
    syncFieldPlaytests();
    syncSeekPlaytest();
    syncValidationFeedback();
    if (view === "editor" && step === 3) {
      const record = currentDraft();
      const fields = root.querySelector<HTMLElement>("#st-editor-fields:not([hidden])");
      if (record && fields) {
        showStudioRuleErrors(fields, validationErrors, issue => validationMessage(issue, STEP_META[2].label, record));
      }
    }
    for (const host of root.querySelectorAll<HTMLElement>("[data-studio-provenance]")) {
      const record = reviewVersions.find(item => `${item.packId}@${item.version}` === host.dataset.studioProvenance);
      if (record && !isTeamDraft(record)) studioPanelUnmounts.push(mountPreact(host, () => renderStudioProvenance(record)));
    }
    const communityHost = root.querySelector<HTMLElement>("[data-studio-communities]");
    if (communityHost && authState?.user) {
      const initialInviteToken = pendingCommunityInvite;
      pendingCommunityInvite = "";
      const intent = communityEntryIntent;
      communityEntryIntent = undefined;
      studioPanelUnmounts.push(mountStudioCommunities(communityHost, {
        initial: communities,
        userId: authState.user.userId,
        userEmail: authState.user.email ?? "",
        versions,
        communityEarnings,
        communityPayouts,
        communityLedgers,
        initialSlug: intent?.slug,
        initialMode: intent?.mode,
        initialTab: intent?.tab,
        initialInviteToken: initialInviteToken || undefined,
        onMemberships: memberships => {
          communities = memberships;
        },
        onVersions: nextVersions => {
          versions = nextVersions;
        },
        onOpenDraft: record => {
          go("editor", record);
        },
        onCreateDraft: communitySlug => {
          preferredCommunitySlug = communitySlug;
          createAsOfficial = false;
          go("format");
        },
        onRefreshLibrary: async () => {
          const data = await apiJson<{
            versions?: StudioLibraryRecord[];
            communities?: StudioCommunity[];
            communityEarnings?: StudioEarningsRecord[];
            communityPayouts?: CommunityPayoutRequest[];
            communityLedgers?: CommunityLedgerSummary[];
            dashboard?: StudioCreatorDashboard;
          }>(
            "/api/rulebooks?role=writer",
          );
          if (!signal.aborted) {
            if (data.versions) versions = data.versions;
            if (data.communities) communities = data.communities;
            if (data.communityEarnings) communityEarnings = data.communityEarnings;
            if (data.communityPayouts) communityPayouts = data.communityPayouts;
            if (data.communityLedgers) communityLedgers = data.communityLedgers;
            if (data.dashboard) dashboard = data.dashboard;
          }
          return { versions, communities, communityEarnings, communityPayouts, communityLedgers };
        },
        onPayoutState: next => {
          communityPayouts = next.payouts;
          communityLedgers = next.ledgers;
        },
      }));
    }
    const payoutsHost = root.querySelector<HTMLElement>("[data-studio-payouts]");
    if (payoutsHost && (hasReviewAccess() || hasOfficialAccess())) {
      studioPanelUnmounts.push(mountStudioPayouts(payoutsHost));
    }
    const kelanaHost = root.querySelector<HTMLElement>("[data-studio-kelana-workspace]");
    if (kelanaHost && authState?.user) {
      const ownedCommunities = communities.filter(c => c.role === "owner");
      const userId = authState.user.userId;
      let disposed = false;
      let unmountInner: (() => void) | undefined;
      const mountWorkspace = (Workspace: typeof StudioKelanaAiWorkspaceType) => {
        if (disposed) return;
        kelanaHost.innerHTML = "";
        unmountInner = mountPreact(kelanaHost, () =>
          h(Workspace, {
            userId,
            initialSessionId: kelanaSessionId,
            ownedCommunities,
            onSessionUrlChange: (sid) => {
              kelanaSessionId = sid;
              const query = new URLSearchParams({ play: "rulebook-studio", studio: "ai-create" });
              if (sid) query.set("session", sid);
              history.replaceState(null, "", `/?${query}`);
            },
            onExitHome: () => {
              kelanaSessionId = null;
              go("home");
              void refresh();
            },
            onFallbackManual: () => {
              kelanaSessionId = null;
              go("format");
            },
            onFallbackImport: () => {
              kelanaSessionId = null;
              go("import");
            },
            onAppliedDraft: async ({ record: createdRecord, appliedCount, excludedCount, unresolvedNames }) => {
              format = createdRecord.format;
              selectedKey = `${createdRecord.packId}@${createdRecord.version}`;
              await refresh();
              const fresh = versions.find(r => r.packId === createdRecord.packId && r.version === createdRecord.version) ?? createdRecord;
              const summaryText = `${appliedCount} perubahan diterapkan ke draf pribadi${excludedCount ? ` (${excludedCount} dependensi dikecualikan)` : ""}.${unresolvedNames.length ? ` Belum terpetakan: ${unresolvedNames.join(", ")}.` : ""}`;
              go("editor", fresh, summaryText, [], 3);
              if (isTeamDraft(fresh)) {
                const firstLmId = fresh.pack.geography.landmarks[0]?.id;
                teamFocusLandmark = firstLmId;
                teamFocusTarget = { kind: "landmark", id: firstLmId, step3Tab: "challenges", nonce: ++teamFocusNonce };
                render();
              }
            },
          }));
      };
      if (loadedKelanaWorkspace) {
        mountWorkspace(loadedKelanaWorkspace);
      } else {
        kelanaHost.innerHTML = '<div class="kai-card" role="status">Memuat ruang Kelana AI…</div>';
        void import("./studio-kelana-ai").then((mod) => {
          loadedKelanaWorkspace = mod.StudioKelanaAiWorkspace;
          mountWorkspace(mod.StudioKelanaAiWorkspace);
        }, () => {
          if (!disposed) kelanaHost.innerHTML = '<p role="alert" class="rb-errors">Gagal memuat ruang Kelana AI. Muat ulang halaman.</p>';
        });
      }
      studioPanelUnmounts.push(() => {
        disposed = true;
        unmountInner?.();
      });
    }
    const teamSetup = root.querySelector<HTMLElement>("[data-studio-tabletop]");
    const teamDraft = currentLibraryRecord();
    if (teamSetup && teamDraft && isTeamDraft(teamDraft) && canTestTeamDraft(teamDraft) && authState?.user) {
      studioPanelUnmounts.push(mountPreact(teamSetup, () =>
        h(ClaimStudioPlaytest, {
          packId: teamDraft.packId, version: teamDraft.version,
          onValidationFailed: errors => {
            validationErrors = errors;
            setValidationFeedback({ state: "findings", message: "Perbaiki temuan sebelum membuka ruang uji." });
          },
        })));
    }
  }

  function restoreZoneEdit() {
    const draft = currentDraft();
    const account = authState?.user?.userId;
    if (!draft || !account || !isEditable(draft) || !isClaimStudioPack(draft.pack)) return;
    const key = zoneDraftStorageKey(account, draft.packId, draft.version);
    if (key === zoneStorageKey) return;
    zoneStorageKey = key;
    const staged = readZoneEdit(key);
    if (staged && draft.pack.geography.zones.some(zone => zone.id === staged.zoneId)) {
      step2.zoneEdit = staged;
      step2.zoneId = staged.zoneId;
      step2.subTab = "secondary";
      step2.mapMode = "zone";
    }
  }

  function renderZoneEdit(control?: string) {
    if (zoneStorageKey) writeZoneEdit(zoneStorageKey, step2.zoneEdit);
    render();
    if (control) focusField(control, "#st-zone-shape-heading");
  }

  function selectZone(id: string) {
    const draft = currentDraft();
    if (!draft || !isClaimStudioPack(draft.pack) || !draft.pack.geography.zones.some(zone => zone.id === id)) return;
    step2.zoneId = id;
    step2.drawer = null;
    step2.inspectorCollapsed = false;
    step2.mapMode = step2.zoneEdit?.zoneId === id ? "zone" : "select";
    render();
    focusField("#st-zone-shape-heading", "[data-studio-point-heading]");
  }

  function selectZoneVertex(vertex: number | null, focus = true) {
    const edit = step2.zoneEdit;
    if (!edit || (vertex !== null && (vertex < 0 || vertex >= edit.points.length))) return;
    edit.vertex = vertex;
    renderZoneEdit(focus ? "[data-zone-vertex]" : undefined);
  }

  function zoneMapOptions() {
    const visible = format === "claim-the-city" && step2.subTab === "secondary";
    return {
      zoneSelected: visible ? step2.zoneId : undefined,
      zonePreview: visible && step2.zoneEdit?.zoneId === step2.zoneId ? step2.zoneEdit : undefined,
      onSelectZone: selectZone,
      onSelectZoneVertex: selectZoneVertex,
    };
  }

  function clearBoundaryMapEdits() {
    for (const key of mapEdits.keys()) if (key.startsWith("vertex:")) mapEdits.delete(key);
    step2.saved = mapEdits.size === 0;
  }

  function renderBoundaryEdit(focusSelector?: string) {
    clearBoundaryMapEdits();
    render();
    if (focusSelector) focusField(focusSelector, "[data-studio-point-heading]");
  }

  function boundaryMapOptions() {
    const active = currentDraft();
    const edit = step2.boundaryEdit;
    const visible = Boolean(active && edit && step2.subTab === "boundary" && step2.mapMode === "boundary");
    const invalid = visible && active && edit ? validateBoundaryPolygon(edit.points, active).length > 0 : false;
    return {
      boundaryPreview: visible && edit ? { points: edit.points, vertex: edit.vertex, invalid } : undefined,
      onSelectBoundaryVertex: (index: number) => {
        if (!step2.boundaryEdit || index < 0 || index >= step2.boundaryEdit.points.length) return;
        step2.boundaryEdit.vertex = index;
        step2.vertex = index;
        renderBoundaryEdit();
      },
      onMoveBoundaryVertex: (index: number, coord: GeoCoordinate) => {
        if (!step2.boundaryEdit) return;
        if (moveBoundaryVertex(step2.boundaryEdit, index, coord)) {
          step2.vertex = step2.boundaryEdit.vertex;
          step2.gpsFeedback = `Sudut ${index + 1} dipindahkan ke (${coord.latitude}, ${coord.longitude}).`;
          step2.gpsError = "";
          renderBoundaryEdit();
        }
      },
      onInsertBoundaryVertex: (afterIndex: number, coord: GeoCoordinate) => {
        if (!step2.boundaryEdit) return;
        if (insertBoundaryVertexAfter(step2.boundaryEdit, afterIndex, coord)) {
          step2.vertex = step2.boundaryEdit.vertex;
          step2.gpsFeedback = `Sudut baru disisipkan (${step2.boundaryEdit.points.length} sudut).`;
          step2.gpsError = "";
          renderBoundaryEdit();
        }
      },
      onRemoveBoundaryVertex: (index: number) => {
        if (!step2.boundaryEdit) return;
        if (removeBoundaryVertex(step2.boundaryEdit, index)) {
          step2.vertex = step2.boundaryEdit.vertex;
          step2.gpsFeedback = `Sudut ${index + 1} dihapus (${step2.boundaryEdit.points.length} sudut).`;
          step2.gpsError = "";
          renderBoundaryEdit();
        }
      },
    };
  }

  async function handleBoundaryAction(action: string) {
    const active = currentDraft();
    if (!active || step !== 2 || !isEditable(active)) return;
    if (action === "begin") {
      step2.zoneEdit = undefined;
      step2.subTab = "boundary";
      step2.boundaryEdit = createBoundaryEdit(active.snapshot.boundaryPolygon, step2.vertex);
      step2.vertex = step2.boundaryEdit.vertex;
      step2.mapMode = "boundary";
      step2.gpsFeedback = "Mode sunting batas aktif. Seret sudut di peta atau gunakan kontrol koordinat.";
      step2.gpsError = "";
      renderBoundaryEdit("[data-boundary-select]");
      return;
    }
    const edit = step2.boundaryEdit;
    if (!edit) return;
    if (action === "cancel") {
      step2.boundaryEdit = undefined;
      step2.mapMode = "select";
      step2.gpsFeedback = "Pengeditan batas dibatalkan. Batas sebelumnya dipulihkan.";
      step2.gpsError = "";
      renderBoundaryEdit('[data-boundary-action="begin"]');
      return;
    }
    if (action === "undo") {
      if (undoBoundaryEdit(edit)) {
        step2.vertex = edit.vertex;
        step2.gpsFeedback = "Perubahan sudut batas diurungkan.";
        renderBoundaryEdit('[data-boundary-action="undo"]');
      }
      return;
    }
    if (action === "redo") {
      if (redoBoundaryEdit(edit)) {
        step2.vertex = edit.vertex;
        step2.gpsFeedback = "Perubahan sudut batas diulangi.";
        renderBoundaryEdit('[data-boundary-action="redo"]');
      }
      return;
    }
    if (action === "insert") {
      const afterIndex = edit.vertex ?? Math.max(0, edit.points.length - 1);
      if (insertBoundaryVertexAfter(edit, afterIndex)) {
        step2.vertex = edit.vertex;
        step2.gpsFeedback = `Sudut baru disisipkan (${edit.points.length} sudut).`;
        renderBoundaryEdit('[data-boundary-action="insert"]');
      }
      return;
    }
    if (action === "remove") {
      if (edit.vertex !== null && removeBoundaryVertex(edit, edit.vertex)) {
        step2.vertex = edit.vertex;
        step2.gpsFeedback = `Sudut dihapus (${edit.points.length} sudut tersisa).`;
        renderBoundaryEdit('[data-boundary-select]');
      }
      return;
    }
    if (action === "apply-coord") {
      const lat = root.querySelector<HTMLInputElement>("#ed-v-lat")?.valueAsNumber ?? NaN;
      const lng = root.querySelector<HTMLInputElement>("#ed-v-lng")?.valueAsNumber ?? NaN;
      const coord = { latitude: lat, longitude: lng };
      if (!validBoundaryCoord(coord)) {
        errorMsg = "Isi lintang (-90..90) dan bujur (-180..180) yang valid untuk sudut batas.";
        render();
        return;
      }
      if (edit.vertex !== null && moveBoundaryVertex(edit, edit.vertex, coord)) {
        step2.gpsFeedback = `Koordinat sudut ${edit.vertex + 1} diperbarui.`;
        errorMsg = "";
        renderBoundaryEdit('[data-boundary-action="apply-coord"]');
      }
      return;
    }
    if (action === "finish") {
      const issues = validateBoundaryPolygon(edit.points, active);
      if (issues.length > 0) {
        errorMsg = issues[0].message;
        renderBoundaryEdit('[data-testid="studio-boundary-issues"]');
        return;
      }
      const pack = structuredClone(active.pack);
      const snap = structuredClone(active.snapshot);
      const undoEntry = snapshotStep2Undo(active, "Sunting batas area");
      snap.boundaryPolygon = edit.points.map(p => ({ latitude: p.latitude, longitude: p.longitude }));
      syncBoundaryTransitStationsInDraft(pack, snap, step2);
      const saved = await persistStep2WithUndo(pack, snap, undoEntry, `Batas area diterapkan (${snap.boundaryPolygon.length} sudut).`);
      if (saved) {
        step2.boundaryEdit = undefined;
        step2.mapMode = "select";
        renderBoundaryEdit('[data-boundary-action="begin"]');
      }
    }
  }

  function handleBoundaryNudge(direction: string) {
    const edit = step2.boundaryEdit;
    if (!edit || edit.vertex === null) return;
    const pt = edit.points[edit.vertex];
    if (!pt) return;
    const dLat = direction === "north" ? BOUNDARY_NUDGE_STEP : direction === "south" ? -BOUNDARY_NUDGE_STEP : 0;
    const dLng = direction === "east" ? BOUNDARY_NUDGE_STEP : direction === "west" ? -BOUNDARY_NUDGE_STEP : 0;
    const next = roundCoord({ latitude: pt.latitude + dLat, longitude: pt.longitude + dLng });
    if (moveBoundaryVertex(edit, edit.vertex, next)) {
      step2.gpsFeedback = `Sudut ${edit.vertex + 1} digeser ke (${next.latitude}, ${next.longitude}).`;
      renderBoundaryEdit(`[data-boundary-nudge="${direction}"]`);
    }
  }

  function changeZoneCoordinate(coord: GeoCoordinate, forceAppend = false, focus?: string) {
    const edit = step2.zoneEdit;
    if (!edit || edit.zoneId !== step2.zoneId || !validZoneCoordinate(coord)) return;
    const vertex = forceAppend || edit.vertex === null ? edit.points.length : edit.vertex;
    if (vertex >= MAX_CLAIM_ZONE_VERTICES) return;
    const points = edit.points.slice();
    points[vertex] = coord;
    changeZoneEdit(edit, { points, vertex });
    errorMsg = "";
    renderZoneEdit(focus);
  }

  async function handleZoneEdit(action: string) {
    const active = currentDraft();
    if (!active || step !== 2 || !isEditable(active) || !isClaimStudioPack(active.pack)) return;
    if (action === "resume" && step2.zoneEdit) {
      selectZone(step2.zoneEdit.zoneId);
      return;
    }
    const zoneId = step2.zoneId;
    if (!zoneId) return;
    if (action === "begin" && !step2.zoneEdit) {
      const points = openedZoneRing(studioZoneShapes(active.snapshot).find(shape => shape.zoneId === zoneId));
      step2.zoneEdit = { zoneId, points, vertex: points.length ? 0 : null, tool: points.length ? "select" : "append", undo: [] };
      step2.mapMode = "zone";
      renderZoneEdit("#st-zone-shape-heading");
      return;
    }
    const edit = step2.zoneEdit;
    if (!edit || edit.zoneId !== zoneId) return;
    const focus = `[data-zone-edit="${action}"]`;
    if (action === "append" || action === "move" || action === "select") {
      edit.tool = action;
      step2.mapMode = "zone";
      renderZoneEdit(focus);
    } else if (action === "cancel") {
      step2.zoneEdit = undefined;
    step2.boundaryEdit = undefined;
      step2.mapMode = "select";
      errorMsg = "";
      renderZoneEdit('[data-zone-edit="begin"]');
    } else if (action === "coordinates") {
      const latitude = root.querySelector<HTMLInputElement>("#ed-zone-vertex-lat")?.valueAsNumber ?? NaN;
      const longitude = root.querySelector<HTMLInputElement>("#ed-zone-vertex-lng")?.valueAsNumber ?? NaN;
      if (!validZoneCoordinate({ latitude, longitude })) {
        errorMsg = "Isi lintang dan bujur yang valid sebelum menerapkan sudut.";
        renderZoneEdit("#ed-zone-vertex-lat");
        return;
      }
      changeZoneCoordinate({ latitude, longitude }, false, focus);
    } else if (action === "undo") {
      const previous = edit.undo.pop();
      if (!previous) return;
      edit.points = previous.points;
      edit.vertex = previous.vertex;
      renderZoneEdit(focus);
    } else if (action === "remove" && edit.vertex !== null) {
      const points = edit.points.filter((_, index) => index !== edit.vertex);
      changeZoneEdit(edit, { points, vertex: points.length ? Math.min(edit.vertex, points.length - 1) : null });
      renderZoneEdit("[data-zone-vertex]");
    } else if (action === "insert" && edit.vertex !== null && edit.points.length >= 2 && edit.points.length < MAX_CLAIM_ZONE_VERTICES) {
      const [a, b] = [edit.points[edit.vertex], edit.points[(edit.vertex + 1) % edit.points.length]];
      const points = edit.points.slice();
      const vertex = edit.vertex + 1;
      points.splice(vertex, 0, { latitude: (a.latitude + b.latitude) / 2, longitude: (a.longitude + b.longitude) / 2 });
      changeZoneEdit(edit, { points, vertex });
      renderZoneEdit("[data-zone-vertex]");
    } else if (action === "finish" && edit.points.length >= 3) {
      const snapshot = structuredClone(active.snapshot);
      const shapes = studioZoneShapes(snapshot).filter(shape => shape.zoneId !== zoneId);
      snapshot.claimZonePolygons = [...shapes, { zoneId, ring: [...edit.points, { ...edit.points[0] }] }];
      const undo = snapshotStep2Undo(active, "Batas zona");
      if (await persistStep2WithUndo(structuredClone(active.pack), snapshot, undo, "Batas zona tersimpan.")) {
        step2.zoneEdit = undefined;
    step2.boundaryEdit = undefined;
        step2.mapMode = "select";
        renderZoneEdit('[data-zone-edit="begin"]');
      }
    }
  }

  function updateAssistantPins() {
    const open = assistant?.open.value ?? false;
    const pins = assistant?.previewPins.value ?? [];
    const hovered = assistant?.hoveredOpId.value ?? null;
    if (studioMapHandle && step === 2) {
      if (open && pins.length > 0) {
        studioMapHandle.setPoiCandidates(pins.map(p => ({ osmId: p.osmId, latitude: p.latitude, longitude: p.longitude })), hovered);
      } else {
        studioMapHandle.setPoiCandidates(
          step2.drawer === "osm-pois" ? poiDrawer?.candidates.value ?? [] : [],
          step2.drawer === "osm-pois" ? poiDrawer?.selected.value ?? null : null,
        );
      }
    }
    // Live subtle highlight on targeted editor surfaces for pending/hovered AI proposals
    const highlights = new Set(open ? (assistant?.highlightTargetIds.value ?? []) : []);
    for (const el of root.querySelectorAll<HTMLElement>("[data-ai-preview]")) {
      if (!el.closest("#st-claim-team-fields")) delete el.dataset.aiPreview;
    }
    if (highlights.size > 0) {
      if (highlights.has("meta") && step === 1) {
        const card = root.querySelector<HTMLElement>("#ed-meta-title")?.closest<HTMLElement>(".rb-card");
        if (card) card.dataset.aiPreview = "true";
      }
      if (step === 2 && step2.selected && highlights.has(step2.selected.id)) {
        const inspector = root.querySelector<HTMLElement>('[data-testid="step2-inspector"]');
        if (inspector) inspector.dataset.aiPreview = "true";
      }
    }
    // Keep header button pending count badge & aria-expanded synced live
    const trigger = root.querySelector<HTMLButtonElement>('[data-action="studio-assistant"]');
    if (trigger) {
      trigger.setAttribute("aria-expanded", String(open));
      const pending = assistant?.pendingTotal.value ?? 0;
      let badge = trigger.querySelector<HTMLElement>(".studio-ai-trigger-badge");
      if (pending > 0) {
        if (!badge) {
          badge = document.createElement("span");
          badge.className = "studio-ai-trigger-badge";
          trigger.append(badge);
        }
        badge.textContent = String(pending);
        badge.setAttribute("aria-label", `${pending} usulan menunggu`);
      } else {
        badge?.remove();
      }
    }
    // Keep Claim v2 live map/inspector props refreshed when preview pins or highlight IDs change
    const rec = currentLibraryRecord();
    const teamSlot = root.querySelector<HTMLElement>("#st-claim-team-fields");
    if (view === "editor" && rec && isTeamDraft(rec) && teamSlot && !teamSlot.hidden) {
      renderTeamAuthoring(teamSlot, rec);
    }
  }

  function destroyFieldPlaytests() {
    fieldPlaytests?.unmount?.();
    fieldPlaytests?.element.remove();
    fieldPlaytests = undefined;
  }

  function destroySeekPlaytest() {
    seekPlaytest?.unmount?.();
    seekPlaytest?.element.remove();
    seekPlaytest = undefined;
  }

  function syncSeekPlaytest() {
    const record = currentDraft();
    if (view !== "editor" || step !== 4 || authRequired || !record || isClaimStudioPack(record.pack)) {
      destroySeekPlaytest();
      return;
    }
    const hostName = authState?.user?.displayName?.trim() || record.pack.meta.byline || "Kreator";
    const key = `${selectedKey}:${hostName}`;
    if (seekPlaytest && seekPlaytest.key !== key) destroySeekPlaytest();
    const slot = root.querySelector("[data-studio-seek-playtest]");
    if (!slot) return;
    if (seekPlaytest) {
      slot.append(seekPlaytest.element);
      return;
    }
    const element = document.createElement("div");
    const unmount = mountSeekPlaytestSetup(element, {
      packId: record.packId,
      version: record.version,
      hostName,
      saveIfDirty: async () => step2.saved && await flushDirtyFormIfNeeded(),
      onValidationFailed: (errors) => {
        validationErrors = errors;
        errorMsg = "";
        validationFeedback = { state: "findings", message: "Perbaiki temuan berikut sebelum membuka ruang uji draf." };
        render();
      },
    });
    seekPlaytest = { key, element, unmount };
    slot.append(element);
  }

  function syncFieldPlaytests() {
    const record = currentDraft();
    if (view !== "editor" || authRequired || !record?.communitySlug) {
      destroyFieldPlaytests();
      return;
    }
    const canCreate = isEditable(record);
    const key = `${selectedKey}:${canCreate}`;
    if (fieldPlaytests && fieldPlaytests.key !== key) destroyFieldPlaytests();
    const slot = root.querySelector("[data-studio-field-playtests]");
    if (!slot) return;
    if (fieldPlaytests) {
      slot.append(fieldPlaytests.element);
      return;
    }
    const mounted = { key, element: document.createElement("div"), unmount: undefined as (() => void) | undefined };
    fieldPlaytests = mounted;
    slot.append(mounted.element);
    mounted.element.innerHTML = '<p role="status">Memuat uji lapangan…</p>';
    void import("./studio-field-playtests").then(({ mountStudioFieldPlaytests }) => {
      if (signal.aborted || fieldPlaytests !== mounted) return;
      mounted.unmount = mountStudioFieldPlaytests(mounted.element, {
        packId: record.packId,
        version: record.version,
        format: record.format,
        canCreate,
        saveIfDirty: async () => step2.saved && await flushDirtyFormIfNeeded(),
        openRoom: (roomFormat, roomCode) => {
          const playRoute = roomFormat === "claim-the-city" ? "rulebook-claim" : "rulebook-seek";
          location.assign(`/?play=${playRoute}&room=${encodeURIComponent(roomCode)}`);
        },
      });
    }).catch(() => {
      if (fieldPlaytests !== mounted || signal.aborted) return;
      mounted.element.innerHTML = '<p role="alert">Uji lapangan belum bisa dimuat. Muat ulang halaman untuk mencoba lagi.</p>';
    });
  }

  function computeCanvasSelection(record: StudioLibraryRecord): StudioCanvasSelection | null {
    if (isTeamDraft(record)) {
      const id = teamSelectedLandmarkId ?? teamFocusLandmark;
      const lm = id ? record.pack.geography.landmarks.find(l => l.id === id) : undefined;
      return lm ? { id: lm.id, label: lm.name || lm.id, kind: "landmark" } : null;
    }
    if (step === 2 && step2.selected) {
      const sel = step2.selected;
      if (sel.kind === "landmark" && isClaimStudioPack(record.pack)) {
        const lm = record.pack.geography.landmarks.find(l => l.id === sel.id);
        return lm ? { id: lm.id, label: lm.name || lm.id, kind: "landmark" } : null;
      }
      if (sel.kind === "station") {
        const st = record.snapshot.stations.find(s => s.id === sel.id);
        return st ? { id: st.id, label: st.name || st.id, kind: "station" } : null;
      }
      if (sel.kind === "poi") {
        const poi = record.snapshot.pois.find(p => p.id === sel.id);
        return poi ? { id: poi.id, label: poi.name || poi.id, kind: "poi" } : null;
      }
    }
    if (step === 3 && isClaimStudioPack(record.pack)) {
      const target = claimStep3.challengeTarget;
      const lm = record.pack.geography.landmarks.find(l => l.id === target);
      if (lm) return { id: lm.id, label: lm.name || lm.id, kind: "landmark" };
    }
    if (step === 3 && !isClaimStudioPack(record.pack) && seekStep3.subTab === "book" && seekStep3.editingQuestionIndex !== null) {
      const fam = seekStep3.family;
      if (fam === "photo" || fam === "matching" || fam === "measuring" || fam === "tentacles") {
        const item = record.pack.investigationBook.families[fam]?.items[seekStep3.editingQuestionIndex];
        if (item) return { id: item.id, label: item.label, kind: "question", family: fam };
      }
    }
    return null;
  }

  function destroyAssistant() {
    assistant?.dispose();
    stopAssistant?.();
    stopAssistant = undefined;
    assistant = undefined;
    assistantKey = "";
    assistantDock.hidden = true;
    assistantDock.remove();
    const workspace = root.querySelector<HTMLElement>(".studio-workspace");
    if (workspace) {
      delete workspace.dataset.aiOpen;
      delete workspace.dataset.aiDesktopOpen;
      delete workspace.dataset.aiMobileOpen;
    }
  }

  function layoutAssistant() {
    const isDesktop = window.innerWidth >= DESKTOP_AI_MIN_WIDTH;
    const open = assistant ? (isDesktop ? desktopAssistantOpen : mobileAssistantExplicitOpen) : false;
    if (assistant && assistant.open.peek() !== open) assistant.open.value = open;
    const workspace = root.querySelector<HTMLElement>(".studio-workspace");
    if (assistant && workspace && assistantDock.parentElement !== workspace) {
      workspace.append(assistantDock);
    }
    const prevDesktopOpen = workspace?.dataset.aiDesktopOpen === "true";
    if (workspace) {
      if (assistant && desktopAssistantOpen) workspace.dataset.aiDesktopOpen = "true";
      else delete workspace.dataset.aiDesktopOpen;
      if (assistant && mobileAssistantExplicitOpen) workspace.dataset.aiMobileOpen = "true";
      else delete workspace.dataset.aiMobileOpen;
      if (assistant && open && isDesktop) workspace.dataset.aiOpen = "true";
      else delete workspace.dataset.aiOpen;
    }
    // CSS media queries control desktop vs tablet/phone visibility with zero resize-frame lag!
    assistantDock.hidden = !assistant || (!desktopAssistantOpen && !mobileAssistantExplicitOpen);
    root.querySelector('[data-action="studio-assistant"]')?.setAttribute("aria-expanded", String(open));
    updateAssistantPins();
    if (prevDesktopOpen !== Boolean(assistant && desktopAssistantOpen)) {
      requestAnimationFrame(() => studioMapHandle?.resize());
    }
  }

  function toggleAssistant(open: boolean, remember = true) {
    if (!assistant) return;
    const isDesktop = window.innerWidth >= DESKTOP_AI_MIN_WIDTH;
    if (isDesktop) {
      desktopAssistantOpen = open;
      if (remember) writeAiPref(open ? "open" : "closed");
    } else {
      mobileAssistantExplicitOpen = open;
    }
    assistant.open.value = open;
    layoutAssistant();
    if (open) {
      focusField("#st-ai-heading");
      if (!assistant.loaded.peek()) void assistant.refresh(true).catch(() => {});
    } else {
      focusField('[data-action="studio-assistant"]');
    }
  }

  async function openAssistantMap() {
    const source = assistant;
    if (!(await flushDirtyFormIfNeeded())) throw new Error("Simpan perubahan aturan sebelum membuka peta.");
    if (!source || source !== assistant) throw new Error("Buka kembali draf sebelum membuka peta.");
    if (step !== 2) {
      step = 2;
      setValidationFeedback(null);
      render();
      focusField("#st-ai-heading");
    }
  }

  async function manualAssistantPin(place: StudioResolvedPinpoint) {
    await openAssistantMap();
    const anyRec = currentLibraryRecord();
    if (!anyRec) throw new Error("Buka kembali draf untuk menandai lokasi.");
    if (window.innerWidth < DESKTOP_AI_MIN_WIDTH && assistant) {
      mobileAssistantExplicitOpen = false;
      assistant.open.value = false;
    }
    if (isTeamDraft(anyRec)) {
      if (!canEditTeamDraft(anyRec)) throw new Error("Draf ini tidak dapat disunting.");
      teamAssistantPinName = place.name;
      statusMsg = `Ketuk peta untuk menandai posisi ${place.name}.`;
      render();
      focusField('[data-map-mode="add"]');
      return;
    }
    const current = currentDraft();
    if (!current || !isEditable(current) || step2.mapFailed) throw new Error("Muat kembali peta untuk menandai lokasi.");
    if (isClaimStudioPack(current.pack) && !current.pack.geography.zones.length) throw new Error("Tambahkan zona di peta terlebih dahulu.");
    step2.mapMode = "add";
    step2.assistantPinName = place.name;
    step2.subTab = isClaimStudioPack(current.pack) ? "primary" : "secondary";
    step2.drawer = null;
    step2.editingChallenges = false;
    render();
    focusField('[data-map-mode="add"]');
  }

  function handleAssistantJump(target: KelanaOperationJumpTarget | NonNullable<KelanaReviewFinding["jumpTarget"]>) {
    const rec = currentLibraryRecord();
    if (!rec) return;
    if (window.innerWidth < DESKTOP_AI_MIN_WIDTH && assistant?.open.peek()) {
      mobileAssistantExplicitOpen = false;
      assistant.open.value = false;
    }
    if (isTeamDraft(rec)) {
      if (target.id && (target.kind === "landmark" || target.kind === "challenge")) {
        teamFocusLandmark = target.id;
        teamSelectedLandmarkId = target.id;
        teamFocusTarget = {
          kind: "landmark",
          id: target.id,
          step3Tab: target.step === 3 ? "challenges" : undefined,
          nonce: ++teamFocusNonce,
        };
      } else if (target.kind === "boundary") {
        teamFocusTarget = { kind: "boundary", nonce: ++teamFocusNonce };
      }
    } else if (target.kind === "landmark" || target.kind === "poi" || target.kind === "station") {
      if (target.id) {
        step2.selected = { kind: target.kind, id: target.id };
        step2.editingChallenges = false;
      }
    } else if (target.kind === "challenge" && isClaimStudioPack(rec.pack)) {
      const targetKey = "targetKey" in target && target.targetKey ? target.targetKey : undefined;
      if (targetKey && targetKey !== "backup" && targetKey !== "hand") {
        step2.selected = { kind: "landmark", id: targetKey };
        step2.editingChallenges = target.step === 2;
        claimStep3.challengeTarget = targetKey;
      } else if (targetKey) {
        claimStep3.challengeTarget = targetKey;
      }
      if (target.id) {
        const list = claimChallengeItems(rec.pack, claimStep3.challengeTarget);
        const idx = list.findIndex(item => item.id === target.id);
        if (idx >= 0) claimStep3.editingChallengeIndex = idx;
      }
    } else if (target.kind === "question" && !isClaimStudioPack(rec.pack)) {
      seekStep3.subTab = "book";
      if ("family" in target && target.family) {
        seekStep3.family = target.family;
        if (target.id) {
          const items = rec.pack.investigationBook.families[target.family]?.items ?? [];
          const idx = items.findIndex(item => item.id === target.id);
          if (idx >= 0) seekStep3.editingQuestionIndex = idx;
        }
      }
    }
    step = target.step;
    setValidationFeedback(null);
    render();
    if (target.step === 1 && target.kind === "meta") focusField("#ed-meta-title");
  }

  function openKelanaEdit(input: Omit<KelanaPrefillRequest, "nonce">) {
    const rec = currentLibraryRecord();
    if (!rec) return;
    assistantRecordSignal.value = rec;
    assistantPrefill.value = { ...input, nonce: ++kelanaEditNonce };
    if (!assistant) syncAssistant();
    if (assistant) {
      if (window.innerWidth >= DESKTOP_AI_MIN_WIDTH) desktopAssistantOpen = true;
      else mobileAssistantExplicitOpen = true;
      assistant.open.value = true;
      layoutAssistant();
      if (input.mode === "review") focusField("#st-ai-heading");
      else focusField("#st-ai-composer", "#st-ai-heading");
    }
  }

  function syncAssistant() {
    const record = currentLibraryRecord();
    if (view !== "editor" || !record || authRequired || !authState?.user) {
      destroyAssistant();
      return;
    }
    const editable = isTeamDraft(record) ? canEditTeamDraft(record) : isEditable(record);
    const prevEditable = assistantEditableSignal.peek();
    assistantRecordSignal.value = record;
    assistantEditableSignal.value = editable;
    assistantStepSignal.value = step;
    assistantSelectionSignal.value = computeCanvasSelection(record);
    const key = `${authState.user.userId}:${record.packId}@${record.version}`;
    if (key !== assistantKey) {
      destroyAssistant();
      assistantKey = key;
      mobileAssistantExplicitOpen = false;
      desktopAssistantOpen = Boolean(editable && readAiPref() !== "closed");
      const isDesktop = window.innerWidth >= DESKTOP_AI_MIN_WIDTH;
      lastViewportWasDesktop = isDesktop;
      const defaultOpen = isDesktop ? desktopAssistantOpen : false;
      const state = createKelanaSidebarState(record.packId, record.version, defaultOpen);
      assistant = state;
      void state.refresh(false).catch(() => {});
      const unmount = mountPreact(assistantDock, () =>
        h(StudioKelanaSidebar, {
          state,
          recordSignal: assistantRecordSignal,
          editableSignal: assistantEditableSignal,
          stepSignal: assistantStepSignal,
          selectionSignal: assistantSelectionSignal,
          prefillSignal: assistantPrefill,
          onClose: () => toggleAssistant(false),
          onFlushDirty: async () => flushDirtyFormIfNeeded(),
          onDraftUpdated: async (updatedRecord, info) => {
            versions = versions.map(item =>
              item.packId === updatedRecord.packId && item.version === updatedRecord.version ? updatedRecord : item,
            );
            assistantRecordSignal.value = updatedRecord;
            teamDraftEdits = undefined;
            formDirty = false;
            mapEdits.clear();
            step2.saved = true;
            if (info.message) statusMsg = info.message;
            await refresh();
            render();
          },
          onJump: handleAssistantJump,
          onManualPin: manualAssistantPin,
          onShowMap: openAssistantMap,
          onOpenSession: (sid) => {
            kelanaSessionId = sid;
            go("ai-create");
          },
        }),
      );
      const stopPreview = effect(updateAssistantPins);
      stopAssistant = () => { stopPreview(); unmount(); };
    } else if (prevEditable && !editable) {
      // Transitioned into read-only (e.g. submitted/archived): collapse by default while keeping read-only toggle available.
      desktopAssistantOpen = false;
      mobileAssistantExplicitOpen = false;
      if (assistant) assistant.open.value = false;
    }
    layoutAssistant();
  }

  function focusField(selector: string, fallback?: string) {
    (root.querySelector<HTMLElement>(selector) ?? (fallback ? root.querySelector<HTMLElement>(fallback) : null))?.focus();
  }

  function writableClaimItems(pack: ClaimRulebookPack, target: string) {
    if (target === "backup") return pack.challenges.backupPool;
    if (target === "hand") return pack.challenges.challengeHandPool ??= [];
    return pack.challenges.landmarkChallenges[target] ??= [];
  }

  function renderTeamAuthoring(slot: HTMLElement, record: StudioTeamDraftRecord) {
    const aiOpen = Boolean(assistant?.open.peek());
    const previewPins = aiOpen ? (assistant?.previewPins.peek() ?? []) : [];
    const hoveredPreviewId = aiOpen ? (assistant?.hoveredOpId.peek() ?? null) : null;
    const highlightIds = aiOpen ? (assistant?.highlightTargetIds.peek() ?? []) : [];
    renderPreact(h(ClaimTeamAuthoring, {
      key: selectedKey,
      record: teamDraftEdits ?? record,
      editable: canEditTeamDraft(record) && !savingForm,
      showAnswers: !record.isOfficial || hasOfficialAccess(),
      step,
      focusLandmark: teamFocusLandmark,
      focusTarget: teamFocusTarget,
      aiOpen,
      previewPins,
      hoveredPreviewId,
      highlightIds,
      validationErrors,
      assistantPinName: teamAssistantPinName,
      onAssistantPinPlaced() {
        teamAssistantPinName = undefined;
        renderTeamAuthoring(slot, record);
      },
      transitCatalog: step2.transitCatalog,
      transitStatus: step2.transitStatus,
      onEnsureTransitCatalog: ensureTransitCatalog,
      onRetryTransitCatalog() {
        step2.transitStatus = "idle";
        ensureTransitCatalog();
      },
      onCuratePois: (request) => apiJson("/api/rulebooks/studio/curate-pois", request),
      statusMsg,
      saving: savingForm || busy,
      onOpenStep(nextStep, focus) {
        if (focus) {
          teamFocusTarget = { ...focus, nonce: ++teamFocusNonce };
          if (focus.kind === "landmark" && focus.id) {
            teamFocusLandmark = focus.id;
            teamSelectedLandmarkId = focus.id;
          }
        }
        step = nextStep;
        render();
      },
      onSelectLandmark(id) {
        if (teamSelectedLandmarkId === id) return;
        teamSelectedLandmarkId = id;
        const latest = currentLibraryRecord();
        if (latest && isTeamDraft(latest)) {
          assistantSelectionSignal.value = computeCanvasSelection(latest);
        }
      },
      onChange(next) {
        teamDraftEdits = next;
        formDirty = true;
        setValidationFeedback(null);
        renderTeamAuthoring(slot, record);
      },
      onOpenKelanaEdit(req) {
        if (!formDirty) {
          openKelanaEdit(req);
          return;
        }
        void (async () => {
          await flushDirtyFormIfNeeded();
          openKelanaEdit(req);
        })();
      },
    }), slot);
    syncSplitWidths(slot.querySelector<HTMLElement>(".studio-map-editor"));
  }

  function renderShell() {
    if (signal.aborted) return;
    syncOpenAccordions();
    const selected = currentLibraryRecord();
    const active = selected && !isTeamDraft(selected) ? selected : undefined;
    const teamDraft = view === "editor" && selected && isTeamDraft(selected) ? selected : undefined;
    if (!root.querySelector("#st-header-slot")) {
      root.innerHTML = `<section class="rb-shell studio-shell" aria-label="Studio Kreator">
        <p id="st-validation-announcement" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></p>
        <div id="st-header-slot"></div>
        <div class="studio-workspace">
          <div class="studio-editor-main">
            <div id="st-stepper-slot"></div>
            <div id="st-body-slot">
              <div id="st-step-heading"></div>
              <div id="st-map-slot" hidden></div>
              <div id="st-editor-fields"></div>
              <div id="st-claim-team-fields" hidden></div>
            </div>
          </div>
        </div>
      </section>`;
    }
    const editorRecord = teamDraft ?? active;
    const editor = view === "editor" && !!editorRecord && !authRequired;
    const editorShell = editor;
    root.querySelector(".studio-shell")!.classList.toggle("studio-shell-editor", editorShell);
    root.querySelector(".studio-shell")!.classList.toggle("studio-shell-library", view !== "review" && !editorShell);
    renderPreact(editorShell ? null : h(AccountChip, {
      auth: authState,
      onOpenAccount: () => openStudioAccount("open-account"),
      onOpenAuth: () => openStudioAccount("open-auth"),
    }), mastSlot);
    const headerSlot = root.querySelector<HTMLElement>("#st-header-slot")!;
    const stepperSlot = root.querySelector<HTMLElement>("#st-stepper-slot")!;
    const stepHeading = root.querySelector<HTMLElement>("#st-step-heading")!;
    const mapSlot = root.querySelector<HTMLElement>("#st-map-slot")!;
    const bodySlot = root.querySelector<HTMLElement>("#st-editor-fields")!;
    const teamSlot = root.querySelector<HTMLElement>("#st-claim-team-fields")!;
    if (teamDraft && editor) root.querySelector<HTMLElement>("#st-body-slot")!.dataset.testid = "studio-claim-team-draft";
    else delete root.querySelector<HTMLElement>("#st-body-slot")!.dataset.testid;
    teamSlot.hidden = !editor || !teamDraft || (step !== 2 && step !== 3);
    if (!teamDraft || !editor) renderPreact(null, teamSlot);
    mapSlot.hidden = !editor || Boolean(teamDraft) || step !== 2;
    stepHeading.hidden = !editor;
    bodySlot.hidden = editor && (step === 2 || Boolean(teamDraft) && step === 3);
    const heading = {
      home: "Studio Kreator", "ai-create": "Kelana AI", format: "Pilih format permainan", template: "Pilih templat", import: "Impor game",
      community: "Komunitas", payouts: "Pencairan Komunitas",
      editor: selected?.pack.meta.title ?? "Editor draf", review: hasReviewAccess() ? "Panel Admin" : "Tinjauan Editorial",
    }[view];
    const saveInfo = editorSaveStatusInfo();
    const backButton = view === "home" ? '<button type="button" class="secondary studio-back-btn" data-nav="back">‹ Katalog</button>'
      : `<button type="button" class="secondary studio-back-btn" data-studio-view="${view === "template" ? "format" : view === "import" ? "template" : "home"}">${view === "template" ? "‹ Pilih format" : view === "import" ? "‹ Pilih templat" : "‹ Studio"}</button>`;
    const feedback = !editor ? `${statusMsg ? `<p role="status">${escapeText(statusMsg)}</p>` : ""}${errorMsg ? `<p role="alert" class="rb-errors">${escapeText(errorMsg)}</p>` : ""}
      ${view === "import" ? '<section class="studio-validation-feedback" data-import-feedback aria-label="Masalah impor" hidden><p></p><div data-validation-issues></div></section>' : ""}` : "";

    headerSlot.innerHTML = editorShell ? `<header class="studio-heading">
      <div class="studio-titlebar">
        ${backButton}
        <div class="studio-draft-ident">
          ${editorRecord ? `<span class="studio-format-mark">${formatHeroCardSvg(editorRecord.format)}</span>` : ""}
          <div class="studio-ident-copy"><h2 id="studio-page-heading" tabindex="-1">${escapeText(heading)}</h2>
          ${editorRecord ? `<p class="studio-context">${escapeText(formatLabels[editorRecord.format])} · v${editorRecord.version}${editorRecord.isOfficial ? " · Edisi Resmi" : editorRecord.communitySlug ? ` · ${escapeText(draftCommunity(editorRecord)?.name ?? editorRecord.communitySlug)}` : ""}</p>` : ""}</div>
        </div>
      </div>
      <div class="rb-actions studio-header-bar">
        ${editorRecord ? `<div class="studio-version-state">${editorRecord.isOfficial ? '<span class="rb-badge" data-testid="studio-official-badge">Edisi Resmi</span>' : ""}<span class="studio-version-badge" data-version-state="${escapeText(editorRecord.status)}">${escapeText(statusLabel(editorRecord.status))}</span>
        ${(teamDraft ? canEditTeamDraft(teamDraft) : isEditable(editorRecord)) ? `<span class="studio-save-pill" data-testid="studio-save-status" data-save-state="${saveInfo.state}" role="status">${saveInfo.text}</span>` : '<span class="studio-readonly">Hanya lihat</span>'}</div>` : ""}
        ${editor && editorRecord && authState?.user ? '<button type="button" class="secondary studio-ai-trigger" data-action="studio-assistant" aria-controls="st-ai-dock" aria-expanded="false"><span aria-hidden="true">✦</span> Kelana AI</button>' : ""}
        ${renderAccountChip(authState)}
      </div>
      ${feedback}
    </header>` : `<header class="page-header">
      <h1 class="page-title" id="studio-page-heading" tabindex="-1">${escapeText(heading)}</h1>
      <div class="page-header-actions">
        ${backButton}
        ${view === "review" ? '<button type="button" class="secondary" data-nav="catalog">Katalog Publik</button>' : ""}
      </div>
    </header>
    ${view === "template" || view === "import" ? `<p class="studio-context">${escapeText(formatLabels[format])}</p>` : ""}
    ${feedback}`;

    if (!editor) {
      stepperSlot.innerHTML = "";
      destroyPoiDrawer();
      destroyStep2Map();
      mapSlot.replaceChildren();
    }

    if (authRequired && view !== "review") {
      bodySlot.innerHTML = `<div class="rb-card" data-testid="studio-auth-gate">
        <h3>Masuk untuk membuka Studio Kreator</h3>
        <p>Masuk dengan email untuk menyimpan draf, publikasi, dan pendapatan kreator di semua perangkat.</p>
        <div class="rb-actions">
          <button type="button" class="primary" data-auth-action="open-studio-auth">Masuk dengan Email</button>
          <button type="button" class="secondary" data-nav="back">‹ Kembali ke Katalog</button>
        </div>
      </div>`;
      return;
    }

    if (!editor || !editorRecord) {
      bodySlot.innerHTML = view === "review" ? renderReview() : view !== "editor" ? renderEntry()
        : loading ? '<p role="status">Memuat draf…</p>' : '<p role="status">Versi draf ini tidak tersedia. Buka Draf Saya untuk memilih versi lain.</p>';
      return;
    }

    stepperSlot.innerHTML = renderStepper(editorRecord);
    stepHeading.innerHTML = `<div class="studio-stage-heading">
      <h3 id="st-current-step-heading" tabindex="-1">${escapeText(STEP_META[step - 1].label)}</h3>
      ${!isEditable(editorRecord) && canManageDraft(editorRecord) ? '<p>Buat versi baru dari Draf &amp; Info untuk menyunting.</p>' : ""}
      ${statusMsg && step !== 3 ? `<p class="studio-stage-status" role="status">${escapeText(statusMsg)}</p>` : ""}
      ${errorMsg ? `<p role="alert" class="rb-errors">${escapeText(errorMsg)}</p>` : ""}
    </div>`;

    if (teamDraft) {
      bodySlot.innerHTML = step === 1 ? renderStep1(teamDraft) : step === 4 ? renderStep4(teamDraft) : "";
      renderTeamAuthoring(teamSlot, teamDraft);
      return;
    }
    if (!active) return;

    if (step === 2) {
      bodySlot.replaceChildren();
      ensureTransitCatalog();
      const editable = isEditable(active);
      const draftKey = `${active.packId}@${active.version}`;
      const layersSlot = mapSlot.querySelector<HTMLElement>("#st-step2-layers");
      const listSlot = mapSlot.querySelector<HTMLElement>("#st-step2-list");
      const topSlot = mapSlot.querySelector<HTMLElement>("#st-step2-top");
      const mapHost = mapSlot.querySelector<HTMLElement>("#st-map-host");
      const fallbackEl = mapSlot.querySelector<HTMLElement>("#st-map-fallback");
      const bottomSlot = mapSlot.querySelector<HTMLElement>("#st-step2-bottom");

      const pointErrors = collectStudioPointErrors(active, validationErrors, step2.boundaryEdit?.points);
      if (layersSlot && listSlot && topSlot && mapHost && fallbackEl && bottomSlot && studioMapKey === draftKey) {
        const editorEl = mapSlot.querySelector<HTMLElement>(".studio-map-editor");
        const sourceEl = mapSlot.querySelector<HTMLElement>(".studio-map-source");
        const sideEl = mapSlot.querySelector<HTMLElement>(".studio-map-side");
        if (editorEl) {
          editorEl.dataset.leftCollapsed = String(step2.leftRailCollapsed);
          syncSplitWidths(editorEl);
        }
        if (sourceEl) sourceEl.dataset.collapsed = String(step2.leftRailCollapsed);
        if (sideEl) sideEl.dataset.inspectorCollapsed = String(step2.inspectorCollapsed);
        layersSlot.innerHTML = renderStep2Layers(active, step2, pointErrors);
        listSlot.innerHTML = renderStep2RailList(active, step2, pointErrors);
        topSlot.innerHTML = renderStep2Top(step2, editable);
        bottomSlot.innerHTML = renderStep2Bottom(active, step2, editable, claimStep3, pointErrors);
        const sourceTabs = mapSlot.querySelector<HTMLElement>("#st-source-tabs")!;
        sourceTabs.innerHTML = renderStudioSources(step2, editable);
        const transit = mapSlot.querySelector<HTMLElement>("#st-transit-source")!;
        transit.hidden = step2.drawer !== "transit";
        if (!transit.hidden) transit.innerHTML = renderBuiltInTransitPanel(active, step2, editable);
        restoreOpenAccordions(bottomSlot);
        restoreMapFields();
        mapHost.hidden = step2.mapFailed;
        fallbackEl.hidden = !step2.mapFailed;
        syncPoiDrawer(active);
        if (!step2.mapFailed) {
          studioMapHandle?.update({
            record: active,
            mode: step2.mapMode,
            editable,
            selectedTarget: ensureStep2Selection(active, step2),
            transitStations: buildTransitOverlayPins(active, step2),
            errorBadges: pointErrors.byKey,
            ...zoneMapOptions(),
            ...boundaryMapOptions(),
            onToggleTransitStation: (stationId) => {
              void handleToggleTransitStation(stationId);
            },
            onSelectTarget: handleStep2SelectTarget,
            onMoveTarget: handleStep2MoveTarget,
            onMapClick: handleStep2MapClick,
          });
          studioMapHandle?.resize();
        }
        return;
      }

      destroyPoiDrawer();
      destroyStep2Map();
      studioMapKey = draftKey;
      mapSlot.innerHTML = renderStep2View(active, step2, editable, claimStep3, pointErrors);
      syncSplitWidths(mapSlot.querySelector<HTMLElement>(".studio-map-editor"));
      restoreOpenAccordions(mapSlot);
      restoreMapFields();
      syncPoiDrawer(active);
      if (!step2.mapFailed) {
        const freshHost = mapSlot.querySelector<HTMLElement>("#st-map-host");
        if (freshHost) void mountStep2Map(freshHost, active, draftKey);
      }
      return;
    }

    destroyPoiDrawer();
    bodySlot.innerHTML = step === 1 ? renderStep1(active) : step === 3 ? renderStep3(active) : renderStep4(active);
    restoreOpenAccordions(bodySlot);
  }

  function applyFormEdits(active: StudioVersionRecord): { pack: StudioPack; snapshot: GeoSnapshot } {
    const updatedSnapshot: GeoSnapshot = structuredClone(active.snapshot);
    const updatedPack: StudioPack = structuredClone(active.pack);

    const metaTitle = root.querySelector<HTMLInputElement>("#ed-meta-title")?.value.trim();
    if (metaTitle) updatedPack.meta.title = metaTitle;
    const metaByline = root.querySelector<HTMLInputElement>("#ed-meta-byline")?.value.trim();
    if (metaByline) updatedPack.meta.byline = metaByline;
    const metaCity = root.querySelector<HTMLInputElement>("#ed-meta-city")?.value.trim();
    if (metaCity) updatedPack.meta.cityLabel = metaCity;
    const metaSummary = root.querySelector<HTMLTextAreaElement>("#ed-meta-summary")?.value;
    if (metaSummary !== undefined) updatedPack.meta.summary = metaSummary;
    const metaPriceEl = root.querySelector<HTMLInputElement>("#ed-meta-price");
    if (active.isOfficial) {
      updatedPack.meta.isOfficial = true;
      updatedPack.meta.priceIdr = 0;
    } else if (metaPriceEl) {
      updatedPack.meta.priceIdr = Number(metaPriceEl.value || 0);
    }

    if (isClaimStudioPack(updatedPack)) {
      const minpEl = root.querySelector<HTMLInputElement>("#ed-claim-minp");
      if (minpEl) updatedPack.session.minPlayers = Number(minpEl.value || 1);
      const maxpEl = root.querySelector<HTMLInputElement>("#ed-claim-maxp");
      if (maxpEl) updatedPack.session.maxPlayers = Number(maxpEl.value || 4);
      const teamEl = root.querySelector<HTMLSelectElement>("#ed-claim-team");
      if (teamEl) updatedPack.session.teamMode = teamEl.value as "ffa" | "teams";
      const durEl = root.querySelector<HTMLInputElement>("#ed-claim-duration");
      if (durEl) updatedPack.session.durationMs = Number(durEl.value || 90) * 60_000;
      const locksEl = root.querySelector<HTMLInputElement>("#ed-claim-solo-locks");
      const zonesEl = root.querySelector<HTMLInputElement>("#ed-claim-solo-zones");
      if (updatedPack.session.soloTargets) {
        if (locksEl) updatedPack.session.soloTargets.lockedLandmarks = Number(locksEl.value || 4);
        if (zonesEl) updatedPack.session.soloTargets.distinctZones = Number(zonesEl.value || 2);
      }
      const fpEl = root.querySelector<HTMLSelectElement>("#ed-claim-fail-policy");
      if (fpEl) updatedPack.claiming.multiplayerFailPolicy = fpEl.value as "cooldown_ms" | "burned_for_player";
      const cdEl = root.querySelector<HTMLInputElement>("#ed-claim-cooldown");
      if (cdEl) updatedPack.claiming.failCooldownMs = Number(cdEl.value || 5) * 60_000;
      const handEl = root.querySelector<HTMLInputElement>("#ed-claim-hand");
      if (handEl) updatedPack.tacticalDeck.maxHandSize = Number(handEl.value || 2);
      const rewardDrawEl = root.querySelector<HTMLInputElement>("#ed-claim-reward-draw");
      if (rewardDrawEl) {
        updatedPack.tacticalDeck.claimRewardDrawCount = rewardDrawEl.value ? Number(rewardDrawEl.value) : undefined;
      }
      const cdeckEnabledEl = root.querySelector<HTMLSelectElement>("#ed-cdeck-enabled");
      if (cdeckEnabledEl) updatedPack.tacticalDeck.enabled = cdeckEnabledEl.value === "true";
      const cdeckMaxcEl = root.querySelector<HTMLInputElement>("#ed-cdeck-maxc");
      if (cdeckMaxcEl) updatedPack.tacticalDeck.maxActiveCursesPerTarget = Math.max(1, Number(cdeckMaxcEl.value || 1));
      const lmName = root.querySelector<HTMLInputElement>("#ed-claim-landmark-name")?.value.trim();
      if (lmName && updatedPack.geography.landmarks[0]) {
        updatedPack.geography.landmarks[0].name = lmName;
      }
    } else {
      const minpEl = root.querySelector<HTMLInputElement>("#ed-seek-minp");
      if (minpEl) updatedPack.session.minPlayers = Number(minpEl.value || 2);
      const maxpEl = root.querySelector<HTMLInputElement>("#ed-seek-maxp");
      if (maxpEl) updatedPack.session.maxPlayers = Number(maxpEl.value || 4);
      const rgpEl = root.querySelector<HTMLSelectElement>("#ed-regroup-policy");
      if (rgpEl) updatedPack.session.regroupPolicy = rgpEl.value as HideSeekRegroupPolicy;
      const repEl = root.querySelector<HTMLSelectElement>("#ed-repeat-mode");
      if (repEl) updatedPack.investigationBook.repeatCostMode = repEl.value as HideSeekRepeatCostMode;
      const zoneEl = root.querySelector<HTMLInputElement>("#ed-zone");
      if (zoneEl) updatedPack.geography.hidingZoneRadiusMeters = Number(zoneEl.value || 400);
      const headEl = root.querySelector<HTMLInputElement>("#ed-head");
      if (headEl) updatedPack.timers.headStartMs = Number(headEl.value || 25) * 60_000;
      const searchEl = root.querySelector<HTMLInputElement>("#ed-search");
      if (searchEl) updatedPack.timers.searchLimitMs = Number(searchEl.value || 60) * 60_000;
      const regroupEl = root.querySelector<HTMLInputElement>("#ed-regroup");
      if (regroupEl) updatedPack.timers.regroupLimitMs = Number(regroupEl.value || 30) * 60_000;
      const handEl = root.querySelector<HTMLInputElement>("#ed-hand");
      if (handEl) updatedPack.deck.baseHandLimit = Number(handEl.value || 5);
      const maxCursesEl = root.querySelector<HTMLInputElement>("#ed-max-curses");
      if (maxCursesEl) updatedPack.deck.maxActiveBlockingCurses = Number(maxCursesEl.value || 1);
      const famEnabledEl = root.querySelector<HTMLSelectElement>("#ed-fam-enabled");
      const famDrawEl = root.querySelector<HTMLInputElement>("#ed-fam-draw");
      const famKeepEl = root.querySelector<HTMLInputElement>("#ed-fam-keep");
      const existingFam = updatedPack.investigationBook.families[seekStep3.family];
      if (existingFam && (famEnabledEl || famDrawEl || famKeepEl)) {
        if (famEnabledEl) existingFam.enabled = famEnabledEl.value === "true";
        if (famDrawEl) existingFam.drawCount = Math.max(1, Number(famDrawEl.value || 2));
        if (famKeepEl) existingFam.keepCount = Math.max(1, Math.min(existingFam.drawCount, Number(famKeepEl.value || 1)));
      }
      const stationName = step === 2 ? root.querySelector<HTMLInputElement>("#ed-station-name")?.value.trim() : undefined;
      if (stationName && updatedSnapshot.stations[0]) {
        updatedSnapshot.stations[0].name = stationName;
      }
    }

    return { pack: updatedPack, snapshot: updatedSnapshot };
  }

  function updateLiveCardPreview() {
    const slot = root.querySelector<HTMLElement>('[data-testid="live-card-preview"]');
    if (!slot) return;
    slot.innerHTML =
      format === "claim-the-city"
        ? renderClaimLiveCardPreview(root, claimStep3)
        : renderSeekLiveCardPreview(root, seekStep3);
  }

  function updateStep1CatalogPreview() {
    const preview = root.querySelector<HTMLElement>('[data-testid="step1-catalog-preview"]');
    if (!preview) return;
    const title = root.querySelector<HTMLInputElement>("#ed-meta-title")?.value.trim();
    const byline = root.querySelector<HTMLInputElement>("#ed-meta-byline")?.value.trim();
    const city = root.querySelector<HTMLInputElement>("#ed-meta-city")?.value.trim();
    const price = Number(root.querySelector<HTMLInputElement>("#ed-meta-price")?.value ?? 0);
    const summary = root.querySelector<HTMLTextAreaElement>("#ed-meta-summary")?.value;
    const setField = (name: string, text: string) => {
      const el = preview.querySelector<HTMLElement>(`[data-preview-field="${name}"]`);
      if (el) el.textContent = text;
    };
    if (title !== undefined) setField("title", title || "Judul Paket");
    if (byline !== undefined) setField("byline", byline || "Kreator");
    if (city !== undefined) setField("city", city || "Wilayah");
    setField("price", formatPriceLabel(price));
    if (summary !== undefined) setField("summary", summary || "Ringkasan singkat paket permainanmu.");
  }

  function captureEditingChallengeCommonFields() {
    if (!claimStep3.editingChallengeDraft) return;
    const title = root.querySelector<HTMLInputElement>("#ed-chal-title")?.value;
    const notes = root.querySelector<HTMLTextAreaElement>("#ed-chal-notes")?.value;
    const hint = root.querySelector<HTMLTextAreaElement>("#ed-chal-hint")?.value;
    const explanation = root.querySelector<HTMLTextAreaElement>("#ed-chal-explanation")?.value;
    const est = root.querySelector<HTMLInputElement>("#ed-chal-estimate")?.valueAsNumber;
    const rev = root.querySelector<HTMLInputElement>("#ed-chal-reviewed")?.checked;
    if (title !== undefined) claimStep3.editingChallengeDraft.title = title;
    if (notes !== undefined) claimStep3.editingChallengeDraft.verificationNotes = notes;
    if (hint !== undefined) claimStep3.editingChallengeDraft.hint = hint;
    if (explanation !== undefined) claimStep3.editingChallengeDraft.learningExplanation = explanation;
    if (est !== undefined && Number.isFinite(est)) claimStep3.editingChallengeDraft.estimatedSeconds = est;
    if (rev !== undefined) claimStep3.editingChallengeDraft.reviewed = rev;
  }

  function captureEditingCardCommonFields() {
    if (format === "claim-the-city" && claimStep3.editingCardDraft) {
      const title = root.querySelector<HTMLInputElement>("#ed-ccard-title")?.value;
      const desc = root.querySelector<HTMLInputElement>("#ed-ccard-desc")?.value;
      const copies = root.querySelector<HTMLInputElement>("#ed-ccard-copies")?.valueAsNumber;
      if (title !== undefined) claimStep3.editingCardDraft.title = title;
      if (desc !== undefined) claimStep3.editingCardDraft.description = desc;
      if (copies !== undefined && Number.isFinite(copies)) claimStep3.editingCardDraft.copies = copies;
    } else if (format === "hide-and-seek" && seekStep3.editingCardDraft) {
      const title = root.querySelector<HTMLInputElement>("#ed-card-title")?.value;
      const desc = root.querySelector<HTMLInputElement>("#ed-card-desc")?.value;
      const copies = root.querySelector<HTMLInputElement>("#ed-card-copies")?.valueAsNumber;
      if (title !== undefined) seekStep3.editingCardDraft.title = title;
      if (desc !== undefined) seekStep3.editingCardDraft.description = desc;
      if (copies !== undefined && Number.isFinite(copies)) seekStep3.editingCardDraft.copies = copies;
    }
  }

  root.addEventListener("input", (event) => {
    const target = event.target as HTMLElement | null;
    if (!target || !target.id) return;
    const selected = currentLibraryRecord();
    if (view === "editor" && step === 1 && target.id.startsWith("ed-meta-") &&
        selected && isTeamDraft(selected) && canEditTeamDraft(selected)) {
      formDirty = true;
      updateEditorSavePill();
    }
    if (target instanceof HTMLInputElement && target.id === "st-title" && !packIdManual) {
      const nextSlug = slugifyPackTitle(target.value);
      const idInput = root.querySelector<HTMLInputElement>("#st-pack-id");
      if (idInput) idInput.value = nextSlug;
      const preview = root.querySelector<HTMLElement>('[data-testid="slug-preview"]');
      if (preview) preview.textContent = nextSlug;
      return;
    }
    if (target instanceof HTMLInputElement && target.id === "st-pack-id") {
      const trimmed = target.value.trim();
      packIdManual = trimmed.length > 0;
      const preview = root.querySelector<HTMLElement>('[data-testid="slug-preview"]');
      if (preview) preview.textContent = trimmed || slugifyPackTitle(root.querySelector<HTMLInputElement>("#st-title")?.value ?? "");
      return;
    }
    if (target instanceof HTMLInputElement && (target.id === "st-transit-search" || target.id === "st-point-search")) {
      const pos = target.selectionStart ?? target.value.length;
      if (target.id === "st-transit-search") {
        step2.transitQuery = target.value;
        step2.transitPage = 0;
      } else {
        step2.pointQuery = target.value;
        step2.pointPage = 0;
      }
      render();
      const refreshed = root.querySelector<HTMLInputElement>(`#${target.id}`);
      if (refreshed) {
        refreshed.focus();
        refreshed.setSelectionRange(pos, pos);
      }
      return;
    }
    if ((target instanceof HTMLInputElement || target instanceof HTMLSelectElement) && target.closest("[data-point-fields]") && !target.closest("[data-zone-shape]")) {
      const key = mapEditKey();
      const fields = mapEdits.get(key) ?? new Map<string, string>();
      fields.set(target.id, target instanceof HTMLInputElement && target.type === "checkbox"
        ? String(target.checked) : target.value);
      mapEdits.set(key, fields);
      step2.saved = false;
      updateMapSaveLabel();
      return;
    }
    if (view === "editor" && AUTO_SAVE_FIELD_IDS.has(target.id)) {
      const active = currentLibraryRecord();
      if (active && (isTeamDraft(active) ? canEditTeamDraft(active) : isEditable(active))) {
        formDirty = true;
        updateEditorSavePill();
      }
    }
    if (target.id.startsWith("ed-meta-")) {
      updateStep1CatalogPreview();
    }
    if (target.id.startsWith("ed-card-") || target.id.startsWith("ed-curse-") || target.id.startsWith("ed-ccard-")) {
      updateLiveCardPreview();
    }
  }, { signal });

  root.addEventListener("change", (event) => {
    if (event.target instanceof HTMLSelectElement && event.target.id === "st-import-community") {
      importCommunitySlug = event.target.value;
      return;
    }
    if (event.target instanceof HTMLSelectElement && event.target.matches("[data-zone-vertex]")) {
      selectZoneVertex(event.target.value === "" ? null : Number(event.target.value));
      return;
    }
    if (event.target instanceof HTMLSelectElement && event.target.matches("[data-boundary-select]")) {
      if (step2.boundaryEdit) {
        const idx = Number(event.target.value);
        if (Number.isInteger(idx) && idx >= 0 && idx < step2.boundaryEdit.points.length) {
          step2.boundaryEdit.vertex = idx;
          step2.vertex = idx;
          renderBoundaryEdit("[data-boundary-select]");
        }
      }
      return;
    }
    const target = event.target as HTMLElement | null;
    if (target && target.id && view === "editor" && AUTO_SAVE_FIELD_IDS.has(target.id)) {
      const active = currentLibraryRecord();
      if (active && (isTeamDraft(active) ? canEditTeamDraft(active) : isEditable(active))) {
        formDirty = true;
        updateEditorSavePill();
      }
    }
    if (target instanceof HTMLSelectElement && target.id === "st-template") {
      const selected = templates.find(item => item.packId === target.value);
      const help = root.querySelector("#st-template-help");
      if (help) help.textContent = selected?.description ?? "";
    }
    if (target instanceof HTMLSelectElement && target.id === "st-community") {
      const isOfficialChoice = hasOfficialAccess() && target.value === "__official__";
      const community = isOfficialChoice ? undefined : communities.find(item => item.slug === target.value && item.role === "owner");
      const lockedFree = isOfficialChoice;
      const price = root.querySelector<HTMLInputElement>("#st-price");
      const byline = root.querySelector<HTMLInputElement>("#st-byline");
      if (price) {
        if (lockedFree && !price.readOnly) price.dataset.individualPrice = price.value;
        price.value = lockedFree ? "0" : (price.readOnly ? (price.dataset.individualPrice ?? "30000") : price.value);
        price.readOnly = lockedFree;
      }
      if (byline) byline.value = isOfficialChoice ? "Kelana Ria" : community?.name ?? authState?.user?.displayName ?? "Kreator Kelana";
      const help = root.querySelector("#st-price-help");
      if (help) {
        help.textContent = isOfficialChoice
          ? "Edisi resmi selalu gratis (Rp0)."
          : community
            ? "Setelah terbit, edisi komunitas bisa gratis (Rp0) atau dijual sekali beli (kredit 85% masuk saldo komunitas)."
            : "Setelah terbit, paket bisa dijual sekali beli di katalog.";
      }
    }
    if (target instanceof HTMLSelectElement && target.id === "st-team-owner") {
      const isOfficialChoice = hasOfficialAccess() && target.value === "__official__";
      const community = isOfficialChoice ? undefined : communities.find(item => item.slug === target.value && item.role === "owner");
      const price = root.querySelector<HTMLInputElement>("#st-team-price");
      const byline = root.querySelector<HTMLInputElement>("#st-team-byline");
      if (price) {
        if (isOfficialChoice && !price.readOnly) price.dataset.individualPrice = price.value;
        price.value = isOfficialChoice ? "0" : (price.readOnly ? (price.dataset.individualPrice ?? "0") : price.value);
        price.readOnly = isOfficialChoice;
      }
      if (byline) byline.value = isOfficialChoice ? "Kelana Ria" : community?.name ?? authState?.user?.displayName ?? "";
      const help = root.querySelector("#st-team-price-help");
      if (help) {
        help.textContent = isOfficialChoice
          ? "Edisi resmi selalu gratis (Rp0)."
          : community
            ? "Isi 0 untuk gratis atau tentukan harga sekali beli (kredit 85% masuk saldo komunitas)."
            : "Isi 0 untuk gratis atau tentukan harga sekali beli di katalog.";
      }
    }
    if (target instanceof HTMLSelectElement && target.id === "st-transit-filter") {
      step2.transitFilter = target.value as Step2State["transitFilter"];
      step2.transitPage = 0;
      render();
      root.querySelector<HTMLSelectElement>("#st-transit-filter")?.focus({ preventScroll: true });
      return;
    }
    if (
      target instanceof HTMLSelectElement &&
      (target.id.startsWith("ed-curse-") || target.id.startsWith("ed-ccard-")) &&
      target.id !== "ed-curse-clear" &&
      target.id !== "ed-ccard-prim"
    ) {
      updateLiveCardPreview();
      return;
    }
    if (target instanceof HTMLSelectElement && target.id === "ed-card-prim") {
      captureEditingCardCommonFields();
      seekStep3.cardPrimitive = target.value as HideSeekCardEffect["primitive"];
      render();
      return;
    }
    if (target instanceof HTMLSelectElement && target.id === "ed-curse-clear") {
      captureEditingCardCommonFields();
      seekStep3.curseClearType = target.value as CurseClearCondition["type"];
      render();
      return;
    }
    if (target instanceof HTMLSelectElement && target.id === "ed-chal-target") {
      claimStep3.challengeTarget = target.value;
      claimStep3.editingChallengeIndex = null;
      claimStep3.editingChallengeDraft = null;
      if (target.value !== "backup") {
        step2.selected = { kind: "landmark", id: target.value };
      }
      render();
      return;
    }
    if (target instanceof HTMLSelectElement && target.id === "ed-chal-prim") {
      captureEditingChallengeCommonFields();
      claimStep3.challengePrimitive = target.value as ClaimChallengePrimitive["primitive"];
      render();
      return;
    }
    if (target instanceof HTMLSelectElement && target.id === "ed-ccard-prim") {
      captureEditingCardCommonFields();
      claimStep3.cardPrimitive = target.value as ClaimCardEffect["primitive"];
      render();
      return;
    }
    if (target instanceof HTMLSelectElement && target.id === "dry-seek-anchor") {
      dryRun.seekAnchorId = target.value;
      render();
      return;
    }
    if (target instanceof HTMLSelectElement && target.id === "dry-seek-pos") {
      dryRun.seekSeekerPosId = target.value;
      render();
      return;
    }
    if (target instanceof HTMLSelectElement && target.id === "dry-seek-clue") {
      dryRun.seekClueKey = target.value;
      render();
      return;
    }
    if (target instanceof HTMLSelectElement && target.id === "dry-claim-landmark") {
      dryRun.claimLandmarkId = target.value;
      dryRun.claimVariantId = "";
      resetClaimPreview(false);
      render();
      return;
    }
    if (target instanceof HTMLSelectElement && target.id === "dry-claim-variant") {
      dryRun.claimVariantId = target.value;
      resetClaimPreview(false);
      render();
      return;
    }
    if (target instanceof HTMLInputElement && target.id === "st-json-file") {
      const file = target.files?.[0];
      if (!file) return;
      void file.text().then((text) => {
        if (signal.aborted || view !== "import") return;
        jsonBuffer = text;
        const area = root.querySelector<HTMLTextAreaElement>("#st-json-text");
        if (area) area.value = text;
        statusMsg = `Berkas ${file.name} dimuat. Klik Impor & Validasi JSON untuk menyimpan.`;
        render();
      });
    }
  }, { signal });

  root.addEventListener("click", (event) => {
    const btn = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>("button");
    if (!btn || busy || savingMap || savingForm) return;
    if (handleReviewButton(btn)) return;
    if (btn.dataset.authAction) return openStudioAccount(btn.dataset.authAction);
    if (btn.dataset.nav === "back") return onBack();
    if (btn.dataset.nav === "catalog") {
      history.pushState(null, "", "/catalog");
      window.dispatchEvent(new PopStateEvent("popstate"));
      return;
    }
    const chosenFormat = btn.dataset.format ?? btn.dataset.quickstartFormat;
    if (chosenFormat === "hide-and-seek" || chosenFormat === "claim-the-city") {
      format = chosenFormat;
      go("template");
      return;
    }
    if (btn.dataset.communityEntry === "create" || btn.dataset.communityEntry === "invite") {
      communityEntryIntent = { mode: btn.dataset.communityEntry };
      go("community");
      return;
    }
    if (btn.dataset.communityFinanceSlug) {
      communityEntryIntent = { mode: "overview", slug: btn.dataset.communityFinanceSlug, tab: "finance" };
      go("community");
      return;
    }
    if (btn.dataset.communityEntrySlug) {
      communityEntryIntent = { mode: "overview", slug: btn.dataset.communityEntrySlug };
      go("community");
      return;
    }
    if (btn.dataset.homeOwnerFilter) {
      homeOwnerFilter = btn.dataset.homeOwnerFilter;
      render();
      root.querySelector<HTMLButtonElement>(`button[data-home-owner-filter="${CSS.escape(homeOwnerFilter)}"]`)?.focus();
      return;
    }
    if (btn.dataset.studioView) {
      const nextView = btn.dataset.studioView as StudioView;
      if (view === "editor" && formDirty) {
        void (async () => {
          if (!(await flushDirtyFormIfNeeded())) return;
          go(nextView);
        })();
        return;
      }
      go(nextView);
      return;
    }
    if (btn.dataset.draft) {
      const draft = versions.find(record => `${record.packId}@${record.version}` === btn.dataset.draft);
      if (draft) go("editor", draft);
      return;
    }
    if (btn.dataset.step) {
      const nextStep = Number(btn.dataset.step) as StudioStep;
      if (nextStep >= 1 && nextStep <= 4) {
        void (async () => {
          if (formDirty) {
            const ok = await flushDirtyFormIfNeeded();
            if (!ok) return;
          }
          if (nextStep !== step) {
            statusMsg = "";
            setValidationFeedback(null);
          }
          step = nextStep;
          render();
          root.querySelector<HTMLButtonElement>(".rb-step-active")?.focus();
        })();
      }
      return;
    }
    if (btn.dataset.action === "studio-assistant" && assistant) {
      toggleAssistant(!assistant.open.value);
      return;
    }
    if (btn.dataset.action === "open-landmark-challenges") {
      void (async () => {
        if (!(await flushDirtyFormIfNeeded())) return;
        step2.subTab = "primary";
        step2.mapMode = "select";
        step2.inspectorCollapsed = false;
        step2.editingChallenges = true;
        step = 2;
        errorMsg = "";
        setValidationFeedback(null);
        render();
        focusField("#ed-chal-target", "#st-current-step-heading");
      })();
      return;
    }
    if (btn.dataset.jumpPath) {
      const jumpPath = btn.dataset.jumpPath;
      const jumpZone = btn.dataset.jumpZone;
      void (async () => {
        if (formDirty) {
          const ok = await flushDirtyFormIfNeeded();
          if (!ok) return;
        }
        const record = currentLibraryRecord();
        if (record && isTeamDraft(record)) {
          const lmIndex = /geography\.landmarks\[(\d+)\]/.exec(jumpPath);
          const poiIndex = /snapshot\.pois\[(\d+)\]/.exec(jumpPath);
          const lmId = lmIndex ? record.pack.geography.landmarks[Number(lmIndex[1])]?.id : undefined;
          const poiId = poiIndex ? record.snapshot.pois[Number(poiIndex[1])]?.id : undefined;
          teamFocusLandmark = lmId;
          step = teamValidationStep(jumpPath);
          if (step === 2) {
            if (lmId) teamFocusTarget = { kind: "landmark", id: lmId, nonce: ++teamFocusNonce };
            else if (poiId) teamFocusTarget = { kind: "poi", id: poiId, nonce: ++teamFocusNonce };
            else if (jumpPath.startsWith("snapshot.startPoint")) teamFocusTarget = { kind: "start", nonce: ++teamFocusNonce };
            else teamFocusTarget = { kind: "boundary", nonce: ++teamFocusNonce };
          } else if (step === 3) {
            if (lmId || /\.challenge\b/.test(jumpPath)) {
              teamFocusTarget = { kind: "landmark", id: lmId, step3Tab: "challenges", nonce: ++teamFocusNonce };
            } else if (jumpPath === "session.tacticalDeckPreset") {
              teamFocusTarget = { kind: "deck", step3Tab: "deck", nonce: ++teamFocusNonce };
            } else {
              teamFocusTarget = { kind: "session", step3Tab: "session", nonce: ++teamFocusNonce };
            }
          }
          setValidationFeedback(null);
          render();
          const selector = step === 1 ? "#ed-meta-title"
            : step === 2
              ? (lmId || poiId || jumpPath.startsWith("snapshot.startPoint")) ? "#st-team-location-name" : "#st-team-boundary"
              : (lmId || /\.challenge\b/.test(jumpPath)) ? "#st-team-challenges" : "#st-team-rules";
          requestAnimationFrame(() => {
            const field = step === 3 ? studioRuleTarget(root.querySelector("#st-claim-team-fields") ?? root, jumpPath) : undefined;
            if (field?.matches("input, select, textarea")) field.focus();
            else focusField(selector, "#st-current-step-heading");
          });
          return;
        }
        const verify = btn.hasAttribute("data-field-verification");
        const target = resolveValidationJump(jumpPath, format, verify);
        setValidationFeedback(null);
        step = target.step;
        if (target.step2Tab) {
          step2.mapMode = "select";
          step2.inspectorCollapsed = false;
          step2.editingChallenges = target.focusSelector === "#ed-chal-target" || target.focusSelector === "#ed-chal-notes";
          const active = currentDraft();
          step2.subTab = target.step2Tab;
          step2.drawer = null;
          const index = Number(/\[(\d+)\]/.exec(jumpPath)?.[1] ?? 0);
          if (active && target.step2Tab === "primary") {
            const pack = active.pack;
            const claim = isClaimStudioPack(pack);
            if (claim && /^challenges\.(?:backupPool|challengeHandPool)/i.test(jumpPath)) {
              const firstLm = pack.geography.landmarks[0];
              if (firstLm && step2.selected?.kind !== "landmark") {
                step2.selected = { kind: "landmark", id: firstLm.id };
              }
              claimStep3.challengeTarget = /challengeHandPool/i.test(jumpPath) ? "hand" : "backup";
            } else {
              const lmMatch = /landmarkChallenges\.([^[]+)/.exec(jumpPath);
              const matchedLm = claim && lmMatch ? pack.geography.landmarks.find(l => l.id === lmMatch[1]) : undefined;
              const point = claim ? (matchedLm ?? pack.geography.landmarks[index]) : active.snapshot.stations[index];
              if (point) {
                step2.selected = { kind: claim ? "landmark" : "station", id: point.id };
                if (claim) claimStep3.challengeTarget = point.id;
              }
            }
          }
          if (active && target.step2Tab === "pois" && active.snapshot.pois[index]) {
            step2.selected = { kind: "poi", id: active.snapshot.pois[index].id };
          }
          if (active && verify && step2.editingChallenges && isClaimStudioPack(active.pack)) {
            const items = claimChallengeItems(active.pack, claimStep3.challengeTarget);
            const item = items[index];
            claimStep3.editingChallengeIndex = item ? index : null;
            claimStep3.editingChallengeDraft = item ? structuredClone(item) : null;
            if (item) claimStep3.challengePrimitive = item.payload.primitive;
          }
          if (active && target.step2Tab === "secondary") {
            if (isClaimStudioPack(active.pack)) {
              step2.zoneId = active.pack.geography.zones.find(zone => zone.id === jumpZone || zone.name === jumpZone)?.id ??
                active.pack.geography.zones[index]?.id ?? null;
              step2.mapMode = step2.zoneEdit?.zoneId === step2.zoneId ? "zone" : "select";
            }
            else if (active.snapshot.pois[index]) step2.selected = { kind: "poi", id: active.snapshot.pois[index].id };
          }
          if (active && target.step2Tab === "start") step2.selected = { kind: "start", id: active.snapshot.startPoint.id };
          if (active && target.step2Tab === "boundary") step2.vertex = active.snapshot.boundaryPolygon[index] ? index : null;
        }
        if (target.seekSubTab) seekStep3.subTab = target.seekSubTab;
        if (verify && target.focusSelector === "#ed-photo-field-note") {
          const active = currentDraft();
          const index = Number(/\[(\d+)\]/.exec(jumpPath)?.[1] ?? -1);
          if (active && !isClaimStudioPack(active.pack)) {
            const item = active.pack.investigationBook.families.photo?.items[index];
            seekStep3.family = "photo";
            seekStep3.editingQuestionIndex = item ? index : null;
            seekStep3.editingQuestionDraft = item ? structuredClone(item) : null;
          }
        }
        if (target.claimSubTab) claimStep3.subTab = target.claimSubTab;
        render();
        const field = step === 3 ? studioRuleTarget(root.querySelector("#st-editor-fields") ?? root, jumpPath) : undefined;
        if (field?.matches("input, select, textarea")) field.focus();
        else if (target.focusSelector || target.step2Tab) {
          const el = root.querySelector<HTMLElement>(target.focusSelector ?? "[data-studio-point-heading]");
          el?.focus();
        }
      })();
      return;
    }
    if (btn.dataset.dryAction) {
      const active = currentDraft();
      if (!active) return;
      const dryAction = btn.dataset.dryAction;
      if (dryAction === "run-seek-clue" && !isClaimStudioPack(active.pack)) {
        dryRun.seekAnchorId = root.querySelector<HTMLSelectElement>("#dry-seek-anchor")?.value ?? dryRun.seekAnchorId;
        dryRun.seekSeekerPosId = root.querySelector<HTMLSelectElement>("#dry-seek-pos")?.value ?? dryRun.seekSeekerPosId;
        dryRun.seekClueKey = root.querySelector<HTMLSelectElement>("#dry-seek-clue")?.value ?? dryRun.seekClueKey;
        dryRun.seekClueOutput = evaluateSeekDryRunClue(active.pack, active, dryRun);
        render();
        return;
      }
      if (dryAction === "open-claim-test" && isClaimStudioPack(active.pack)) {
        dryRun.claimLandmarkId =
          root.querySelector<HTMLSelectElement>("#dry-claim-landmark")?.value ?? dryRun.claimLandmarkId;
        dryRun.claimVariantId = root.querySelector<HTMLSelectElement>("#dry-claim-variant")?.value ?? dryRun.claimVariantId;
        resetClaimPreview(true);
        render();
        return;
      }
      if (dryAction === "dry-shot-tier") {
        dryRun.claimShotTier = btn.dataset.tier === "bold" ? "bold" : "standard";
        render();
        return;
      }
      if (dryAction === "start-claim-timer") {
        dryRun.claimTimedDeadline = Date.now() + Number(btn.dataset.dryLimit);
        dryRun.claimTestResult = "";
        render();
        window.clearInterval(dryClock);
        dryClock = window.setInterval(updateDryClock, 250);
        updateDryClock();
        return;
      }
      if (dryAction === "submit-claim-test" && isClaimStudioPack(active.pack)) {
        dryRun.claimTestResult = evaluateClaimDryRunAnswer(active.pack, dryRun, root);
        render();
        return;
      }
    }
    const transitModeBtn = btn.dataset.transitMode as StudioTransitMode | undefined;
    if (transitModeBtn) {
      const nextEnabled = !step2.enabledTransitModes[transitModeBtn];
      step2.enabledTransitModes[transitModeBtn] = nextEnabled;
      render();
      const active = currentDraft();
      if (active && isEditable(active) && step2.transitCatalog) {
        const undoEntry = snapshotStep2Undo(active, `Ubah moda ${transitModeBtn.toUpperCase()}`);
        const pack = structuredClone(active.pack);
        const snap = structuredClone(active.snapshot);
        syncModeStationsInDraft(pack, snap, step2, transitModeBtn, nextEnabled);
        void persistStep2WithUndo(
          pack,
          snap,
          undoEntry,
          `Moda ${transitModeBtn.toUpperCase()} ${nextEnabled ? "diaktifkan" : "dinonaktifkan"} (${snap.stations.length} stasiun).`,
        );
      } else {
        render();
      }
      return;
    }
    if (btn.dataset.toggleTransitId) {
      void handleToggleTransitStation(btn.dataset.toggleTransitId);
      return;
    }
    if (btn.dataset.mapAction === "discard-local") {
      if (!mapEdits.delete(mapEditKey())) return;
      step2.saved = mapEdits.size === 0;
      saveFailed = false;
      errorMsg = "";
      statusMsg = "Perubahan detail dibatalkan.";
      render();
      focusField("[data-studio-point-heading]", "#st-current-step-heading");
      return;
    }
    if (btn.dataset.mapAction === "open-points-drawer") {
      step2.inspectorCollapsed = false;
      step2.leftRailCollapsed = false;
      step2.drawer = "points";
      render();
      root.querySelector<HTMLElement>("#st-point-search")?.focus();
      return;
    }
    if (btn.dataset.mapAction === "toggle-left-rail") {
      step2.leftRailCollapsed = !step2.leftRailCollapsed;
      if (step2.leftRailCollapsed && step2.drawer) step2.drawer = null;
      render();
      studioMapHandle?.resize();
      focusField('[data-map-action="toggle-left-rail"]');
      return;
    }
    if (btn.dataset.mapAction === "toggle-inspector") {
      step2.inspectorCollapsed = !step2.inspectorCollapsed;
      render();
      studioMapHandle?.resize();
      focusField('[data-map-action="toggle-inspector"]');
      return;
    }
    if (btn.dataset.mapMode) {
      step2.mapMode = btn.dataset.mapMode as StudioMapMode;
      if (step2.mapMode !== "add") step2.assistantPinName = undefined;
      if (step2.mapMode === "add") step2.editingChallenges = false;
      if (step2.mapMode === "add" && (step2.subTab === "start" || step2.subTab === "boundary" ||
          (format === "claim-the-city" && step2.subTab === "secondary"))) step2.subTab = "primary";
      render();
      root.querySelector<HTMLButtonElement>(`[data-map-mode="${step2.mapMode}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (btn.dataset.zoneEdit) {
      void handleZoneEdit(btn.dataset.zoneEdit);
      return;
    }
    if (btn.dataset.boundaryAction) {
      void handleBoundaryAction(btn.dataset.boundaryAction);
      return;
    }
    if (btn.dataset.boundaryNudge) {
      handleBoundaryNudge(btn.dataset.boundaryNudge);
      return;
    }
    if (btn.dataset.mapTab) {
      step2.editingChallenges = false;
      step2.inspectorCollapsed = false;
      step2.subTab = btn.dataset.mapTab as Step2State["subTab"];
      step2.mapMode = "select";
      if (step2.subTab === "secondary" && format === "claim-the-city") {
        step2.zoneId = step2.zoneEdit?.zoneId ?? step2.zoneId;
        if (step2.zoneEdit) step2.mapMode = "zone";
      }
      if (step2.subTab === "boundary" && step2.boundaryEdit) {
        step2.mapMode = "boundary";
      }
      step2.assistantPinName = undefined;
      step2.pointQuery = "";
      step2.pointPage = 0;
      openAccordions.delete("coord-inspector");
      const active = currentDraft();
      if (active && step2.subTab === "start") step2.selected = { kind: "start", id: active.snapshot.startPoint.id };
      if (active && (step2.subTab === "pois" || (step2.subTab === "secondary" && format === "hide-and-seek"))) {
        const first = active.snapshot.pois[0];
        step2.selected = first ? { kind: "poi", id: first.id } : null;
      }
      if (step2.subTab === "primary" && step2.selected?.kind !== (format === "claim-the-city" ? "landmark" : "station")) step2.selected = null;
      render();
      root.querySelector<HTMLButtonElement>(`[data-map-tab="${step2.subTab}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (btn.dataset.mapDrawer) {
      step2.inspectorCollapsed = false;
      const drawer = btn.dataset.mapDrawer as NonNullable<Step2State["drawer"]>;
      step2.drawer = step2.drawer === drawer ? null : drawer;
      if (step2.drawer) step2.leftRailCollapsed = false;
      if (step2.drawer === "osm-pois") step2.mapMode = "select";
      render();
      const focus = !step2.drawer ? `[data-map-drawer="${drawer}"]`
        : drawer === "osm-pois" ? "#st-osm-heading"
          : drawer === "points" ? "#st-point-search"
            : step2.transitStatus === "ready" ? "#st-transit-search" : "#st-transit-source";
      root.querySelector<HTMLElement>(focus)?.focus();
      return;
    }
    if (btn.dataset.transitPage !== undefined || btn.dataset.pointPage !== undefined) {
      if (btn.dataset.transitPage !== undefined) step2.transitPage = Number(btn.dataset.transitPage);
      else step2.pointPage = Number(btn.dataset.pointPage);
      render();
      root.querySelector<HTMLButtonElement>(".studio-point-item, [data-toggle-transit-id]")?.focus();
      return;
    }
    if (btn.dataset.selectKind && btn.dataset.selectId) {
      if (btn.dataset.selectKind !== "zone" && btn.dataset.selectKind !== "vertex") {
        handleStep2SelectTarget({ kind: btn.dataset.selectKind as Step2Target["kind"], id: btn.dataset.selectId });
        return;
      }
      if (btn.dataset.selectKind === "zone") {
        selectZone(btn.dataset.selectId);
        return;
      }
      step2.vertex = Number(btn.dataset.selectId);
      step2.drawer = null;
      render();
      root.querySelector<HTMLElement>("[data-studio-point-heading]")?.focus();
      return;
    }
    if (btn.dataset.s3Tab) {
      const nextTab = btn.dataset.s3Tab as SeekStep3State["subTab"];
      void (async () => {
        if (formDirty) {
          const ok = await flushDirtyFormIfNeeded();
          if (!ok) return;
        }
        if (seekStep3.subTab !== nextTab) {
          statusMsg = "";
          seekStep3.editingQuestionIndex = null;
          seekStep3.editingQuestionDraft = null;
          seekStep3.editingCardIndex = null;
          seekStep3.editingCardDraft = null;
        }
        seekStep3.subTab = nextTab;
        render();
        root.querySelector<HTMLButtonElement>(`[data-s3-tab="${seekStep3.subTab}"]`)?.focus({ preventScroll: true });
      })();
      return;
    }
    if (btn.dataset.s3Family) {
      const nextFamily = btn.dataset.s3Family as HideSeekQuestionFamily;
      void (async () => {
        if (formDirty) {
          const ok = await flushDirtyFormIfNeeded();
          if (!ok) return;
        }
        seekStep3.family = nextFamily;
        seekStep3.editingQuestionIndex = null;
        seekStep3.editingQuestionDraft = null;
        render();
      })();
      return;
    }
    if (btn.dataset.c3Tab) {
      const nextTab = btn.dataset.c3Tab as ClaimStep3State["subTab"];
      void (async () => {
        if (formDirty) {
          const ok = await flushDirtyFormIfNeeded();
          if (!ok) return;
        }
        if (claimStep3.subTab !== nextTab) {
          statusMsg = "";
          claimStep3.editingCardIndex = null;
          claimStep3.editingCardDraft = null;
        }
        claimStep3.subTab = nextTab;
        render();
        root.querySelector<HTMLButtonElement>(`[data-c3-tab="${claimStep3.subTab}"]`)?.focus({ preventScroll: true });
      })();
      return;
    }
    if (btn.dataset.c3Prim) {
      captureEditingChallengeCommonFields();
      claimStep3.challengePrimitive = btn.dataset.c3Prim as ClaimChallengePrimitive["primitive"];
      render();
      return;
    }

    const s3Action = btn.dataset.s3Action;
    if (s3Action) {
      if (s3Action === "edit-book-item") {
        const active = currentDraft();
        if (!active || !isEditable(active) || isClaimStudioPack(active.pack)) return;
        const idx = Number(btn.dataset.index ?? -1);
        const existing = active.pack.investigationBook.families[seekStep3.family];
        const item = existing?.items[idx];
        if (!item) return;
        seekStep3.editingQuestionIndex = idx;
        seekStep3.editingQuestionDraft = structuredClone(item) as unknown as SeekStep3State["editingQuestionDraft"];
        errorMsg = "";
        render();
        const input = root.querySelector<HTMLInputElement>("#ed-item-label");
        input?.focus();
        input?.scrollIntoView({ block: "nearest" });
        return;
      }
      if (s3Action === "cancel-edit-book-item") {
        seekStep3.editingQuestionIndex = null;
        seekStep3.editingQuestionDraft = null;
        errorMsg = "";
        render();
        return;
      }
      if (s3Action === "edit-seek-card") {
        const active = currentDraft();
        if (!active || !isEditable(active) || isClaimStudioPack(active.pack)) return;
        const idx = Number(btn.dataset.index ?? -1);
        const card = active.pack.deck.cards[idx];
        if (!card) return;
        seekStep3.editingCardIndex = idx;
        seekStep3.editingCardDraft = structuredClone(card);
        seekStep3.cardPrimitive = card.effect.primitive;
        if (card.effect.primitive === "curse") {
          seekStep3.curseClearType = card.effect.curse.clearCondition.type;
        }
        errorMsg = "";
        render();
        const input = root.querySelector<HTMLInputElement>("#ed-card-title");
        input?.focus();
        input?.scrollIntoView({ block: "nearest" });
        return;
      }
      if (s3Action === "cancel-edit-seek-card") {
        seekStep3.editingCardIndex = null;
        seekStep3.editingCardDraft = null;
        errorMsg = "";
        render();
        return;
      }
      void (async () => {
        const active = currentDraft();
        if (!active || !isEditable(active) || isClaimStudioPack(active.pack)) return;
        const pack = structuredClone(active.pack);
        const snap = structuredClone(active.snapshot);
        const fam = seekStep3.family;
        if (s3Action === "save-family-cfg") {
          const enabled = root.querySelector<HTMLSelectElement>("#ed-fam-enabled")?.value === "true";
          const drawCount = Math.max(1, Number(root.querySelector<HTMLInputElement>("#ed-fam-draw")?.value ?? 2));
          const keepCount = Math.max(1, Math.min(drawCount, Number(root.querySelector<HTMLInputElement>("#ed-fam-keep")?.value ?? 1)));
          const existing = pack.investigationBook.families[fam];
          if (existing) {
            existing.enabled = enabled;
            existing.drawCount = drawCount;
            existing.keepCount = keepCount;
          }
          await persistDraft(pack, snap, `Pengaturan kategori ${SEEK_FAMILY_LABELS[fam] ?? fam} disimpan.`);
          return;
        }
        if (s3Action === "delete-book-item") {
          const idx = Number(btn.dataset.index ?? -1);
          const existing = pack.investigationBook.families[fam];
          if (existing && idx >= 0) {
            existing.items.splice(idx, 1);
            seekStep3.editingQuestionIndex = null;
            seekStep3.editingQuestionDraft = null;
            await persistDraft(pack, snap, `Pertanyaan ${SEEK_FAMILY_LABELS[fam] ?? fam} dihapus.`);
          }
          return;
        }
        if (s3Action === "add-book-item" || s3Action === "save-book-item") {
          const label = root.querySelector<HTMLInputElement>("#ed-item-label")?.value.trim();
          if (!label) {
            errorMsg = "Nama pertanyaan wajib diisi.";
            render();
            return;
          }
          const isEditing = s3Action === "save-book-item" && seekStep3.editingQuestionIndex !== null;
          const editIdx = isEditing ? seekStep3.editingQuestionIndex! : -1;
          const num = Number(root.querySelector<HTMLInputElement>("#ed-item-num")?.value ?? 750);
          const extra = root.querySelector<HTMLInputElement>("#ed-item-extra")?.value.trim() || "taman";
          const existingId = isEditing ? seekStep3.editingQuestionDraft?.id : undefined;
          const id = existingId || `${fam}-${Date.now().toString(36)}`;
          if (fam === "radar") {
            pack.investigationBook.families.radar ??= { enabled: true, drawCount: 2, keepCount: 1, availableInPhases: ["seeking"], items: [] };
            const nextItem = { id, label, radiusMeters: num };
            if (isEditing && pack.investigationBook.families.radar.items[editIdx]) pack.investigationBook.families.radar.items[editIdx] = nextItem;
            else pack.investigationBook.families.radar.items.push(nextItem);
          } else if (fam === "thermometer") {
            pack.investigationBook.families.thermometer ??= { enabled: true, drawCount: 2, keepCount: 1, availableInPhases: ["seeking"], items: [] };
            const nextItem = { id, label, minTravelMeters: num };
            if (isEditing && pack.investigationBook.families.thermometer.items[editIdx]) pack.investigationBook.families.thermometer.items[editIdx] = nextItem;
            else pack.investigationBook.families.thermometer.items.push(nextItem);
          } else if (fam === "matching") {
            pack.investigationBook.families.matching ??= { enabled: true, drawCount: 3, keepCount: 1, availableInPhases: ["seeking"], items: [] };
            const matchType = seekStep3.editingQuestionDraft?.matchType ?? "station_attribute";
            const nextItem = { id, label, matchType,
              ...(matchType === "nearest_poi" ? { poiCategory: extra } : matchType === "station_attribute" ? { attributeKey: extra } : {}),
            };
            if (isEditing && pack.investigationBook.families.matching.items[editIdx]) pack.investigationBook.families.matching.items[editIdx] = nextItem;
            else pack.investigationBook.families.matching.items.push(nextItem);
          } else if (fam === "measuring") {
            pack.investigationBook.families.measuring ??= { enabled: true, drawCount: 3, keepCount: 1, availableInPhases: ["seeking"], items: [] };
            const nextItem = seekStep3.editingQuestionDraft?.targetType === "named_poi"
              ? { id, label, targetType: "named_poi" as const, poiId: extra }
              : { id, label, targetType: "poi_category" as const, poiCategory: extra };
            if (isEditing && pack.investigationBook.families.measuring.items[editIdx]) pack.investigationBook.families.measuring.items[editIdx] = nextItem;
            else pack.investigationBook.families.measuring.items.push(nextItem);
          } else if (fam === "tentacles") {
            pack.investigationBook.families.tentacles ??= { enabled: true, drawCount: 4, keepCount: 2, availableInPhases: ["seeking"], items: [] };
            const nextItem = { id, label, radiusMeters: num, poiCategory: extra };
            if (isEditing && pack.investigationBook.families.tentacles.items[editIdx]) pack.investigationBook.families.tentacles.items[editIdx] = nextItem;
            else pack.investigationBook.families.tentacles.items.push(nextItem);
          } else {
            pack.investigationBook.families.photo ??= { enabled: true, drawCount: 1, keepCount: 1, availableInPhases: ["seeking"], items: [] };
            const previous = seekStep3.editingQuestionDraft;
            const fieldVerified = Boolean(root.querySelector<HTMLInputElement>("#ed-photo-field-verified")?.checked);
            const verificationNotes = root.querySelector<HTMLTextAreaElement>("#ed-photo-field-note")?.value.trim() ?? "";
            if (fieldVerified && !validFieldNote(verificationNotes, previous?.aiProvenance?.draftNoteMarker)) {
              const alert = root.querySelector<HTMLElement>("[data-photo-field-error]");
              if (alert) { alert.hidden = false; alert.textContent = "Ganti catatan draf dengan hasil cek lapangan."; }
              return;
            }
            const nextItem = {
              id: previous?.id ?? id, label, prompt: extra, phase: previous?.phase ?? "both" as const,
              ...(previous?.aiProvenance ? {
                aiProvenance: previous.aiProvenance, fieldVerified, verificationNotes,
                fieldVerifiedAt: fieldVerified ? studioDate() : "",
              } : {}),
            };
            const items = pack.investigationBook.families.photo.items;
            const existing = isEditing ? editIdx : items.findIndex(item => item.id === nextItem.id);
            if (existing >= 0 && items[existing]) items[existing] = nextItem;
            else items.push(nextItem);
          }
          seekStep3.editingQuestionIndex = null;
          seekStep3.editingQuestionDraft = null;
          await persistDraft(
            pack,
            snap,
            isEditing
              ? `Pertanyaan ${label} diperbarui.`
              : `Pertanyaan ${label} ditambahkan ke ${SEEK_FAMILY_LABELS[fam] ?? fam}.`,
          );
          return;
        }
        if (s3Action === "step-seek-card-copies") {
          const idx = Number(btn.dataset.index ?? -1);
          const delta = Number(btn.dataset.delta ?? 0);
          const card = pack.deck.cards[idx];
          if (!card || !delta) return;
          const nextCopies = Math.max(SEEK_CARD_MIN_COPIES, Math.min(SEEK_CARD_MAX_COPIES, card.copies + delta));
          if (nextCopies === card.copies) return;
          card.copies = nextCopies;
          if (seekStep3.editingCardIndex === idx && seekStep3.editingCardDraft) {
            seekStep3.editingCardDraft.copies = nextCopies;
          }
          await persistDraft(pack, snap, `Jumlah salinan ${card.title} diatur ke ${nextCopies}×.`);
          return;
        }
        if (s3Action === "add-seek-card" || s3Action === "save-seek-card") {
          const isEditing = s3Action === "save-seek-card" && seekStep3.editingCardIndex !== null;
          const editIdx = isEditing ? seekStep3.editingCardIndex! : -1;
          const existingId = isEditing ? seekStep3.editingCardDraft?.id : undefined;
          const card = buildSeekCardFromForm(root, seekStep3, undefined, existingId);
          if (!card) {
            errorMsg = "Judul kartu wajib diisi.";
            render();
            return;
          }
          if (isEditing && pack.deck.cards[editIdx]) {
            pack.deck.cards[editIdx] = card;
          } else {
            pack.deck.cards.push(card);
          }
          seekStep3.editingCardIndex = null;
          seekStep3.editingCardDraft = null;
          await persistDraft(pack, snap, isEditing ? `Kartu ${card.title} diperbarui.` : `Kartu ${card.title} ditambahkan ke dek.`);
          return;
        }
        if (s3Action === "dup-seek-card") {
          const idx = Number(btn.dataset.index ?? -1);
          const orig = pack.deck.cards[idx];
          if (orig) {
            const copy = structuredClone(orig);
            copy.id = `${orig.id}-copy-${Date.now().toString(36)}`;
            copy.title = `${orig.title} (Salinan)`;
            pack.deck.cards.push(copy);
            await persistDraft(pack, snap, `Kartu ${orig.title} diduplikasi.`);
          }
          return;
        }
        if (s3Action === "delete-seek-card") {
          const idx = Number(btn.dataset.index ?? -1);
          if (idx >= 0) {
            pack.deck.cards.splice(idx, 1);
            seekStep3.editingCardIndex = null;
            seekStep3.editingCardDraft = null;
            await persistDraft(pack, snap, "Kartu dihapus dari dek.");
          }
        }
      })();
      return;
    }

    const c3Action = btn.dataset.c3Action;
    if (c3Action) {
      if (c3Action === "preview-challenge") {
        const active = currentDraft();
        if (!active || !isClaimStudioPack(active.pack)) return;
        const target = claimStep3.challengeTarget;
        const items = target === "backup" ? active.pack.challenges.backupPool : active.pack.challenges.landmarkChallenges[target];
        const item = items?.[Number(btn.dataset.index)];
        if (!item) return;
        step = 4;
        dryRun.claimLandmarkId = target;
        dryRun.claimVariantId = item.id;
        resetClaimPreview(true);
        render();
        const preview = root.querySelector<HTMLElement>("[data-testid='dry-claim-modal']");
        preview?.focus({ preventScroll: true });
        preview?.scrollIntoView({ block: "nearest" });
        return;
      }
      if (c3Action === "edit-challenge") {
        const active = currentDraft();
        if (!active || !isEditable(active) || !isClaimStudioPack(active.pack)) return;
        const idx = Number(btn.dataset.index ?? -1);
        const list =
          claimChallengeItems(active.pack, claimStep3.challengeTarget);
        const item = list?.[idx];
        if (!item) return;
        claimStep3.editingChallengeIndex = idx;
        claimStep3.editingChallengeDraft = structuredClone(item);
        claimStep3.challengePrimitive = item.payload.primitive;
        errorMsg = "";
        render();
        const input = root.querySelector<HTMLInputElement>("#ed-chal-title");
        input?.focus();
        input?.scrollIntoView({ block: "nearest" });
        return;
      }
      if (c3Action === "cancel-edit-challenge") {
        claimStep3.editingChallengeIndex = null;
        claimStep3.editingChallengeDraft = null;
        errorMsg = "";
        render();
        return;
      }
      if (c3Action === "edit-claim-card") {
        const active = currentDraft();
        if (!active || !isEditable(active) || !isClaimStudioPack(active.pack)) return;
        const idx = Number(btn.dataset.index ?? -1);
        const card = active.pack.tacticalDeck.cards[idx];
        if (!card) return;
        claimStep3.editingCardIndex = idx;
        claimStep3.editingCardDraft = structuredClone(card);
        claimStep3.cardPrimitive = card.effect.primitive;
        errorMsg = "";
        render();
        const input = root.querySelector<HTMLInputElement>("#ed-ccard-title");
        input?.focus();
        input?.scrollIntoView({ block: "nearest" });
        return;
      }
      if (c3Action === "cancel-edit-claim-card") {
        claimStep3.editingCardIndex = null;
        claimStep3.editingCardDraft = null;
        errorMsg = "";
        render();
        return;
      }
      void (async () => {
        const active = currentDraft();
        if (!active || !isEditable(active) || !isClaimStudioPack(active.pack)) return;
        const pack = structuredClone(active.pack);
        const snap = structuredClone(active.snapshot);
        if (c3Action === "add-challenge" || c3Action === "save-challenge") {
          const isEditing = c3Action === "save-challenge" && claimStep3.editingChallengeIndex !== null;
          const editIdx = isEditing ? claimStep3.editingChallengeIndex! : -1;
          const existingId = claimStep3.editingChallengeDraft?.id;
          const chal = buildClaimChallengeFromForm(root, claimStep3, existingId);
          if (!chal) {
            const error = root.querySelector<HTMLElement>("[data-claim-composer-error]");
            if (error) {
              error.textContent = "Isi judul dan jawaban bila diperlukan. Untuk memverifikasi, ganti catatan draf dengan hasil cek lapangan.";
              error.hidden = false;
            }
            return;
          }
          const targetList = writableClaimItems(pack, claimStep3.challengeTarget);
          const existing = isEditing ? editIdx : targetList.findIndex(item => item.id === chal.id);
          if (existing >= 0 && targetList[existing]) targetList[existing] = chal;
          else targetList.push(chal);
          claimStep3.editingChallengeIndex = null;
          claimStep3.editingChallengeDraft = null;
          await persistDraft(pack, snap, isEditing ? `Tantangan ${chal.title} diperbarui.` : `Tantangan ${chal.title} ditambahkan.`);
          return;
        }
        if (c3Action === "delete-challenge") {
          const idx = Number(btn.dataset.index ?? -1);
          const list =
            claimChallengeItems(pack, claimStep3.challengeTarget);
          if (list && idx >= 0) {
            list.splice(idx, 1);
            claimStep3.editingChallengeIndex = null;
            claimStep3.editingChallengeDraft = null;
            await persistDraft(pack, snap, "Tantangan dihapus.");
          }
          return;
        }
        if (c3Action === "save-deck-cfg") {
          pack.tacticalDeck.enabled = root.querySelector<HTMLSelectElement>("#ed-cdeck-enabled")?.value === "true";
          pack.tacticalDeck.maxActiveCursesPerTarget = Math.max(
            1,
            Number(root.querySelector<HTMLInputElement>("#ed-cdeck-maxc")?.value ?? 1),
          );
          await persistDraft(pack, snap, "Pengaturan Dek Kartu disimpan.");
          return;
        }
        if (c3Action === "step-claim-card-copies") {
          const idx = Number(btn.dataset.index ?? -1);
          const delta = Number(btn.dataset.delta ?? 0);
          const card = pack.tacticalDeck.cards[idx];
          if (!card || !delta) return;
          const nextCopies = Math.max(CLAIM_CARD_MIN_COPIES, Math.min(CLAIM_CARD_MAX_COPIES, card.copies + delta));
          if (nextCopies === card.copies) return;
          card.copies = nextCopies;
          if (claimStep3.editingCardIndex === idx && claimStep3.editingCardDraft) {
            claimStep3.editingCardDraft.copies = nextCopies;
          }
          await persistDraft(pack, snap, `Jumlah salinan ${card.title} diatur ke ${nextCopies}×.`);
          return;
        }
        if (c3Action === "add-claim-card" || c3Action === "save-claim-card") {
          const isEditing = c3Action === "save-claim-card" && claimStep3.editingCardIndex !== null;
          const editIdx = isEditing ? claimStep3.editingCardIndex! : -1;
          const existingCard = isEditing ? (claimStep3.editingCardDraft ?? undefined) : undefined;
          const card = buildClaimCardFromForm(root, claimStep3, undefined, existingCard);
          if (!card) {
            errorMsg = "Judul kartu wajib diisi.";
            render();
            return;
          }
          if (isEditing && pack.tacticalDeck.cards[editIdx]) {
            pack.tacticalDeck.cards[editIdx] = card;
          } else {
            pack.tacticalDeck.cards.push(card);
          }
          claimStep3.editingCardIndex = null;
          claimStep3.editingCardDraft = null;
          await persistDraft(pack, snap, isEditing ? `Kartu ${card.title} diperbarui.` : `Kartu ${card.title} ditambahkan.`);
          return;
        }
        if (c3Action === "delete-claim-card") {
          const idx = Number(btn.dataset.index ?? -1);
          if (idx >= 0) {
            pack.tacticalDeck.cards.splice(idx, 1);
            claimStep3.editingCardIndex = null;
            claimStep3.editingCardDraft = null;
            await persistDraft(pack, snap, "Kartu dihapus.");
          }
        }
      })();
      return;
    }

    const mapAction = btn.dataset.mapAction;
    if (mapAction) {
      if (mapAction === "edit-challenges" && format === "claim-the-city" && step2.selected?.kind === "landmark") {
        claimStep3.challengeTarget = step2.selected.id;
        claimStep3.editingChallengeIndex = null;
        claimStep3.editingChallengeDraft = null;
        step2.editingChallenges = true;
        render();
        root.querySelector<HTMLSelectElement>("#ed-chal-target")?.focus();
        return;
      }
      if (mapAction === "close-challenges") {
        step2.editingChallenges = false;
        claimStep3.editingChallengeIndex = null;
        claimStep3.editingChallengeDraft = null;
        render();
        root.querySelector<HTMLButtonElement>('[data-map-action="edit-challenges"]')?.focus();
        return;
      }
      if (mapAction === "retry-map") {
        step2.mapFailed = false;
        mapCfgPromise = null;
        render();
        const active = currentDraft();
        const host = root.querySelector<HTMLElement>("#st-map-host");
        if (active && host) void mountStep2Map(host, active, `${active.packId}@${active.version}`);
        return;
      }
      if (mapAction === "recenter") {
        studioMapHandle?.recenter();
        return;
      }
      if (mapAction === "retry-transit") {
        step2.transitStatus = "idle";
        ensureTransitCatalog();
        render();
        return;
      }
      if (mapAction === "new-zone" || mapAction === "new-vertex") {
        if (mapAction === "new-zone") {
          step2.zoneId = null;
          step2.mapMode = "select";
        }
        else step2.vertex = null;
        render();
        root.querySelector<HTMLElement>("[data-studio-point-heading]")?.focus();
        return;
      }
      void (async () => {
        const active = currentDraft();
        if (!active || !isEditable(active)) return;
        errorMsg = "";
        validationErrors = [];
        const pack = structuredClone(active.pack);
        const snap = structuredClone(active.snapshot);
        const editKey = mapEditKey();
        const centerCoord = step2.lastClickedCoord ?? {
          latitude: Number((snap.startPoint.latitude - 0.002).toFixed(5)),
          longitude: Number((snap.startPoint.longitude + 0.002).toFixed(5)),
        };

        if (mapAction === "undo-map") {
          const prev = step2.undoStack.at(-1);
          if (!prev) return;
          if (prev.assistantRevision && (mapEdits.size ||
              prev.assistantRevision.pack !== JSON.stringify(active.pack) || prev.assistantRevision.snapshotHash !== active.snapshot.hash)) {
            errorMsg = mapEdits.size ? "Terapkan atau batalkan perubahan detail sebelum mengurungkan usulan." :
              "Draf sudah berubah setelah usulan diterapkan. Sunting perubahan tersebut langsung di draf.";
            render();
            return;
          }
          step2.undoStack.pop();
          const backupSelected = step2.selected ? { ...step2.selected } : null;
          const backupSubTab = step2.subTab;
          const backupZoneId = step2.zoneId;
          const backupVertex = step2.vertex;
          step2.selected = prev.selected ? { ...prev.selected } : null;
          step2.subTab = prev.subTab;
          step2.zoneId = prev.zoneId;
          step2.vertex = prev.vertex;
          step2.editingChallenges = false;
          step2.gpsFeedback = "";
          step2.gpsError = "";
          mapEdits.clear();
          step2.saved = true;
          const ok = await persistDraft(prev.pack, prev.snapshot, "Perubahan terakhir diurungkan.");
          if (!ok) {
            step2.undoStack.push(prev);
            step2.selected = backupSelected;
            step2.subTab = backupSubTab;
            step2.zoneId = backupZoneId;
            step2.vertex = backupVertex;
            render();
          }
          return;
        }
        if (mapAction === "gps-verify-point") {
          const point = fieldPoint(active.pack, active.snapshot, step2.selected);
          if (step2.locatingGps || point?.source !== "osm-curated") return;
          const coord = await requestStudioGpsFix();
          if (!coord) return;
          step2.locatingGps = false;
          step2.gpsFeedback = "";
          if (currentDraft() === active && step === 2 && editKey === mapEditKey()) {
            const distance = Math.round(approxMeters(coord, point));
            const fields = mapEdits.get(editKey) ?? new Map<string, string>();
            fields.set("field-proximity", String(distance));
            mapEdits.set(editKey, fields);
            step2.saved = false;
            step2.gpsFeedback = formatStudioProximity(distance);
          }
          render();
          focusField('[data-map-action="gps-verify-point"]');
          return;
        }
        if (mapAction === "apply-selected" && step2.selected) {
          const undoEntry = snapshotStep2Undo(active, "Sunting titik");
          if (step2.selected.kind === "start") {
            snap.startPoint.name = root.querySelector<HTMLInputElement>("#ed-sp-name")?.value.trim() || snap.startPoint.name;
            snap.startPoint.accessNotes = root.querySelector<HTMLInputElement>("#ed-sp-notes")?.value.trim() || snap.startPoint.accessNotes;
            snap.startPoint.latitude = Number(root.querySelector<HTMLInputElement>("#ed-sp-lat")?.value ?? snap.startPoint.latitude);
            snap.startPoint.longitude = Number(root.querySelector<HTMLInputElement>("#ed-sp-lng")?.value ?? snap.startPoint.longitude);
          } else if (step2.selected.kind === "station") {
            const st = snap.stations.find((s) => s.id === step2.selected!.id);
            if (st) {
              st.name = root.querySelector<HTMLInputElement>('input[data-field="name"]')?.value.trim() || st.name;
              const lines = (root.querySelector<HTMLInputElement>("#ed-st-lines")?.value ?? "")
                .split(",")
                .map((x) => x.trim())
                .filter(Boolean);
              if (lines.length) st.transitLines = lines;
              st.latitude = Number(root.querySelector<HTMLInputElement>("#ed-st-lat")?.value ?? st.latitude);
              st.longitude = Number(root.querySelector<HTMLInputElement>("#ed-st-lng")?.value ?? st.longitude);
              const kecamatan = root.querySelector<HTMLInputElement>("#ed-st-attr-kecamatan")?.value.trim() ?? "";
              const corridor = root.querySelector<HTMLInputElement>("#ed-st-attr-corridor")?.value.trim() ?? "";
              st.attributes = updateStationAttributes(st.attributes, kecamatan, corridor);
              st.publicHours = root.querySelector<HTMLInputElement>("#ed-st-hours")?.value.trim() || st.publicHours;
              st.estimatedTravelFromStartMs =
                Number(root.querySelector<HTMLInputElement>("#ed-st-travel")?.value ?? 10) * 60_000;
              st.eligibleHidingAnchor = root.querySelector<HTMLSelectElement>("#ed-st-anchor")?.value === "true";
              st.accessNotes = root.querySelector<HTMLInputElement>("#ed-st-notes")?.value.trim() || st.accessNotes;
            }
          } else if (step2.selected.kind === "poi") {
            const poi = snap.pois.find((p) => p.id === step2.selected!.id);
            if (poi) {
              poi.name = root.querySelector<HTMLInputElement>("#ed-poi-name")?.value.trim() || poi.name;
              poi.category = root.querySelector<HTMLInputElement>("#ed-poi-cat")?.value.trim() || poi.category;
              poi.latitude = Number(root.querySelector<HTMLInputElement>("#ed-poi-lat")?.value ?? poi.latitude);
              poi.longitude = Number(root.querySelector<HTMLInputElement>("#ed-poi-lng")?.value ?? poi.longitude);
            }
          } else if (step2.selected.kind === "landmark" && isClaimStudioPack(pack)) {
            const lm = pack.geography.landmarks.find((l) => l.id === step2.selected!.id);
            if (lm) {
              lm.name = root.querySelector<HTMLInputElement>('input[data-field="name"]')?.value.trim() || lm.name;
              lm.zoneId = root.querySelector<HTMLSelectElement>("#ed-lm-zone")?.value || lm.zoneId;
              lm.latitude = Number(root.querySelector<HTMLInputElement>("#ed-lm-lat")?.value ?? lm.latitude);
              lm.longitude = Number(root.querySelector<HTMLInputElement>("#ed-lm-lng")?.value ?? lm.longitude);
              lm.transitSummary = root.querySelector<HTMLInputElement>("#ed-lm-transit")?.value.trim() || lm.transitSummary;
              lm.publicHours = root.querySelector<HTMLInputElement>("#ed-lm-hours")?.value.trim() || lm.publicHours;
              lm.estimatedTravelFromStartMs =
                Number(root.querySelector<HTMLInputElement>("#ed-lm-travel")?.value ?? 10) * 60_000;
              lm.estimatedChallengeMs =
                Number(root.querySelector<HTMLInputElement>("#ed-lm-chal")?.value ?? 4) * 60_000;
              lm.accessNotes = root.querySelector<HTMLInputElement>("#ed-lm-notes")?.value.trim() || lm.accessNotes;
            }
          }
          const point = fieldPoint(pack, snap, step2.selected);
          const previous = fieldPoint(active.pack, active.snapshot, step2.selected);
          if (point?.source === "osm-curated" && previous) {
            const note = root.querySelector<HTMLInputElement>("#ed-field-note")?.value.trim() ?? "";
            const confirmed = root.querySelector<HTMLInputElement>("#ed-field-verified")?.checked ?? false;
            const moved = previous.latitude !== point.latitude || previous.longitude !== point.longitude;
            if (confirmed && !validFieldNote(note)) {
              step2.undoStack.pop();
              step2.gpsError = "Isi catatan cek lapangan dengan minimal enam karakter.";
              render();
              focusField("#ed-field-note");
              return;
            }
            point.fieldVerificationNote = note;
            point.fieldVerified = confirmed && !moved;
            point.fieldVerifiedAt = point.fieldVerified ? studioDate() : "";
            const distance = mapEdits.get(editKey)?.get("field-proximity");
            if (moved) delete point.gpsVerifiedProximityMeters;
            else if (distance !== undefined) point.gpsVerifiedProximityMeters = Number(distance);
          }
          step2.gpsFeedback = "";
          step2.gpsError = "";
          await persistStep2WithUndo(pack, snap, undoEntry, undefined, editKey);
          return;
        }
        if (mapAction === "delete-selected" && step2.selected) {
          const undoEntry = snapshotStep2Undo(active, "Hapus titik");
          if (step2.selected.kind === "station") {
            snap.stations = snap.stations.filter((s) => s.id !== step2.selected!.id);
          } else if (step2.selected.kind === "poi") {
            snap.pois = snap.pois.filter((p) => p.id !== step2.selected!.id);
          } else if (step2.selected.kind === "landmark" && isClaimStudioPack(pack)) {
            pack.geography.landmarks = pack.geography.landmarks.filter((l) => l.id !== step2.selected!.id);
            delete pack.challenges.landmarkChallenges[step2.selected.id];
          }
          step2.selected = null;
          step2.gpsFeedback = "";
          step2.gpsError = "";
          await persistStep2WithUndo(pack, snap, undoEntry, "Titik berhasil dihapus dari draf.", editKey);
          return;
        }
        if (mapAction === "add-station") {
          const undoEntry = snapshotStep2Undo(active, "Tambah stasiun");
          const st = createNewStation(centerCoord, snap.stations.length);
          snap.stations.push(st);
          step2.selected = { kind: "station", id: st.id };
          step2.gpsFeedback = "";
          step2.gpsError = "";
          await persistStep2WithUndo(pack, snap, undoEntry, `Stasiun ${st.name} ditambahkan.`);
          return;
        }
        if (mapAction === "add-poi") {
          const undoEntry = snapshotStep2Undo(active, "Tambah POI");
          const poi = createNewPoi(centerCoord, snap.pois.length);
          snap.pois.push(poi);
          step2.selected = { kind: "poi", id: poi.id };
          step2.gpsFeedback = "";
          step2.gpsError = "";
          await persistStep2WithUndo(pack, snap, undoEntry, `POI ${poi.name} ditambahkan.`);
          return;
        }
        if (mapAction === "add-landmark" && isClaimStudioPack(pack)) {
          const undoEntry = snapshotStep2Undo(active, "Tambah landmark");
          const emptyZone = pack.geography.zones.find(
            (z) => !pack.geography.landmarks.some((l) => l.zoneId === z.id),
          );
          const zoneId = emptyZone?.id ?? pack.geography.zones[0]?.id ?? "zone-1";
          const lm = createNewLandmark(centerCoord, zoneId, pack.geography.landmarks.length);
          pack.geography.landmarks.push(lm);
          pack.challenges.landmarkChallenges[lm.id] = [
            {
              id: `chal-${lm.id}`,
              title: `Tantangan ${lm.name}`,
              verificationNotes: "Terverifikasi dari area publik pejalan kaki.",
              reviewed: true,
              reviewedAt: new Date().toISOString().slice(0, 10),
              payload: {
                primitive: "photo_proof",
                prompt: `Ambil foto publik di ${lm.name}.`,
                verificationMode: "rival_or_timeout",
                autoApproveMs: 120_000,
              },
            },
          ];
          step2.selected = { kind: "landmark", id: lm.id };
          claimStep3.challengeTarget = lm.id;
          step2.gpsFeedback = "";
          step2.gpsError = "";
          await persistStep2WithUndo(pack, snap, undoEntry, `Landmark ${lm.name} ditambahkan.`);
          return;
        }
        if (mapAction === "add-zone" && isClaimStudioPack(pack)) {
          const zId = root.querySelector<HTMLInputElement>("#ed-new-zone-id")?.value.trim();
          const zName = root.querySelector<HTMLInputElement>("#ed-new-zone-name")?.value.trim();
          const zLabel = root.querySelector<HTMLInputElement>("#ed-new-zone-label")?.value.trim() ?? "";
          const zIcon = root.querySelector<HTMLInputElement>("#ed-new-zone-icon")?.value.trim() ?? "pin";
          if (!zId || !zName) {
            errorMsg = "ID zona dan nama zona wajib diisi.";
            render();
            return;
          }
          if (pack.geography.zones.some((z) => z.id === zId)) {
            errorMsg = `ID zona '${zId}' sudah ada.`;
            render();
            return;
          }
          const undoEntry = snapshotStep2Undo(active, "Tambah zona");
          pack.geography.zones.push(createNewZone(zId, zName, zLabel, zIcon));
          step2.zoneId = zId;
          await persistStep2WithUndo(pack, snap, undoEntry, `Zona ${zName} ditambahkan.`, editKey);
          return;
        }
        if (mapAction === "save-zone" && isClaimStudioPack(pack)) {
          const zone = pack.geography.zones.find(item => item.id === step2.zoneId);
          const name = root.querySelector<HTMLInputElement>("#ed-zone-name")?.value.trim();
          const label = root.querySelector<HTMLInputElement>("#ed-zone-label")?.value.trim();
          if (!zone || !name || !label) {
            errorMsg = "Isi nama dan label zona untuk menyimpan.";
            render();
            return;
          }
          const undoEntry = snapshotStep2Undo(active, "Sunting zona");
          zone.name = name;
          zone.label = label;
          await persistStep2WithUndo(pack, snap, undoEntry, `Zona ${name} tersimpan.`, editKey);
          return;
        }
        if (mapAction === "delete-zone" && isClaimStudioPack(pack)) {
          const zId = btn.dataset.zoneId ?? "";
          if (pack.geography.landmarks.some((l) => l.zoneId === zId)) {
            errorMsg = `Zona '${zId}' masih digunakan oleh landmark. Pindahkan atau hapus landmark terlebih dahulu.`;
            render();
            return;
          }
          const undoEntry = snapshotStep2Undo(active, "Hapus zona");
          pack.geography.zones = pack.geography.zones.filter((z) => z.id !== zId);
          step2.zoneId = null;
          if (snap.claimZonePolygons) snap.claimZonePolygons = studioZoneShapes(snap).filter(shape => shape.zoneId !== zId);
          const deleted = await persistStep2WithUndo(pack, snap, undoEntry, `Zona ${zId} dihapus.`, editKey);
          if (deleted && step2.zoneEdit?.zoneId === zId) {
            step2.zoneEdit = undefined;
    step2.boundaryEdit = undefined;
            step2.mapMode = "select";
            renderZoneEdit();
          }
          return;
        }
        if (mapAction === "add-vertex" || mapAction === "save-vertex") {
          const lat = root.querySelector<HTMLInputElement>("#ed-v-lat")?.valueAsNumber ?? NaN;
          const lng = root.querySelector<HTMLInputElement>("#ed-v-lng")?.valueAsNumber ?? NaN;
          if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
            errorMsg = "Isi lintang dan bujur yang valid untuk sudut batas.";
            render();
            return;
          }
          const undoEntry = snapshotStep2Undo(active, mapAction === "add-vertex" ? "Tambah sudut batas" : "Ubah sudut batas");
          const point = { latitude: lat, longitude: lng };
          if (mapAction === "add-vertex") snap.boundaryPolygon.push(point);
          else if (step2.vertex !== null && snap.boundaryPolygon[step2.vertex]) snap.boundaryPolygon[step2.vertex] = point;
          syncBoundaryTransitStationsInDraft(pack, snap, step2);
          await persistStep2WithUndo(pack, snap, undoEntry, "Sudut batas tersimpan.", editKey);
          return;
        }
        if (mapAction === "remove-vertex") {
          const idx = Number(btn.dataset.vertexIndex ?? -1);
          if (idx >= 0 && snap.boundaryPolygon.length > 3) {
            const undoEntry = snapshotStep2Undo(active, "Hapus sudut batas");
            snap.boundaryPolygon.splice(idx, 1);
            step2.vertex = null;
            for (const key of mapEdits.keys()) if (key.startsWith("vertex:")) mapEdits.delete(key);
            syncBoundaryTransitStationsInDraft(pack, snap, step2);
            await persistStep2WithUndo(pack, snap, undoEntry, "Sudut batas dihapus.");
          }
          return;
        }
        if (mapAction === "seed-geo") {
          const seeded = await apiJson<{ ok?: boolean; snapshot?: GeoSnapshot; error?: string }>(
            "/api/rulebooks/seed-geo",
            {
              packId: active.packId,
              version: active.version,
              boundaryPolygon: snap.boundaryPolygon,
              startPoint: snap.startPoint,
            },
          );
          if (seeded.ok && seeded.snapshot) {
            const undoEntry = snapshotStep2Undo(active, "Muat ulang data peta");
            await persistStep2WithUndo(pack, seeded.snapshot, undoEntry, "Data peta berhasil dimuat ulang.");
          } else {
            errorMsg = seeded.error ?? "Gagal memuat ulang data peta.";
            render();
          }
        }
      })();
      return;
    }

    const action = btn.dataset.action;
    const validationSource = btn.dataset.validateFrom;
    if (action === "save-draft" && validationSource) {
      void runAutomaticValidation(btn);
      return;
    }
    if (!action) return;

    if (action === "create-claim-starter") {
      const fields = ["title", "byline", "city"].map(key => root.querySelector<HTMLInputElement>(`#st-team-${key}`));
      if (btn.disabled || fields.some(field => !field?.reportValidity())) return;
      const [title, byline, cityLabel] = fields.map(field => field!.value.trim());
      const owner = root.querySelector<HTMLSelectElement>("#st-team-owner")?.value;
      const priceIdr = owner === "__official__" ? 0 : Number(root.querySelector<HTMLInputElement>("#st-team-price")?.value || 0);
      btn.disabled = true;
      void (async () => {
        try {
          const result = await apiJson<{ ok?: boolean; record?: StudioLibraryRecord; validation?: DraftValidation; error?: string }>("/api/rulebooks", {
            type: "create-claim-studio-draft", title, byline, cityLabel, priceIdr,
            ...(owner === "__official__" ? { isOfficial: true } : owner ? { communitySlug: owner } : {}),
          });
          if (signal.aborted || view !== "template") return;
          if (result.ok && result.record) {
            go("editor", result.record, "Draf siap disunting.");
            return;
          }
          errorMsg = result.error === "invalid-metadata" ? "Isi judul, nama kreator, dan wilayah." : "Draf belum bisa dibuat. Coba lagi.";
        } catch {
          if (signal.aborted || view !== "template") return;
          errorMsg = "Draf belum bisa dibuat. Periksa koneksi, lalu coba lagi.";
        }
        render();
        fields.forEach((field, index) => {
          const replacement = field && root.querySelector<HTMLInputElement>(`#${field.id}`);
          if (replacement) replacement.value = [title, byline, cityLabel][index];
        });
        const selection = root.querySelector<HTMLSelectElement>("#st-team-owner");
        if (selection && owner) selection.value = owner;
      })();
      return;
    }
    if (action === "save-claim-editor") {
      void flushDirtyFormIfNeeded();
      return;
    }
    if (action === "check-claim-editor") {
      const record = currentLibraryRecord();
      if (!record || !isTeamDraft(record) || validationFeedback?.state === "pending") return;
      void (async () => {
        if (!(await flushDirtyFormIfNeeded())) return;
        const key = selectedKey;
        statusMsg = "";
        errorMsg = "";
        setValidationFeedback({ state: "pending", message: "Memeriksa draf…" });
        let report: DraftValidation | undefined;
        try {
          const result = await apiJson<{ ok?: boolean; validation?: DraftValidation }>("/api/rulebooks", {
            type: "check-claim-studio-draft", packId: record.packId, version: record.version,
          });
          if (result.ok) report = result.validation;
        } catch { /* The validation result below supplies the retry state. */ }
        if (signal.aborted || key !== selectedKey || step !== 4) return;
        validationErrors = report?.errors ?? [];
        validationWarnings = report?.warnings ?? [];
        setValidationFeedback(!report ? { state: "failed", message: "Draf belum bisa diperiksa. Coba lagi." }
          : report.ok ? { state: "passed", message: "Draf siap diuji." }
          : { state: "findings", message: `Validator menemukan ${report.errors.length} masalah pada draf.` });
        const slot = root.querySelector("#st-stepper-slot");
        if (slot) slot.innerHTML = renderStepper(record);
      })();
      return;
    }

    const moreMenu = btn.closest<HTMLDetailsElement>("details.studio-more-menu");
    if (moreMenu) moreMenu.open = false;

    if (action === "open-kelana-ai") {
      kelanaSessionId = null;
      createAsOfficial = false;
      go("ai-create");
      return;
    }
    if (action === "resume-kelana-session") {
      const sid = btn.dataset.sessionId ?? "";
      if (sid) {
        kelanaSessionId = sid;
        go("ai-create");
      }
      return;
    }
    if (action === "delete-kelana-session") {
      const sid = btn.dataset.sessionId ?? "";
      if (!sid) return;
      void (async () => {
        try {
          await kelanaApi.deleteSession(sid);
          kelanaSessions = kelanaSessions.filter((s) => s.sessionId !== sid);
          statusMsg = "Sesi Kelana AI dan panduan pribadinya dihapus.";
          render();
        } catch (err) {
          errorMsg = err instanceof Error ? err.message : "Gagal menghapus sesi.";
          render();
        }
      })();
      return;
    }
    if (action === "open-kelana-review") {
      openKelanaEdit({ mode: "review" });
      return;
    }
    if (action === "kelana-claim-idea") {
      const draft = currentDraft();
      if (!draft || !isClaimStudioPack(draft.pack)) return;
      const targetKey = claimStep3.challengeTarget;
      const lm = draft.pack.geography.landmarks.find(l => l.id === targetKey);
      openKelanaEdit({
        scope: lm ? "object" : "pack",
        targetIds: lm ? [lm.id] : [],
        prompt: lm
          ? `Buatkan 3 ide tantangan observasi fisik di ${lm.name}.`
          : "Buatkan 3 ide tantangan observasi fisik untuk paket ini.",
        idea: {
          mode: true,
          pattern: "see_and_explain",
          primitive: claimStep3.challengePrimitive,
          targetKey,
          count: 3,
        },
      });
      return;
    }
    if (action === "kelana-seek-idea") {
      const draft = currentDraft();
      if (!draft || isClaimStudioPack(draft.pack)) return;
      const fam = seekStep3.family;
      if (fam !== "photo" && fam !== "matching" && fam !== "measuring" && fam !== "tentacles") return;
      const famLabel = fam === "photo" ? "Foto" : fam === "matching" ? "Cocokkan" : fam === "measuring" ? "Ukur" : "Tentakel";
      openKelanaEdit({
        scope: "pack",
        prompt: `Buatkan 3 ide pertanyaan ${famLabel} untuk draf ini.`,
        idea: {
          mode: true,
          pattern: "see_and_explain",
          targetFamily: fam,
          count: 3,
        },
      });
      return;
    }
    if (action === "create-official") {
      if (!hasOfficialAccess()) return;
      createAsOfficial = true;
      go("format");
      return;
    }
    if (action === "open-playtest") {
      const packId = btn.dataset.pack ?? "";
      const version = Number(btn.dataset.version ?? 0);
      const targetRecord = versions.find((record) => record.packId === packId && record.version === version);
      if (targetRecord) openRecordPlaytest(targetRecord);
      return;
    }
    if (action === "import-official-bundle") {
      if (!hasOfficialAccess()) return;
      const activeRecord = currentLibraryRecord();
      if (activeRecord) format = activeRecord.format;
      createAsOfficial = true;
      go("import");
      return;
    }
    if (action === "official-publish" || action === "official-pause" || action === "official-resume") {
      const targetRecord = currentLibraryRecord();
      if (!targetRecord || !targetRecord.isOfficial || !hasOfficialAccess()) return;
      const lifecycleAction = action === "official-publish" ? "publish" : action === "official-pause" ? "pause" : "resume";
      if (formDirty) {
        void (async () => {
          if (!(await flushDirtyFormIfNeeded())) return;
          const fresh = currentLibraryRecord();
          if (fresh && fresh.isOfficial) openOfficialLifecycleDialog(lifecycleAction, fresh, btn);
        })();
        return;
      }
      openOfficialLifecycleDialog(lifecycleAction, targetRecord, btn);
      return;
    }
    if (action === "cancel-official-lifecycle") {
      closeOfficialLifecycleDialog(true);
      return;
    }

    if (action === "confirm-delete-draft") {
      const packId = btn.dataset.pack ?? "";
      const version = Number(btn.dataset.version ?? 0);
      const title = btn.dataset.title ?? packId;
      if (!packId || version < 1) return;
      openDeleteDraftDialog(packId, version, title);
      return;
    }
    if (action === "cancel-delete-draft") {
      closeDeleteDraftDialog(true);
      return;
    }
    if (action === "confirm-archive-version") {
      const packId = btn.dataset.pack ?? "";
      const version = Number(btn.dataset.version ?? 0);
      const title = btn.dataset.title ?? packId;
      if (!packId || version < 1) return;
      openArchiveVersionDialog(packId, version, title);
      return;
    }
    if (action === "cancel-archive-version") {
      closeArchiveVersionDialog(true);
      return;
    }

    const isCreating =
      action === "clone" ||
      action === "import-json" ||
      action === "clone-next-version" ||
      action === "execute-delete-draft" ||
      action === "execute-archive-version" ||
      action === "unarchive-version" ||
      action === "start-draft-playtest";
    if (isCreating) {
      busy = true;
      btn.disabled = true;
    }

    void (async () => {
      errorMsg = "";
      validationErrors = [];

      if (action === "execute-delete-draft") {
        if (!deleteConfirm) return;
        const target = deleteConfirm;
        const res = await apiJson<{ ok?: boolean; error?: string }>("/api/rulebooks", {
          type: "delete-draft",
          packId: target.packId,
          version: target.version,
        });
        if (res.ok) {
          versions = versions.filter((v) => !(v.packId === target.packId && v.version === target.version));
          mapEditsByDraft.delete(`${target.packId}@${target.version}`);
          const account = authState?.user?.userId;
          if (account) writeZoneEdit(zoneDraftStorageKey(account, target.packId, target.version));
          closeDeleteDraftDialog();
          if (view === "editor" && selectedKey === `${target.packId}@${target.version}`) {
            go("home", undefined, `Draf ${target.title} (v${target.version}) berhasil dihapus.`);
          } else {
            statusMsg = `Draf ${target.title} (v${target.version}) berhasil dihapus.`;
            await refresh();
            root.querySelector<HTMLElement>("#studio-page-heading")?.focus({ preventScroll: true });
          }
        } else {
          errorMsg =
            res.error === "invalid-status"
              ? "Hanya draf yang belum diterbitkan yang dapat dihapus."
              : res.error === "field-tests-open"
                ? "Hentikan uji lapangan di Validasi & Ajukan sebelum menghapus draf."
                : res.error === "claim-team-match-started"
                  ? "Draf tidak bisa dihapus karena sesi uji tim sudah dimulai."
                  : res.error ?? "Gagal menghapus draf.";
          render();
          closeDeleteDraftDialog(true);
        }
        return;
      }
      if (action === "execute-archive-version") {
        if (!archiveConfirm) return;
        const target = archiveConfirm;
        const res = await apiJson<{ ok?: boolean; error?: string; record?: StudioLibraryRecord }>("/api/rulebooks", {
          type: "archive-version",
          packId: target.packId,
          version: target.version,
        });
        if (res.ok) {
          closeArchiveVersionDialog();
          statusMsg = `Edisi ${target.title} (v${target.version}) berhasil diarsipkan dari katalog publik.`;
          await refresh();
          root.querySelector<HTMLElement>("#studio-page-heading")?.focus({ preventScroll: true });
        } else {
          errorMsg = res.error === "invalid-status"
            ? "Hanya edisi yang sedang terbit yang dapat diarsipkan."
            : res.error === "forbidden"
              ? "Hanya pemilik edisi atau pemilik komunitas yang dapat mengarsipkan edisi ini."
              : "Gagal mengarsipkan edisi. Coba lagi.";
          render();
          closeArchiveVersionDialog(true);
        }
        return;
      }
      if (action === "unarchive-version") {
        const packId = btn.dataset.pack ?? "";
        const version = Number(btn.dataset.version ?? 0);
        const title = btn.dataset.title ?? packId;
        if (!packId || version < 1) return;
        const res = await apiJson<{ ok?: boolean; error?: string; validation?: { errors: RulebookValidationIssue[] }; record?: StudioLibraryRecord }>("/api/rulebooks", {
          type: "unarchive-version",
          packId,
          version,
        });
        if (res.ok) {
          statusMsg = `Edisi ${title} (v${version}) aktif kembali di katalog publik.`;
          await refresh();
          root.querySelector<HTMLElement>("#studio-page-heading")?.focus({ preventScroll: true });
        } else {
          validationErrors = res.validation?.errors ?? [];
          errorMsg = res.error === "invalid-status"
            ? "Hanya edisi yang diarsipkan yang dapat diaktifkan kembali."
            : res.error === "forbidden"
              ? "Hanya pemilik edisi atau pemilik komunitas yang dapat mengaktifkan kembali edisi ini."
              : res.error === "validation-failed"
                ? "Perbaiki temuan validasi sebelum mengaktifkan edisi kembali."
                : "Gagal mengaktifkan edisi kembali. Coba lagi.";
          render();
        }
        return;
      }
      if (action === "export-json") {
        if (formDirty && !(await flushDirtyFormIfNeeded())) return;
        const active = currentLibraryRecord();
        if (!active) return;
        triggerStudioBundleDownload(active);
        statusMsg = `Bundel JSON ${active.packId} v${active.version} diekspor.`;
        render();
        return;
      }
      if (action === "import-json") {
        const raw = root.querySelector<HTMLTextAreaElement>("#st-json-text")?.value ?? jsonBuffer;
        jsonBuffer = raw;
        const isOfficialImport = hasOfficialAccess() && importCommunitySlug === "__official__";
        const parsed = parseStudioBundleJson(raw, format, { preserveOfficial: isOfficialImport });
        if (!parsed.ok) {
          errorMsg = parsed.error;
          render();
          return;
        }
        if (isOfficialImport) {
          parsed.bundle.pack.meta.isOfficial = true;
          parsed.bundle.pack.meta.priceIdr = 0;
        }
        // Allocate next available version if matching version is immutable.
        const matching = versions.find(
          (v) => v.packId === parsed.bundle.pack.meta.packId && v.version === parsed.bundle.pack.meta.version,
        );
        if (matching && !isEditable(matching)) {
          parsed.bundle.pack.meta.version = 0;
        }
        const res = await apiJson<{
          ok?: boolean;
          record?: StudioLibraryRecord;
          validation?: { ok: boolean; errors: RulebookValidationIssue[] };
          error?: string;
        }>("/api/rulebooks", {
          type: "save-draft",
          pack: parsed.bundle.pack,
          snapshot: parsed.bundle.snapshot,
          rehashSnapshot: true,
          ...(isOfficialImport ? { isOfficial: true } : importCommunitySlug ? { communitySlug: importCommunitySlug } : {}),
        });
        if (res.ok && res.record) {
          const message = res.validation?.ok
            ? `JSON berhasil diimpor sebagai ${res.record.packId} v${res.record.version} dan lolos validator otomatis.`
            : `JSON diimpor sebagai ${res.record.packId} v${res.record.version} dengan kesalahan validasi.`;
          go("editor", res.record, message, res.validation?.errors ?? []);
        } else {
          errorMsg = res.error === "validation-failed" ? "Aturan tim atau landmark belum valid."
            : res.error === "claim-team-lobby-exists" ? "Tutup lobi tim sebelum mengubah draf."
            : res.error === "community-paid-disabled" ? "Edisi komunitas saat ini hanya tersedia gratis (harga Rp0)."
            : res.error === "community-owner-only" ? "Hanya pemilik komunitas yang dapat membuat draf atas nama komunitas."
            : res.error === "official-manager-only" || res.error === "cannot-author-official-pack" ? "Hanya Pengelola Edisi Resmi yang dapat mengimpor Edisi Resmi."
            : res.error ?? "Gagal mengimpor JSON.";
          if (res.validation?.errors.length) {
            validationErrors = res.validation.errors;
            setValidationFeedback({ state: "findings", message: errorMsg });
          }
          render();
        }
        return;
      }
      if (action === "clone") {
        const title = root.querySelector<HTMLInputElement>("#st-title")?.value.trim() ?? "";
        const rawPackId = root.querySelector<HTMLInputElement>("#st-pack-id")?.value.trim() ?? "";
        const rawOwner = root.querySelector<HTMLSelectElement>("#st-community")?.value ?? "";
        const isOfficialClone = hasOfficialAccess() && rawOwner === "__official__";
        cloneFields = {
          templatePackId: root.querySelector<HTMLSelectElement>("#st-template")?.value ?? "",
          packId: rawPackId || slugifyPackTitle(title),
          title,
          byline: root.querySelector<HTMLInputElement>("#st-byline")?.value.trim() ?? "",
          priceIdr: isOfficialClone ? "0" : (root.querySelector<HTMLInputElement>("#st-price")?.value ?? ""),
          communitySlug: rawOwner || undefined,
        };
        const res = await apiJson<{ ok?: boolean; record?: StudioLibraryRecord; error?: string }>("/api/rulebooks", {
          type: "clone-official",
          templatePackId: cloneFields.templatePackId,
          packId: cloneFields.packId,
          title: cloneFields.title,
          byline: cloneFields.byline,
          autoAllocatePackId: !packIdManual,
          ...(isOfficialClone ? { isOfficial: true } : { communitySlug: cloneFields.communitySlug }),
          priceIdr: isOfficialClone ? 0 : Number(cloneFields.priceIdr),
        });
        if (res.ok && res.record) {
          go("editor", res.record, `Draf ${res.record.packId} v${res.record.version} siap disunting.`);
        } else {
          errorMsg = res.error === "pack-unavailable" ? "ID paket ini sudah dipakai. Gunakan ID paket lain."
            : res.error === "invalid-metadata" ? "Isi ID paket, judul, dan nama kreator."
            : res.error === "community-owner-only" ? "Pilih komunitas yang Anda miliki."
            : res.error === "community-paid-disabled" ? "Edisi komunitas hanya tersedia gratis."
            : res.error === "official-manager-only" || res.error === "cannot-author-official-pack" ? "Hanya Pengelola Edisi Resmi yang dapat membuat Edisi Resmi."
            : "Draf belum bisa dibuat. Periksa templat, lalu coba lagi.";
          render();
        }
        return;
      }
      if (action === "clone-next-version") {
        const active = currentLibraryRecord();
        if (!active || !canManageDraft(active)) return;
        const nextPack = structuredClone(active.pack);
        nextPack.meta.version = 0; // Server allocates max_v + 1
        nextPack.meta.isOfficial = Boolean(active.isOfficial);
        if (active.isOfficial) nextPack.meta.priceIdr = 0;
        const res = await apiJson<{ ok?: boolean; record?: StudioLibraryRecord; error?: string }>("/api/rulebooks", {
          type: "save-draft",
          pack: nextPack,
          snapshot: structuredClone(active.snapshot),
          rehashSnapshot: true,
          ...(isTeamDraft(active) && { intent: "studio-edit" }),
          ...(active.isOfficial ? { isOfficial: true } : {}),
        });
        if (res.ok && res.record) {
          go("editor", res.record, `Versi baru ${res.record.packId} v${res.record.version} siap disunting.`);
        } else {
          errorMsg = res.error ?? "Gagal membuat versi baru.";
          render();
        }
        return;
      }
      if (action === "save-draft") {
        const active = currentDraft();
        if (!active) return;
        const { pack: updatedPack, snapshot: updatedSnapshot } = applyFormEdits(active);
        await persistDraft(updatedPack, updatedSnapshot);
        return;
      }
      if (action === "dry-run") {
        if (formDirty && !(await flushDirtyFormIfNeeded())) return;
        const active = currentDraft();
        if (!active) return;
        if (isClaimStudioPack(active.pack)) {
          const lm = active.pack.geography.landmarks[0];
          dryRunSummary = `Uji coba lolos: ${active.pack.geography.zones.length} zona, ${active.pack.geography.landmarks.length} landmark (${lm?.name ?? "-"}), ${active.pack.challenges.backupPool.length} tantangan cadangan, siap diajukan.`;
        } else {
          const st = active.snapshot.stations[0];
          dryRunSummary = `Uji coba lolos: ${active.snapshot.stations.length} stasiun aktif, titik sembunyi uji ${st?.name ?? "-"} (radius ${active.pack.geography.hidingZoneRadiusMeters} m), ${active.pack.deck.cards.length} jenis kartu, siap diajukan.`;
        }
        render();
        return;
      }
      if (action === "start-draft-playtest") {
        if (formDirty && !(await flushDirtyFormIfNeeded())) return;
        const active = currentDraft();
        if (!active) return;
        const res = await apiJson<{
          ok?: boolean;
          roomCode?: string;
          format?: RulebookFormat;
          validation?: { errors: RulebookValidationIssue[] };
          error?: string;
        }>("/api/rulebooks", {
          type: "start-draft-playtest",
          packId: active.packId,
          version: active.version,
          hostName: authState?.user?.displayName?.trim() || active.pack.meta.byline || "Kreator",
        });
        if (res.ok && res.roomCode) {
          const playRoute = (res.format ?? active.format) === "claim-the-city" ? "rulebook-claim" : "rulebook-seek";
          location.assign(`/?play=${playRoute}&room=${encodeURIComponent(res.roomCode)}`);
          return;
        }
        validationErrors = res.validation?.errors ?? [];
        if (res.error === "validation-failed" && validationErrors.length) {
          errorMsg = "";
          validationFeedback = { state: "findings", message: "Perbaiki temuan berikut sebelum membuka ruang uji draf." };
        } else {
          validationFeedback = null;
          errorMsg = res.error ?? "Gagal membuka ruang uji draf.";
        }
        render();
        return;
      }
      if (action === "submit-draft") {
        if (formDirty && !(await flushDirtyFormIfNeeded())) return;
        const active = currentLibraryRecord();
        if (!active) return;
        const res = await apiJson<{ ok?: boolean; validation?: { errors: RulebookValidationIssue[] }; error?: string }>(
          "/api/rulebooks",
          {
            type: "submit-draft",
            packId: active.packId,
            version: active.version,
          },
        );
        if (res.ok) {
          statusMsg = "Draf diajukan ke peninjau editorial.";
          await refresh();
        } else {
          validationErrors = res.validation?.errors ?? [];
          errorMsg = res.validation?.errors.length ? "" : res.error ?? "Gagal mengajukan draf.";
          validationFeedback = null;
          render();
        }
        return;
      }
    })().catch(() => {
      errorMsg = "Perubahan belum bisa dikirim. Periksa koneksi, lalu coba lagi.";
      render();
      if (action === "execute-delete-draft") closeDeleteDraftDialog(true);
      if (action === "execute-archive-version") closeArchiveVersionDialog(true);
    }).finally(() => {
      if (isCreating) {
        busy = false;
        const actionButton = root.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
        if (actionButton && !signal.aborted) actionButton.disabled = false;
      }
    });
  }, { signal });

  root.addEventListener("keydown", event => {
    if (event.key === "Escape" && assistant?.open.peek() && assistantDock.contains(event.target as Node)) {
      event.preventDefault();
      toggleAssistant(false);
    }
  }, { signal });

  root.addEventListener("toggle", event => {
    const details = event.target;
    if (!(details instanceof HTMLDetailsElement) || !details.isConnected || !details.dataset.adminInspect) return;
    const key = details.dataset.adminInspect;
    const inspection = details.querySelector(":scope > .admin-review-inspection");
    if (!details.open) {
      review.expanded.delete(key);
      inspection?.remove();
      return;
    }
    review.expanded.add(key);
    if (inspection || !hasReviewAccess()) return;
    const record = reviewVersions.find(item => `${item.packId}@${item.version}` === key);
    if (record) details.insertAdjacentHTML("beforeend", renderAdminInspection(record));
  }, { capture: true, signal });

  root.addEventListener("submit", event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (form.matches("[data-official-confirm]") && pendingOfficialLifecycle) {
      event.preventDefault();
      const reason = form.querySelector<HTMLTextAreaElement>("#studio-official-reason")?.value ?? "";
      void executeOfficialLifecycle(reason);
      return;
    }
    if (view !== "review" || !hasReviewAccess()) return;
    if (form.matches("[data-admin-grant]")) {
      event.preventDefault();
      const email = new FormData(form).get("email");
      if (typeof email === "string" && email.trim()) void updateAdminAccounts("grant", email.trim());
      return;
    }
    if (!form.matches("[data-admin-confirm]") || !pendingReview) return;
    event.preventDefault();
    const { action, record, email } = pendingReview;
    const input = form.querySelector<HTMLTextAreaElement>("[name=note]");
    const note = input?.value.trim() ?? "";
    if (input?.required && !note) {
      input.setCustomValidity("Isi catatan sebelum melanjutkan.");
      input.reportValidity();
      input.addEventListener("input", () => input.setCustomValidity(""), { once: true, signal });
      return;
    }
    if (action === "revoke" && email) {
      closeReviewDialog();
      void updateAdminAccounts(action, email);
    } else if (record && action !== "revoke") {
      void submitModeration(record, action, note);
    }
  }, { signal });

  function clampSplitWidth(side: "left" | "right", width: number, containerWidth: number): number {
    const min = side === "left" ? 184 : 256;
    const max = Math.min(side === "left" ? 360 : 480, Math.max(min, Math.floor(containerWidth * 0.42)));
    return Math.round(Math.max(min, Math.min(max, width)));
  }

  root.addEventListener("pointerdown", (event) => {
    const gutter = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-split-gutter]");
    if (!gutter) return;
    const side = gutter.dataset.splitGutter as "left" | "right" | undefined;
    const editorEl = gutter.closest<HTMLElement>(".studio-map-editor");
    if (!side || !editorEl || window.innerWidth < 731) return;
    event.preventDefault();
    if (side === "left" && step2.leftRailCollapsed) {
      step2.leftRailCollapsed = false;
      editorEl.dataset.leftCollapsed = "false";
      const sourceEl = editorEl.querySelector<HTMLElement>(".studio-map-source");
      if (sourceEl) sourceEl.dataset.collapsed = "false";
    }
    const rect = editorEl.getBoundingClientRect();
    gutter.setPointerCapture(event.pointerId);
    gutter.dataset.dragging = "true";
    const onMove = (moveEvent: PointerEvent) => {
      const nextWidth = side === "left" ? moveEvent.clientX - rect.left : rect.right - moveEvent.clientX;
      const clamped = clampSplitWidth(side, nextWidth, rect.width);
      if (side === "left") leftRailWidth = clamped;
      else rightRailWidth = clamped;
      syncSplitWidths(editorEl);
      studioMapHandle?.resize();
    };
    const onUp = () => {
      delete gutter.dataset.dragging;
      gutter.removeEventListener("pointermove", onMove);
      gutter.removeEventListener("pointerup", onUp);
      gutter.removeEventListener("pointercancel", onUp);
      studioMapHandle?.resize();
    };
    gutter.addEventListener("pointermove", onMove, { signal });
    gutter.addEventListener("pointerup", onUp, { signal });
    gutter.addEventListener("pointercancel", onUp, { signal });
  }, { signal });

  root.addEventListener("dblclick", (event) => {
    const gutter = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-split-gutter]");
    if (!gutter) return;
    const side = gutter.dataset.splitGutter as "left" | "right" | undefined;
    const editorEl = gutter.closest<HTMLElement>(".studio-map-editor");
    if (!side || !editorEl) return;
    if (side === "left") leftRailWidth = null;
    else rightRailWidth = null;
    syncSplitWidths(editorEl);
    studioMapHandle?.resize();
  }, { signal });

  root.addEventListener("keydown", (event) => {
    const gutter = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-split-gutter]");
    if (!gutter || (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home")) return;
    const side = gutter.dataset.splitGutter as "left" | "right" | undefined;
    const editorEl = gutter.closest<HTMLElement>(".studio-map-editor");
    if (!side || !editorEl || window.innerWidth < 731) return;
    event.preventDefault();
    if (event.key === "Home") {
      if (side === "left") leftRailWidth = null;
      else rightRailWidth = null;
      syncSplitWidths(editorEl);
      studioMapHandle?.resize();
      return;
    }
    const panel = editorEl.querySelector<HTMLElement>(side === "left" ? ".studio-map-source" : ".studio-map-side");
    const currentWidth = panel?.getBoundingClientRect().width ?? (side === "left" ? 236 : 312);
    const delta = event.key === "ArrowRight" ? 24 : -24;
    const nextWidth = side === "left" ? currentWidth + delta : currentWidth - delta;
    const clamped = clampSplitWidth(side, nextWidth, editorEl.getBoundingClientRect().width);
    if (side === "left") {
      step2.leftRailCollapsed = false;
      leftRailWidth = clamped;
    } else {
      rightRailWidth = clamped;
    }
    syncSplitWidths(editorEl);
    studioMapHandle?.resize();
  }, { signal });

  onAuthChange((next) => {
    const accountChanged = next.user?.userId !== authState?.user?.userId;
    if (accountChanged) {
      closeDeleteDraftDialog();
      closeOfficialLifecycleDialog();
      destroySeekPlaytest();
      clearStagedMapEdits();
      importCommunitySlug = "";
      createAsOfficial = false;
    }
    if (accountChanged || next.user?.role !== "admin") {
      isAdmin = false;
      clearReview();
    }
    if (accountChanged || !next.user?.isOfficialManager) {
      isOfficialManager = false;
      createAsOfficial = false;
      closeOfficialLifecycleDialog();
    }
    authState = next;
    if (next.authenticated) {
      authRequired = false;
      loading = true;
      errorMsg = "";
      render();
      void refresh();
    } else {
      handleStudioAuthRequired();
    }
  }, signal);

  if (!authState) {
    void fetchAuthMe(signal).then((fresh) => {
      if (signal.aborted) return;
      authState = fresh;
      render();
    });
  }

  render();
  void refresh();
  return () => {
    lifetime.abort();
    renderPreact(null, mastSlot);
    destroyFieldPlaytests();
    destroySeekPlaytest();
    destroyAssistant();
    const teamSlot = root.querySelector("#st-claim-team-fields");
    if (teamSlot) renderPreact(null, teamSlot);
    for (const unmount of studioPanelUnmounts.splice(0)) unmount();
    closeDeleteDraftDialog();
    closeArchiveVersionDialog();
    closeOfficialLifecycleDialog();
    closeReviewDialog();
    window.clearInterval(dryClock);
    destroyPoiDrawer();
    destroyStep2Map();
  };
}
