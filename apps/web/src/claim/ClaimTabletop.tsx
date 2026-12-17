import { signal } from "@preact/signals";
import type { ComponentChildren, RefObject } from "preact";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { animate } from "motion";
import type {
  AuthMeReply, ClaimPlaytestInvitation, ClaimRoomInvitation, ClaimSandboxAuditEntry, ClaimSandboxView, ClaimTeamChallengeView, ClaimTeamHistoryEvent, ClaimTeamLandmarkOwnershipView, ClaimTeamLobbyView, ClaimTeamRoomInfo,
  ClaimTeamChallengeResponse, ClaimTeamPhotoSummary, ClaimTeamRoomMode, LocationFix,
} from "@kelana-ria/contracts";
import { closeAuthModal, fetchAuthMe, onAuthChange, openAuthModal } from "../auth-modal";
import type { BoardMapHandle, BoardMapUpdateOptions } from "../board-map";
import { getLocation, LocationError } from "../device-location";
import { createLiveLocationWatcher, type LiveLocationWatcher } from "../live-location";
import { isSimulatedLocationAllowed } from "../runtime-config";
import { createGameFxController, GameFxOverlay } from "../game-fx-overlay";
import { createGameFeedback, GameFeedbackContext } from "../game-feedback";
import { animatePop, motionAllowed, motionEaseOut } from "../game-motion";
import { closeLobbyDialog, openConfirmDialog } from "../lobby-ui";
import { LobbyNextAction, PlayerLobby } from "../player-lobby";
import { PageHeader } from "../ui/PageHeader";
import { fetchMapConfig } from "../map-config";
import { RoomRecoveryStatus } from "../ui/RoomRecoveryStatus";
import { createRoomEventBridge, type RoomConnectionState } from "../room-events";
import { MapHost } from "../ui/MapHost";
import { GameFeedbackSettings } from "../ui/GameFeedbackSettings";
import { DirectionsLink } from "../ui/LocationWidgets";
import { mountPreact } from "../ui/mount";
import { RollingClock, RollingNumber } from "../ui/RollingNumber";
import { LandmarkPicker } from "./LandmarkPicker";
import { cityArt, cityScene, cityToken } from "./city-art";
import { HighFive, type SendHighFive } from "./HighFive";
import "../ui/game-frames.css";
import { copyTabletopText, sendTabletop, submitClaimPlaytestAnswer, tabletopError, teamName, type TabletopMatch } from "./tabletop-api";
import { CurseStatus } from "./TabletopCurseCards";
import { cardNames } from "./TabletopCardFace";
import { SandboxAudit, SandboxControls } from "./ClaimSandboxControls";
import { TabletopRewards } from "./TabletopRewards";
import { claimBoardCues, claimLobbyCues } from "./claim-feedback";
import { ClaimResultSprite, useClaimResultFx, type ClaimLandmarkFx } from "./claim-result-fx";
import { ClaimCaptainSharingNotice, ClaimInviteLobby, ClaimTeamColorPicker, JoinClaimTeam, lobbyTeamColor } from "./ClaimInviteLobby";
import { ClaimTeamNames } from "./claim-team-names";
import { ClaimPlayerQueue, claimQueueOutcomeLabel, type QueuePresenceCheck } from "./ClaimPlayerQueue";
import { ClaimPostGame, ClaimStandings } from "./ClaimPostGame";
import {
  ClaimChallengeAttempt, ClaimChallengeBrief, ClaimChallengeInstructions, ClaimChallengeResult, ClaimChallengeScreen,
  type ChallengeOwnershipState, type ChallengeSubmission, type ChallengeSubmissionStatus,
} from "./ClaimChallengeScreen";
import "./claim-tabletop.css";
import "./claim-player-board.css";
import "./city-play.css";
import "./rush-match.css";

type Room = {
  lobby: ClaimTeamLobbyView;
  info: ClaimTeamRoomInfo;
  board: TabletopMatch | null;
  received: number;
  restored: boolean;
  sandbox?: ClaimSandboxView;
};
type Act = (type: string, fields?: Record<string, unknown>) => Promise<boolean | undefined>;
type FieldFeedback = { type?: string; landmarkId?: string; attemptId?: string; message: string };

const duration = (ms: number) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};
const requiresLocation = new Set(["start", "submit", "wait", "activate-shield", "permanent-lock"]);

export function mountClaimTabletop(root: HTMLElement, onExit: () => void) {
  const params = new URLSearchParams(location.search);
  const packId = params.get("pack") ?? "";
  const version = Number(params.get("version"));
  const play = params.get("play");
  const publicMode = play === "claim-field";
  const playtestRoom = params.get("playtestRoom") ?? undefined;
  const hasInvitedLobby = publicMode || playtestRoom !== undefined;
  const inviteMode = playtestRoom !== undefined || (publicMode && params.get("invite") === "1");
  const publicRoom = publicMode ? params.get("claimRoom") ?? "" : undefined;
  if (!/^[\w-]{1,100}$/.test(packId) || !Number.isSafeInteger(version) || version <= 0 ||
      (publicMode && !/^C-[a-f0-9]{32}$/.test(publicRoom ?? "")) ||
      (playtestRoom !== undefined && (!/^[a-f0-9]{32}$/.test(playtestRoom) ||
        (play !== "claim-sandbox" && play !== "claim-tabletop" && play !== "claim-field-preview")))) {
    return mountPreact(root, () => hasInvitedLobby
      ? <PlayerLobby format="claim-the-city" title="Undangan Ruang" context="Undangan">
        <p class="player-lobby-error" role="alert">Tautan undangan tidak lengkap. Periksa kembali tautan atau minta undangan baru dari penyelenggara.</p>
        <button class="secondary" type="button" onClick={onExit}>Kembali ke Arena</button>
      </PlayerLobby>
      : <div class="claim-tabletop" data-testid="claim-tabletop-invalid">
        <p role="alert">Tautan undangan Tabletop tidak lengkap. Minta tautan baru dari kreator.</p>
        <div class="tabletop-actions">
          <button class="secondary" type="button" onClick={onExit}>Kembali ke Arena</button>
        </div>
      </div>);
  }
  const sandboxMode = play === "claim-sandbox";
  const fieldMode = publicMode || play === "claim-field-preview";
  const newPlaytestLayout = Boolean(playtestRoom && (fieldMode || sandboxMode));
  const playerLayout = publicMode || newPlaytestLayout;
  const modeLabel = newPlaytestLayout ? sandboxMode ? "Sandbox" : "Uji Lapangan" : undefined;
  const title = publicMode ? "Claim the City" : fieldMode ? "Uji lapangan privat" : sandboxMode ? "Sandbox fasilitator" : "Competitive Tabletop";
  const roomMode: ClaimTeamRoomMode = fieldMode ? "real-gps" : sandboxMode ? "sandbox" : "competitive-tabletop";
  const key = { packId, version, roomMode, publicRoom, playtestRoom };
  const eventPath = fieldMode ? "" : sandboxMode ? "sandbox/" : "tabletop/";
  const roomQuery = publicRoom ? `?claimRoom=${publicRoom}` : playtestRoom ? `?playtestRoom=${playtestRoom}` : "";
  const studioHref = `/?play=rulebook-studio&studio=editor&format=claim-the-city&draft=${encodeURIComponent(packId)}&version=${version}&step=4`;
  const controller = new AbortController();
  const { signal: lifetime } = controller;
  const feedback = createGameFeedback(root, lifetime);
  const auth = signal<AuthMeReply | null>(null);
  const room = signal<Room | null>(null);
  const invitation = signal<ClaimRoomInvitation | ClaimPlaytestInvitation | null>(null);
  const history = signal<ClaimTeamHistoryEvent[] | null>(null);
  const audit = signal<ClaimSandboxAuditEntry[] | null>(null);
  const busy = signal(false);
  const cardBusy = signal(false);
  const error = signal("");
  const fieldError = signal<FieldFeedback>();
  const queueError = signal<{ rightId: string; message: string }>();
  const cardError = signal("");
  const pendingLobbyAction = signal("");
  const lobbyErrorAction = signal("");
  const focusTeam = signal<string>();
  const accountCopied = signal(false);
  const connection = signal<RoomConnectionState>(navigator.onLine ? "connected" : "offline");
  const notice = signal("");
  const simulatedLocationAllowed = signal(false);
  const simulatedLocationId = signal<string>("device");
  if (fieldMode) {
    void isSimulatedLocationAllowed(lifetime).then(allowed => {
      if (!lifetime.aborted) simulatedLocationAllowed.value = allowed;
    });
  }

  async function resolveFieldFix() {
    const selectedId = simulatedLocationAllowed.value ? simulatedLocationId.value : "device";
    const map = room.value?.board?.map;
    if (selectedId !== "device" && map) {
      const point = selectedId === "start"
        ? map.start
        : map.landmarks.find(landmark => landmark.id === selectedId);
      if (point) {
        return {
          latitude: point.latitude,
          longitude: point.longitude,
          accuracy: 8,
          timestamp: Date.now(),
        };
      }
    }
    return getLocation();
  }

  async function shareCaptainPosition(signal: AbortSignal) {
    const session = AbortSignal.any([signal, lifetime]);
    const epoch = accountEpoch;
    const canShare = () => {
      const board = room.peek()?.board;
      return !session.aborted && epoch === accountEpoch && fieldMode && !document.hidden && navigator.onLine &&
        connection.peek() === "connected" && board?.scope === "team" && board.match.isCaptain && !board.match.ended;
    };
    if (!canShare()) return false;
    const fix = await resolveFieldFix();
    if (!canShare()) return false;
    const reply = await sendTabletop(key, "share-claim-captain-position", { fix }, session);
    if (!reply.ok) {
      if (reply.status === 401 || reply.status === 403 || reply.status === 409) void sync();
      throw new Error(tabletopError(reply.data.error));
    }
    return true;
  }
  let uncertain: {
    type: string;
    signature: string;
    actionId?: string;
    attemptId?: string;
    rightId?: string;
  } | undefined;
  let revision = 0;
  let syncFlight: Promise<void> | undefined;
  let accountEpoch = 0;
  let admitted = false;
  let recovering = true;
  document.addEventListener("visibilitychange", () => { recovering = true; }, { signal: lifetime });

  const bridge = createRoomEventBridge({
    signal: lifetime,
    revisionStream: { field: "revision", url: () => `/api/rulebooks/claim-team/${eventPath}${packId}/${version}/events${roomQuery}` },
    getActiveRoom: () => admitted && !room.value?.board?.match.ended
      ? { code: publicRoom ?? playtestRoom ?? packId, stateRev: revision } : null,
    isBusy: () => busy.value || (hasInvitedLobby && cardBusy.value),
    onSync: () => sync(),
    onConnectionChange: state => {
      if (state !== "connected") recovering = true;
      if (state === "offline") feedback.play("warn");
      connection.value = state;
    },
    heartbeatMs: 4000,
  });

  function sync() {
    if (syncFlight) return syncFlight;
    if ((!hasInvitedLobby && !auth.value?.authenticated) || lifetime.aborted) return Promise.resolve();
    const epoch = accountEpoch;
    const recoveryEpoch = bridge.beginRead();
    const current = () => !lifetime.aborted && epoch === accountEpoch && recoveryEpoch === bridge.getRecoveryEpoch();
    syncFlight = (async () => {
      try {
        const reply = await sendTabletop(key, "read-claim-team-lobby", {}, lifetime);
        if (!current()) return;
        if (!reply.ok || !reply.data.lobby || !reply.data.room) {
          if (reply.status === 404 || reply.status === 401) {
            admitted = false;
            room.value = null;
            history.value = null;
            audit.value = null;
            if (inviteMode && reply.status === 404) {
              const result = await sendTabletop(key, "read-claim-invite", {}, lifetime);
              if (!current()) return;
              invitation.value = result.data.invitation ?? null;
              bridge.markSynced();
              if (!invitation.value) error.value = tabletopError("claim-invite-closed");
            } else error.value = !auth.value?.authenticated && publicMode
              ? "Ruang tidak tersedia. Masuk kembali jika kursimu terhubung ke akun."
              : tabletopError(reply.data.error);
            if (reply.status === 401) void fetchAuthMe(lifetime).catch(() => {});
          } else bridge.markUnavailable();
          return;
        }
        const { lobby, room: info, started } = reply.data;
        if (fieldMode && !hasInvitedLobby && !info.briefing) {
          admitted = false;
          room.value = null;
          error.value = "Tautan ini belum memiliki ruang uji lapangan dengan keberangkatan terpisah.";
          return;
        }
        let board: TabletopMatch | null = null;
        let sandbox: ClaimSandboxView | undefined;
        let actionAccepted = false;
        const pending = uncertain;
        revision = Math.max(revision, reply.data.revision ?? 0);
        if (started) {
          const state = await sendTabletop(key, "read-claim-team-match", {
            ...(pending?.actionId && { receiptActionId: pending.actionId }),
          }, lifetime);
          if (!current()) return;
          const data = state.data;
          if (!state.ok || !data.scope) {
            if (state.status === 404 || state.status === 401) {
              admitted = false;
              room.value = null;
              history.value = null;
              audit.value = null;
              error.value = tabletopError(data.error);
            } else bridge.markUnavailable();
            return;
          }
          actionAccepted = data.actionAccepted === true;
          const map = fieldMode ? data.field?.map : data.tabletop?.map;
          if (!map) throw new Error("Missing Claim room map");
          const movement = data.tabletop?.movement ?? null;
          const captainPositions = data.captainPositions ?? [];
          board = data.scope === "team" ? { scope: data.scope, match: data.match, map, movement, captainPositions }
            : { scope: data.scope, match: data.match, map, movement, captainPositions };
          sandbox = data.sandbox;
          revision = Math.max(revision, data.revision ?? 0);
        }
        const restored = recovering || !admitted;
        const previous = room.peek();
        if (!restored && previous) {
          const cues = previous.board && board ? claimBoardCues(previous.board, board, lobby.teams)
            : board ? new Set(["result"] as const) : claimLobbyCues(previous.lobby, lobby);
          for (const cue of cues) feedback.play(cue);
          if (previous.sandbox && sandbox && previous.sandbox.paused !== sandbox.paused) feedback.play("notice");
        }
        if (!admitted) error.value = "";
        admitted = true;
        recovering = false;
        invitation.value = null;
        room.value = { lobby, info, board, received: performance.now(), restored, sandbox };
        if (pending && pending === uncertain) {
          const start = pending.type === "start-claim-team-match";
          if (actionAccepted || (start && started)) {
            notice.value = start ? "Pertandingan sudah dimulai." : "Aksi terakhir diterima. Ruang sudah diperbarui.";
            uncertain = undefined;
          } else if (start) {
            notice.value = "Lobi sudah diperiksa. Pertandingan belum dimulai. Kamu bisa mencoba lagi.";
          } else if (board?.scope === "team" && board.match.isCaptain && !board.match.ended &&
            (!pending.attemptId || board.match.attempt?.id === pending.attemptId) &&
            (!pending.rightId || board.match.claimRight?.id === pending.rightId)) {
            notice.value = "Aksi terakhir belum tercatat. Periksa tugas yang tersedia sebelum mengirim ulang.";
          } else {
            notice.value = "Tugas terakhir sudah berakhir atau izin tim berubah.";
            uncertain = undefined;
          }
        }
        bridge.markSynced();
      } catch {
        if (current()) bridge.markUnavailable();
      }
    })().finally(() => { syncFlight = undefined; });
    return syncFlight;
  }

  onAuthChange(next => {
    const previous = auth.value;
    auth.value = next;
    if (!previous || previous.user?.userId !== next.user?.userId) {
      const epoch = ++accountEpoch;
      admitted = false;
      revision = 0;
      room.value = null;
      uncertain = undefined;
      notice.value = "";
      invitation.value = null;
      history.value = null;
      audit.value = null;
      error.value = "";
      fieldError.value = undefined;
      queueError.value = undefined;
      cardError.value = "";
      focusTeam.value = undefined;
      lobbyErrorAction.value = "";
      accountCopied.value = false;
      bridge.sync();
      const pending = syncFlight ?? Promise.resolve();
      void pending.then(() => { if (epoch === accountEpoch) return sync(); });
    }
  }, lifetime);
  void fetchAuthMe(lifetime).then(next => {
    if (!lifetime.aborted && !auth.value) {
      auth.value = next;
      void sync();
    }
  }).catch(() => {
    if (!lifetime.aborted) {
      auth.value = { authenticated: false, user: null, allowSandboxOtp: false };
      bridge.markUnavailable();
      if (inviteMode) void sync();
    }
  });

  const act: Act = async (type, fields = {}) => {
    let action = fields.action as { actionId?: string; type?: string; landmarkId?: string; attemptId?: string; rightId?: string } | undefined;
    const cardAction = type === "claim-team-match-action" &&
      (action?.type === "resolve-reward" || action?.type?.startsWith("activate-"));
    const fieldAction = playerLayout && action && ["start", "submit", "abandon", "permanent-lock", "select-location"].includes(action.type ?? "") ? action : undefined;
    const rightId = playerLayout && (action?.type === "wait" || action?.type === "leave-queue") ? action.rightId : undefined;
    const reconcileAction = Boolean(hasInvitedLobby && (action?.actionId || type === "start-claim-team-match"));
    if (connection.peek() !== "connected" && !type.startsWith("read-")) return;
    const pending = cardAction ? cardBusy : busy;
    if (pending.value || (hasInvitedLobby && !type.startsWith("read-") && (busy.value || cardBusy.value))) return;
    const signature = reconcileAction ? JSON.stringify([type, action?.type,
      action?.type === "submit" ? action.attemptId
        : action && Object.entries(action).filter(([key]) => key !== "actionId" && key !== "fix")]) : "";
    if (action && uncertain?.signature === signature && uncertain.actionId) {
      action = { ...action, actionId: uncertain.actionId };
      fields = { ...fields, action };
    }
    const submitted = { type, signature, actionId: action?.actionId, attemptId: action?.attemptId, rightId };
    if (reconcileAction) {
      uncertain = undefined;
      notice.value = "";
    }
    function markUncertain() {
      if (reconcileAction) uncertain = submitted;
      bridge.markUnavailable();
    }
    const epoch = accountEpoch;
    pending.value = true;
    const report = (message: string) => {
      if (fieldAction) {
        fieldError.value = message ? {
          type: fieldAction.type, landmarkId: fieldAction.landmarkId, attemptId: fieldAction.attemptId, message,
        } : undefined;
      } else if (rightId) queueError.value = message ? { rightId, message } : undefined;
      else if (playerLayout && cardAction) cardError.value = message;
      else error.value = message;
    };
    report("");
    const inPlayerLobby = hasInvitedLobby && !room.value?.board;
    if (inPlayerLobby) {
      pendingLobbyAction.value = type;
      lobbyErrorAction.value = type;
    }
    try {
      if (lifetime.aborted || epoch !== accountEpoch) return;
      if (fieldMode && action?.type && requiresLocation.has(action.type)) {
        const fix = await resolveFieldFix();
        if (lifetime.aborted || epoch !== accountEpoch) return;
        fields = { ...fields, action: { ...action, fix } };
      }
      const result = fieldMode && playtestRoom && action?.type === "submit"
        ? await submitClaimPlaytestAnswer({ ...key, playtestRoom }, fields.action, lifetime)
        : await sendTabletop(key, type, fields, lifetime);
      if (lifetime.aborted || epoch !== accountEpoch) return;
      if (reconcileAction && (result.status === 408 || result.status >= 500)) {
        markUncertain();
        return;
      }
      if (!result.ok) {
        report(tabletopError(result.data.error));
        if (result.data.error !== "wrong-answer") feedback.play("warn"); // The committed cooldown cues both teammates.
      }
      if (result.ok && inviteMode && typeof fields.teamId === "string" &&
          (type === "join-claim-invite" || (type === "move-claim-invite-player" && fields.memberId === undefined))) {
        focusTeam.value = fields.teamId;
      }
      if (type === "read-claim-team-history" && result.ok) {
        history.value = result.data.events ?? [];
        audit.value = result.data.sandboxAudit ?? null;
      }
      return result.ok;
    } catch (cause) {
      if (!lifetime.aborted && epoch === accountEpoch) {
        if (cause instanceof LocationError) {
          report(cause.message);
          feedback.play("warn");
          return false;
        }
        markUncertain();
        if (!reconcileAction) report(tabletopError());
      }
    } finally {
      if (!lifetime.aborted) {
        await syncFlight;
        if (epoch === accountEpoch && navigator.onLine) await sync();
        pending.value = false;
        if (inPlayerLobby) pendingLobbyAction.value = "";
        bridge.sync();
      }
    }
  };

  async function refreshTeam() {
    const epoch = accountEpoch;
    await syncFlight;
    const before = room.value;
    await sync();
    const state = room.value;
    const board = state?.board;
    return epoch === accountEpoch && state !== before && board?.scope === "team" ? board.match : undefined;
  }

  async function verifyAttempt(id: string) {
    const team = await refreshTeam();
    return Boolean(team?.isCaptain && team.attempt?.id === id && team.attempt.deadline > team.now);
  }

  const sendHighFive: SendHighFive = async landmarkId => {
    const epoch = accountEpoch;
    try {
      const reply = await sendTabletop(key, "claim-high-five", { landmarkId }, lifetime);
      return reply.ok;
    } catch {
      return false;
    } finally {
      await syncFlight;
      if (!lifetime.aborted && epoch === accountEpoch) await sync();
    }
  };

  async function loadPostGameHistory() {
    const epoch = accountEpoch;
    try {
      const reply = await sendTabletop(key, "read-claim-team-history", {}, lifetime);
      if (lifetime.aborted || epoch !== accountEpoch || !reply.ok || !reply.data.events) return false;
      history.value = reply.data.events;
      audit.value = reply.data.sandboxAudit ?? null;
      return true;
    } catch {
      return false;
    }
  }

  async function loadPostGamePhotos() {
    const epoch = accountEpoch;
    try {
      const reply = await sendTabletop(key, "list-claim-team-photos", {}, lifetime);
      if (!lifetime.aborted && epoch === accountEpoch && reply.ok) return reply.data.photos;
    } catch {
      return undefined;
    }
  }

  function postGamePhotoHref(photo: ClaimTeamPhotoSummary) {
    return `/api/rulebooks/claim-team/photos/${packId}/${version}/${encodeURIComponent(photo.attemptId)}/${photo.photoIndex}${roomQuery}`;
  }

  const renewQueuePresence: QueuePresenceCheck = async (rightId, cleanup, manual) => {
    const signal = AbortSignal.any([lifetime, cleanup]);
    const epoch = accountEpoch;
    function queuedTeam() {
      const board = room.value?.board;
      if (signal.aborted || epoch !== accountEpoch || document.hidden || !navigator.onLine ||
          connection.peek() !== "connected" || board?.scope !== "team" || !board.match.isCaptain || board.match.ended) return;
      const right = board.match.claimRight;
      return right?.status === "queued" && right.id === rightId ? right : undefined;
    }
    if (!queuedTeam()) return;
    let fix;
    let deviceError: string | undefined;
    try {
      fix = await resolveFieldFix();
    } catch (cause) {
      deviceError = cause instanceof LocationError && cause.code === "gps-denied"
        ? "Izin lokasi ditolak. Aktifkan izin lokasi di browser, lalu periksa lokasi lagi."
        : "Posisi belum tersedia. Coba periksa lokasi lagi dari tempat aman.";
    }
    const current = queuedTeam();
    if (!current) return;
    try {
      // Without a usable fix, let the server apply its existing grace rule.
      const reply = await sendTabletop(key, "claim-team-match-action", {
        action: { type: "queue-presence", rightId, ...(fix && { fix }) },
      }, signal);
      if (manual || current.presence.status === "unverified" || !reply.ok) await sync();
      if (queuedTeam()) return deviceError ?? (reply.ok ? undefined : tabletopError(reply.data.error));
    } catch {
      if (queuedTeam()) return deviceError ?? "Posisi belum dapat dikonfirmasi. Periksa sambungan ruang.";
    }
  };

  function TabletopRoom() {
    const [guideOpen, setGuideOpen] = useState(false);
    const current = room.value;
    const invite = invitation.value;
    const teamNames = new Map(current?.lobby.teams.map(team => [team.teamId, team.name]));
    const playerLobby = hasInvitedLobby && !current?.board;
    const playerBoard = playerLayout && current?.board && !current.board.match.ended;
    const sharedResult = (fieldMode || newPlaytestLayout) && current?.board?.match.ended;
    const playerTeam = current?.board?.scope === "team" ? current.board.match : undefined;
    const isOrganizer = current?.lobby.isOrganizer;
    const lobbyTitle = current?.lobby.invite?.title ?? current?.info.title ?? invite?.title ?? title;
    const recoveryState = connection.value;
    const actionBusy = busy.value || (hasInvitedLobby && cardBusy.value) || recoveryState !== "connected";
    const returnToStudio = !publicMode && isOrganizer && <a class="secondary" href={studioHref}>Kembali ke Studio</a>;
    const action = lobbyErrorAction.value;
    const joinError = action === "join-claim-invite" ? error.value : undefined;
    const scopedError = playerLobby && ((invite || current?.lobby.invite) &&
      ["join-claim-invite", "save-claim-invite-team", "set-claim-team-ready", "start-claim-team-match"].includes(action) ||
      current && action === "start-claim-team-match");
    function leavePlayerLobby() {
      const seated = current?.lobby.invite && current.lobby.teamId;
      if (!isOrganizer && !seated) {
        onExit();
        return;
      }
      openConfirmDialog({
        title: isOrganizer ? "Tutup ruang untuk semua pemain?" : "Keluar dari ruang?",
        body: isOrganizer ? "Undangan ini akan ditutup dan semua pemain keluar dari ruang tunggu."
          : "Kursimu akan dilepas. Perubahan anggota membatalkan kesiapan tim.",
        confirmLabel: isOrganizer ? "Tutup ruang" : "Keluar dari ruang",
        danger: true,
        onConfirm: async () => {
          if (await act(isOrganizer ? "close-claim-team-lobby" : "move-claim-invite-player", isOrganizer ? {} : { teamId: null })) {
            if (playtestRoom && isOrganizer) location.assign(studioHref);
            else onExit();
          }
        },
      });
    }

    const activeHeaderCurse = playerTeam?.curse.active && playerTeam.curse.active.expiresAt > playerTeam.now
      ? playerTeam.curse.active.cardType : undefined;
    const tabletopTitle = playerBoard ? lobbyTitle : current?.lobby.invite?.title ?? invite?.title ?? title;
    const playtestContext = modeLabel ? ` · ${modeLabel}` : "";
    const tabletopContext = playerBoard
      ? `Claim the City · ${playerTeam ? teamNames.get(playerTeam.teamId) ?? teamName(playerTeam.teamId) : "Pengamat"}${playtestContext}${modeLabel && sandboxMode ? ` · ${current.info.speed}×` : ""}`
      : fieldMode ? "Claim the City · GPS kapten"
      : `Claim the City · Uji privat virtual${current ? ` · ${current.info.speed}×` : ""}`;
    const canFinishMatch = Boolean(isOrganizer && current?.board && !current.board.match.ended);
    function confirmFinishMatch() {
      openConfirmDialog({
        title: "Akhiri pertandingan sekarang?",
        body: "Skor saat ini akan langsung dikunci, tantangan aktif ditutup, dan semua tim berpindah ke layar Hasil Akhir.",
        confirmLabel: "Akhiri pertandingan",
        danger: true,
        onConfirm: async () => {
          await act("finish-claim-team-match");
        },
      });
    }
    const menu = <details class="tabletop-menu">
      <summary>Lainnya</summary>
      <GameFeedbackSettings icons />
      <button type="button" class="secondary" disabled={busy.value} onClick={() => void sync()}>Perbarui ruang</button>
      {canFinishMatch && <button type="button" class="secondary claim-finish-btn" disabled={actionBusy}
        onClick={confirmFinishMatch}>Akhiri Pertandingan</button>}
      <button type="button" class="secondary" onClick={onExit}>Keluar</button>
    </details>;
    const body = <>
      {!playerLobby && !sharedResult && (current?.board
        ? <header class="tabletop-header" data-curse={activeHeaderCurse}>
          <div><h1>{tabletopTitle}</h1><p>{tabletopContext}</p></div>
          {playerBoard && playerTeam && <span class="claim-player-role" data-augmented-ui="tl-clip br-clip border">{playerTeam.isCaptain ? "Kapten" : "Anggota"}</span>}
          {returnToStudio}
          {menu}
        </header>
        : <>
          <PageHeader title={tabletopTitle} actions={<>{returnToStudio}{menu}</>} />
          <p>{tabletopContext}</p>
        </>)}
      {!sharedResult && <RoomRecoveryStatus state={recoveryState} notice={notice.value}
        onRetry={() => { if (admitted) bridge.retry(); else void sync(); }} />}
      {sharedResult && notice.value && <p role="status">{notice.value}</p>}
      {error.value && !scopedError && <p class="tabletop-error" role="alert">{error.value}</p>}
      {!auth.value && <p role="status">Memeriksa akun…</p>}
      {hasInvitedLobby && auth.value && !current && !invite && !error.value && recoveryState === "connected" &&
        <p role="status">Memeriksa kursi dan keadaan permainan…</p>}
      {invite && !current && <JoinClaimTeam teams={invite.teams} busy={busy.value} act={act}
        accountName={auth.value?.user?.displayName} maxTeamSize={invite.maxTeamSize} error={joinError} focus />}
      {auth.value && !auth.value.authenticated && !current && !invite && (!hasInvitedLobby || error.value) && <button type="button" class="primary"
        onClick={() => openAuthModal({ reason: `Masuk dengan akun yang diundang ke ${title}.` })}>Masuk dengan Email</button>}
      {auth.value?.user && !current && !inviteMode && <section>
          <p>Bagikan ID akun ini secara privat kepada {publicMode ? "penyelenggara" : "kreator"} agar dapat dimasukkan ke tim.</p>
        <div class="tabletop-actions">
          <label>ID akunmu<input value={auth.value.user.userId} readOnly /></label>
          <button type="button" class="secondary" onClick={event => {
            const field = event.currentTarget.parentElement?.querySelector("input");
            if (field) copyTabletopText(field.value, field, () => { accountCopied.value = true; });
          }}>{accountCopied.value ? "ID disalin" : "Salin ID akun"}</button>
          <button type="button" class="primary" onClick={() => void sync()}>Buka lobi</button>
        </div>
      </section>}
      {current && <ClaimTeamNames.Provider value={id => teamNames.get(id) ?? teamName(id)}>
        {current.board
          ? <Board key={accountEpoch} room={current} board={current.board} act={act} playerLayout={playerLayout} modeLabel={modeLabel}
            title={lobbyTitle} packId={packId} sendHighFive={sendHighFive} loadPostGameHistory={loadPostGameHistory}
            loadPostGamePhotos={loadPostGamePhotos} photoHref={postGamePhotoHref} refresh={sync}
            returnToStudio={modeLabel && isOrganizer ? studioHref : undefined} onExit={onExit}
            verifyAttempt={verifyAttempt} refreshTeam={refreshTeam} renewQueuePresence={renewQueuePresence}
            shareCaptainPosition={shareCaptainPosition}
            fieldError={fieldError.value} queueError={queueError.value} cardError={cardError.value}
            recoveryNotice={notice.value} retryConnection={() => bridge.retry()}
            simulatedLocationAllowed={fieldMode && simulatedLocationAllowed.value}
            simulatedLocationId={simulatedLocationId.value}
            onSimulatedLocationChange={id => { simulatedLocationId.value = id; }}
            connection={recoveryState} busy={actionBusy} cardBusy={cardBusy.value || recoveryState !== "connected"} events={history.value} audit={audit.value} />
          : current.lobby.invite
            ? <ClaimInviteLobby lobby={{ ...current.lobby, invite: current.lobby.invite }} info={current.info} busy={actionBusy}
              act={act} accountName={auth.value?.user?.displayName}
              linkOnly={Boolean(playtestRoom)}
              pending={pendingLobbyAction.value} error={error.value ? { action, message: error.value } : undefined}
              guideOpen={guideOpen} onCloseGuide={() => setGuideOpen(false)}
              focusTeam={Boolean(current.lobby.teamId && current.lobby.teamId === focusTeam.value)}
              captainTransfer={teamId => <CaptainTransfer lobby={current.lobby} act={act} busy={actionBusy} teamId={teamId} />} />
            : <Lobby room={current} act={act} busy={actionBusy} publicMode={publicMode}
              startPending={pendingLobbyAction.value === "start-claim-team-match"}
              startError={action === "start-claim-team-match" ? error.value : undefined} />}
      </ClaimTeamNames.Provider>}
    </>;

    return <div class="claim-tabletop" data-testid="claim-tabletop" data-rush={playerLobby || playerBoard || sharedResult || undefined} data-player-lobby={playerLobby || undefined}
      data-player-board={playerBoard || undefined} data-post-game={sharedResult || undefined}>
      {playerLobby ? <PlayerLobby title={lobbyTitle} packId={packId} format="claim-the-city" compact
        context={invite && !current ? `${modeLabel ?? (playtestRoom ? "Uji virtual" : "Undangan")} · Pilih tim` :
          `Ruang tunggu${isOrganizer ? " · Penyelenggara" :
            current?.lobby.teamId ? current.lobby.isCaptain ? " · Kapten" : " · Anggota" : ""}${playtestContext}`}
        actions={<>{returnToStudio}<details class="player-lobby-menu" onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) event.currentTarget.open = false;
        }} onKeyDown={event => {
          if (event.key !== "Escape") return;
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }}>
          <summary aria-label="Menu permainan"><span aria-hidden="true">⋯</span></summary>
          <div class="player-lobby-menu-actions" onClickCapture={event => {
            if (!(event.target instanceof HTMLButtonElement) || event.target.hasAttribute("data-game-preference")) return;
            const menu = event.currentTarget.closest("details");
            if (!menu) return;
            menu.open = false;
            menu.querySelector("summary")?.focus({ preventScroll: true });
          }}>
            {current?.lobby.invite && <button type="button" aria-haspopup="dialog" aria-controls="claim-guide-sheet"
              onClick={() => setGuideOpen(true)}>Panduan</button>}
            <button type="button" disabled={busy.value} onClick={() => void sync()}>Perbarui ruang</button>
            <button type="button" class="lobby-danger-btn" disabled={busy.value} onClick={leavePlayerLobby}>
              {isOrganizer ? "Tutup ruang" : current?.lobby.teamId ? "Keluar" : "Tutup"}
            </button>
            <GameFeedbackSettings icons />
          </div>
        </details></>}>{body}</PlayerLobby> : body}
    </div>;
  }
  const unmount = mountPreact(root, () => <GameFeedbackContext.Provider value={feedback}>
    <TabletopRoom />
  </GameFeedbackContext.Provider>);
  return () => {
    controller.abort();
    closeAuthModal();
    if (hasInvitedLobby) closeLobbyDialog();
    unmount();
  };
}

function Lobby({ room, act, busy, publicMode, startPending, startError }: {
  room: Room; act: Act; busy: boolean; publicMode: boolean; startPending?: boolean; startError?: string;
}) {
  const { lobby } = room;
  const team = lobby.teams.find(team => team.teamId === lobby.teamId);
  const [copied, setCopied] = useState(false);
  const waiting = lobby.teams.filter(item => !item.ready);
  return <section>
    <h2>Lobi {lobby.teams.length} tim</h2>
    {room.info.ownershipPolicy === "first-claim"
      ? <p>Tantangan pertama yang berhasil menguasai landmark secara permanen. Kuasai landmark terbanyak sebelum waktu habis. Jika seri, tim berbagi kemenangan.</p>
      : <p>Kuasai landmark terbanyak sebelum waktu habis. Penemuan menjadi penentu jika jumlah landmark dikuasai seri.</p>}
    {room.info.briefing && <section aria-label="Panduan keberangkatan">
      <p>Tim boleh berangkat dari tempat berbeda. Waktu berjalan selama {room.info.briefing.durationMs / 3_600_000} jam sejak penyelenggara menekan Mulai pertandingan.</p>
      <p>Rencanakan perjalanan saat terang. Cek jam buka, akses dan tarif MRT, KRL atau Transjakarta sebelum berangkat.</p>
      <p>Berhenti di tempat aman sebelum memakai ponsel. Tim boleh beristirahat dan beribadah kapan saja. Waktu tetap berjalan.</p>
    </section>}
    {publicMode && room.info.startName && <p>Titik kumpul {room.info.startName}.</p>}
    {room.info.mode === "real-gps"
      ? <p>Kapten memulai tantangan dan mengirim jawaban setelah tiba. Jika lokasi tutup atau sudah diklaim, pilih landmark lain.</p>
      : <>
        <p>Kapten memilih rute dan memulai tantangan. Perjalanan dan hasil dihitung oleh ruang virtual, tanpa GPS atau foto. Tim dapat menyimpan kartu dari tantangan yang berhasil.</p>
        <p>Setelah sesi berakhir, penyelenggara dapat melihat ringkasan aktivitas untuk sesi dengan minimal tiga tim.</p>
      </>}
    <ul class="tabletop-standings">
      {lobby.teams.map(item => <li key={item.teamId}>
        <strong>{teamName(item.teamId)}</strong> · {item.memberCount} pemain · {item.ready ? "Siap" : "Belum siap"}
      </li>)}
    </ul>
    {team && <p>{teamName(team.teamId)} · {lobby.isCaptain ? "Kapten" : "Anggota · hanya lihat"}</p>}
    {room.info.mode === "real-gps" && lobby.isCaptain && <ClaimCaptainSharingNotice />}
    {team && lobby.isCaptain && <ClaimTeamColorPicker color={lobbyTeamColor(team, lobby.teams.indexOf(team))} busy={busy} act={act} />}
    {lobby.roster.length > 0 && <details class="tabletop-menu">
      <summary>Susunan tim</summary>
      {lobby.roster.map(item => <div key={item.teamId}>
        <h3>{teamName(item.teamId)}</h3>
        <ul class="tabletop-roster">
          {item.memberIds.map(id => <li key={id}>{id === item.captainId ? "Kapten" : "Anggota"} · {id}</li>)}
        </ul>
      </div>)}
    </details>}
    <div class="tabletop-actions">
      {publicMode && lobby.isOrganizer && <>
        <label>Tautan lobi<input value={location.href} readOnly /></label>
        <button type="button" class="secondary" onClick={event => {
          const field = event.currentTarget.parentElement?.querySelector("input");
          if (field) copyTabletopText(field.value, field, () => setCopied(true));
        }}>{copied ? "Tautan disalin" : "Salin tautan lobi"}</button>
      </>}
      {lobby.isCaptain && <button type="button" class="primary" disabled={busy}
        onClick={() => void act("set-claim-team-ready", { ready: !team?.ready })}>{team?.ready ? "Batalkan kesiapan" : "Tim siap"}</button>}
      {!publicMode && lobby.isOrganizer && <button type="button" class="primary" disabled={busy || waiting.length > 0}
        onClick={() => void act("start-claim-team-match")}>Mulai pertandingan</button>}
      {!publicMode && lobby.isOrganizer && <button type="button" class="secondary" disabled={busy} onClick={() => {
        if (window.confirm("Tutup lobi ini dan lepaskan draf untuk disunting?")) void act("close-claim-team-lobby");
      }}>Tutup lobi</button>}
    </div>
    {publicMode && lobby.isOrganizer && <LobbyNextAction
      label={`${lobby.teams.length - waiting.length} dari ${lobby.teams.length} tim siap`}
      reason={waiting.length ? `Menunggu kapten ${waiting.map(team => teamName(team.teamId)).join(", ")}.` : "Semua tim siap."}
      error={startError}>
      <button type="button" class="primary" disabled={busy || waiting.length > 0}
        aria-label="Mulai pertandingan" onClick={() => void act("start-claim-team-match")}>
        {startPending ? "Memulai pertandingan…" : "Mulai pertandingan"}
      </button>
    </LobbyNextAction>}
    {!publicMode && lobby.isOrganizer && waiting.length > 0 && <p role="status">Semua kapten harus menyatakan siap sebelum mulai.</p>}
    <CaptainTransfer lobby={lobby} act={act} busy={busy} />
  </section>;
}

function CaptainTransfer({ lobby, act, busy, teamId }: { lobby: ClaimTeamLobbyView; act: Act; busy: boolean; teamId?: string }) {
  const teamName = useContext(ClaimTeamNames);
  const teams = lobby.roster.filter(team => (!teamId || team.teamId === teamId) && team.memberIds.length > 1 &&
    (lobby.isOrganizer || (lobby.isCaptain && lobby.teamId === team.teamId)));
  if (!teams.length) return null;
  const forms = teams.map(team => {
    const label = teamId ? "Kapten baru" : `Kapten baru · ${teamName(team.teamId)}`;
    return <form key={team.teamId} class="tabletop-actions" onSubmit={event => {
      event.preventDefault();
      const memberId = new FormData(event.currentTarget).get("member");
      if (memberId) void act("transfer-claim-captain", { teamId: team.teamId, memberId });
    }}>
      <label>{label}
        <select name="member" required aria-label={label} disabled={teamId ? busy : undefined}>
          <option value="">{lobby.invite ? "Pilih anggota" : "Pilih ID anggota"}</option>
          {team.memberIds.filter(id => id !== team.captainId).map(id => <option key={id} value={id}>{lobby.invite?.names[id] ?? id}</option>)}
        </select>
      </label>
      <button type="submit" class="secondary" disabled={busy}>Alihkan kapten</button>
    </form>;
  });
  if (teamId) return <section class="claim-lobby-team-action tabletop-captain-menu">
    <h4>Ganti kapten</h4>
    <p class="claim-lobby-team-note">Mengganti kapten membatalkan kesiapan tim ini.</p>
    {forms}
  </section>;
  return <details class="tabletop-menu tabletop-captain-menu">
    <summary>Ganti kapten</summary>
    {forms}
  </details>;
}

const eligibilityCopy = {
  "game-ended": "Waktu habis",
  "landmark-locked": "Terkunci permanen",
  "landmark-claimed": "Sudah diklaim permanen. Pilih landmark lain.",
  "already-discovered": "Sudah ditemukan",
  "cooldown": "Menunggu kesempatan ulang",
  "detour-blocked": "Detour memblokir tantangan baru di sini. Rute tetap tersedia.",
  "active-attempt": "Tantangan sedang berjalan",
  "pending-claim-right": "Hak klaim sedang aktif",
};

function ownershipLabel({ ownership: owner }: { ownership: ClaimTeamLandmarkOwnershipView }, teamName: (id: string) => string, firstClaim = false) {
  if (owner.status === "unclaimed") return "Belum dikuasai";
  const state = firstClaim ? "Klaim permanen" : owner.status === "locked" ? "Dikunci permanen"
    : owner.status === "protected" ? "Dilindungi" : "Dikuasai";
  return `${state} · ${"ownerTeamId" in owner ? teamName(owner.ownerTeamId) : "Pemilik disembunyikan"}`;
}

function challengeActivityLabel(activities: ClaimTeamChallengeView["activeChallenges"], landmarkId: string, teamName: (id: string) => string) {
  const teams = activities.filter(activity => activity.landmarkId === landmarkId).map(activity => teamName(activity.teamId));
  return teams.length > 0 ? `Tantangan aktif · ${teams.join(", ")}` : "";
}

function Board({ room, board, act, connection, busy, cardBusy, events, audit, playerLayout, modeLabel, verifyAttempt, refreshTeam, shareCaptainPosition,
  title, packId, sendHighFive, loadPostGameHistory, loadPostGamePhotos, photoHref, refresh, onExit, returnToStudio,
  renewQueuePresence, fieldError, queueError, cardError, recoveryNotice, retryConnection,
  simulatedLocationAllowed, simulatedLocationId, onSimulatedLocationChange }: {
  room: Room; board: TabletopMatch; act: Act; busy: boolean; cardBusy: boolean; events: ClaimTeamHistoryEvent[] | null;
  audit: ClaimSandboxAuditEntry[] | null; playerLayout: boolean; modeLabel?: string;
  title: string;
  packId: string;
  sendHighFive: SendHighFive;
  loadPostGameHistory: () => Promise<boolean>;
  loadPostGamePhotos: () => Promise<ClaimTeamPhotoSummary[] | undefined>;
  photoHref: (photo: ClaimTeamPhotoSummary) => string;
  refresh: () => void;
  connection: RoomConnectionState;
  onExit: () => void;
  returnToStudio?: string;
  verifyAttempt: (id: string) => Promise<boolean>;
  refreshTeam: () => Promise<ClaimTeamChallengeView | undefined>;
  shareCaptainPosition: (signal: AbortSignal) => Promise<boolean>;
  renewQueuePresence: QueuePresenceCheck;
  fieldError?: FieldFeedback;
  queueError?: { rightId: string; message: string };
  cardError: string;
  recoveryNotice?: string;
  retryConnection: () => void;
  simulatedLocationAllowed: boolean;
  simulatedLocationId: string;
  onSimulatedLocationChange: (id: string) => void;
}) {
  const { match, movement } = board;
  const teamName = useContext(ClaimTeamNames);
  const fieldMode = room.info.mode === "real-gps";
  const playerBoard = playerLayout && !match.ended;
  const firstClaim = match.ownershipPolicy === "first-claim";
  const paused = room.sandbox?.paused ?? false;
  const team = board.scope === "team" ? board.match : null;
  const playerQueue = playerLayout && !firstClaim;
  const [tab, setTab] = useState<"map" | "score" | "cards">("map");
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const feedback = useContext(GameFeedbackContext);
  useEffect(() => {
    if (mapUnavailable) feedback?.play("warn");
  }, [mapUnavailable, feedback]);
  const [selection, select] = useState<{ id: string; trigger: HTMLElement | null; focusPlace: boolean }>();
  const [queueDetails, setQueueDetails] = useState<string>();
  const selected = selection?.id;
  const openLandmark = tab === "map" && selection?.focusPlace ? selected : undefined;
  const resultFx = useClaimResultFx({
    team, enabled: playerBoard, restored: room.restored || connection !== "connected",
    selected, travel: movement?.travel?.landmarkId, mapVisible: tab === "map", openLandmark,
  });
  const mapFx = tab === "map" && !openLandmark && resultFx.landmark?.surface === "map" ? resultFx.landmark : undefined;
  const detailFx = resultFx.landmark?.surface === "detail" && resultFx.landmark.landmarkId === openLandmark
    ? resultFx.landmark.kind : undefined;
  const [lockId, confirmLock] = useState<string>();
  const [abandonId, confirmAbandon] = useState<string>();
  const [checkingLandmark, setCheckingLandmark] = useState<string>();
  const placeTitle = useRef<HTMLHeadingElement>(null);
  const queueTitle = useRef<HTMLHeadingElement>(null);
  const listTitle = useRef<HTMLHeadingElement>(null);
  const mapView = useRef<HTMLElement>(null);
  const active = team?.attempt;
  const attempt = active && active.landmarkId === selected ? active : null;
  const decisionId = playerQueue && team?.claimRight?.status === "decision" ? team.claimRight.id : undefined;
  const previousDecision = useRef<string | undefined>(decisionId);
  const placeConfirmation = useRef<HTMLParagraphElement>(null);
  const abandonButton = useRef<HTMLButtonElement>(null);
  const lockButton = useRef<HTMLButtonElement>(null);
  const mapTab = useRef<HTMLButtonElement>(null);
  const restorePlaceFocus = useRef<HTMLElement | null | undefined>(undefined);
  const cardsTab = useRef<HTMLButtonElement>(null);
  const tabs = useRef<HTMLElement>(null);
  const historyTitle = useRef<HTMLHeadingElement>(null);
  const focusHistory = useRef(false);
  const [frame, setFrame] = useState(() => performance.now());
  useEffect(() => {
    if (match.ended || paused) return;
    const timer = window.setInterval(() => setFrame(performance.now()), 250);
    return () => window.clearInterval(timer);
  }, [match.ended, paused]);
  useEffect(() => {
    if (!playerBoard && selection?.focusPlace && tab === "map") {
      placeTitle.current?.focus();
    }
  }, [selection]);
  useLayoutEffect(() => {
    const trigger = restorePlaceFocus.current;
    if (selection || trigger === undefined) return;
    restorePlaceFocus.current = undefined;
    if (trigger && trigger !== document.body && trigger.isConnected && trigger.getClientRects().length) trigger.focus({ preventScroll: true });
    else (mapUnavailable ? listTitle.current : mapTab.current)?.focus({ preventScroll: true });
  }, [selection]);
  useLayoutEffect(() => {
    const arrived = decisionId && decisionId !== previousDecision.current;
    previousDecision.current = decisionId;
    if (arrived && selection?.focusPlace && tab === "map") {
      select(undefined);
      confirmLock(undefined);
      const frame = requestAnimationFrame(() => queueTitle.current?.focus({ preventScroll: true }));
      return () => cancelAnimationFrame(frame);
    }
  }, [decisionId]);
  useEffect(() => {
    if (abandonId || lockId) placeConfirmation.current?.focus();
  }, [abandonId, lockId]);
  useEffect(() => {
    if (!events || !focusHistory.current) return;
    focusHistory.current = false;
    historyTitle.current?.focus();
  }, [events]);
  const now = match.now + (paused || connection !== "connected" ? 0 : Math.min(Math.max(0, frame - room.received), 8000) * room.info.speed);
  const point = match.landmarks.find(point => point.id === selected);
  const placeInfo = board.map.landmarks.find(landmark => landmark.id === selected);
  const teamPoint = team?.landmarks.find(point => point.id === selected);
  const confirmingLock = Boolean(lockId && lockId === selected && teamPoint?.canRequestPermanentLock);
  useEffect(() => {
    if (lockId && !confirmingLock) {
      confirmLock(undefined);
      if (document.activeElement === document.body) {
        document.querySelector<HTMLElement>(".claim-challenge-screen[open] h1")?.focus({ preventScroll: true });
      }
    }
  }, [lockId, confirmingLock]);
  const route = movement?.destinations.find(route => route.landmarkId === selected);
  const selectableLocation = room.info.locationMode === "selected-landmark";
  const travel = movement?.travel;
  const own = team && match.standings.find(item => item.teamId === team.teamId);
  const previousOwn = useRef(own);
  const [progress, setProgress] = useState("");
  const fx = useMemo(() => createGameFxController(), []);
  useEffect(() => () => fx.destroy(), [fx]);
  const fxSeq = useRef(0);
  const cleanseWaveRef = useRef<HTMLDivElement>(null);
  const prevRewards = useRef<number | undefined>(undefined);
  const name = (id: string) => match.landmarks.find(landmark => landmark.id === id)?.name ?? id;
  const prevLockStatus = useRef(team?.permanentLockToken.status);
  const prevCurseKey = useRef<string | undefined>(team?.curse.active ? `${team.curse.active.cardType}:${team.curse.active.expiresAt}` : undefined);
  const prevOutcomeId = useRef<string | undefined>(team?.lastClaimRightOutcome?.rightId);
  const prevWiretapSeq = useRef<number>(team?.wiretapEvents.at(-1)?.sequence ?? 0);
  const prevStakeoutKey = useRef<string | undefined>(
    team?.stakeoutSignal ? `${team.stakeoutSignal.teamId}:${team.stakeoutSignal.landmarkId}` : undefined,
  );

  function showSingleBanner(title: string, subtitle: string, badge: string, tone: "claim" | "lock" | "steal" | "role" | "danger") {
    if (!playerBoard) return;
    fx.clear();
    fx.emitBanner(`claim-live:${++fxSeq.current}`, { title, subtitle, badge, tone, durationMs: 2800 });
  }

  useEffect(() => {
    const prior = previousOwn.current;
    previousOwn.current = own;
    if (room.restored || match.ended || !own || prior?.teamId !== own.teamId) {
      setProgress("");
    } else if (prior.rank !== own.rank || prior.ownedLandmarks !== own.ownedLandmarks) {
      setProgress(`Tim kamu · Peringkat ${own.rank} · ${own.ownedLandmarks} dikuasai.`);
      if (playerBoard && !selection?.focusPlace && (!firstClaim || tab !== "map") && own.ownedLandmarks > prior.ownedLandmarks) {
        showSingleBanner(
          "Klaim Bertambah!",
          `Tim menguasai ${own.ownedLandmarks} landmark · Peringkat #${own.rank}`,
          "◆",
          "claim",
        );
      }
    }
  }, [own?.teamId, own?.rank, own?.ownedLandmarks, room.restored, match.ended, playerBoard]);
  useEffect(() => {
    if (!progress) return;
    const timer = setTimeout(() => setProgress(""), 3500);
    return () => clearTimeout(timer);
  }, [progress]);

  // Synchronized single-message FX for Permanent Lock, Queue Handover, Curses, Counter Cleanse & Intel
  useEffect(() => {
    if (!team || !playerBoard) return;
    const nextLock = team.permanentLockToken.status;
    const priorLock = prevLockStatus.current;
    prevLockStatus.current = nextLock;
    if (!room.restored && priorLock === "available" && nextLock === "spent") {
      showSingleBanner("Kunci Permanen Aktif!", "Landmark terkunci hingga akhir ronde · Token 0/1", "⬢", "lock");
    }
  }, [team?.permanentLockToken.status, room.restored, playerBoard]);

  useEffect(() => {
    if (!team || !playerBoard) return;
    const activeCurse = team.curse.active && team.curse.active.expiresAt > team.now ? team.curse.active : null;
    const nextKey = activeCurse ? `${activeCurse.cardType}:${activeCurse.expiresAt}` : undefined;
    const priorKey = prevCurseKey.current;
    prevCurseKey.current = nextKey;
    if (room.restored || nextKey === priorKey) return;
    if (activeCurse) {
      showSingleBanner(
        `Curse Aktif · ${cardNames[activeCurse.cardType]}`,
        "Efek kartu lawan sedang memengaruhi tim",
        "ϟ",
        "danger",
      );
    } else if (priorKey) {
      if (motionAllowed() && cleanseWaveRef.current) {
        animate(cleanseWaveRef.current, { opacity: [0, 0.9, 0], x: ["-100%", "10%", "110%"] }, { duration: 0.42, ease: motionEaseOut });
      }
      showSingleBanner("Curse Berakhir!", "Kondisi tim kembali normal", "⬟", "claim");
    }
  }, [team?.curse.active?.cardType, team?.curse.active?.expiresAt, room.restored, playerBoard]);

  useEffect(() => {
    if (!team || !playerBoard) return;
    const latest = team.lastClaimRightOutcome;
    const prior = prevOutcomeId.current;
    prevOutcomeId.current = latest?.rightId;
    if (!room.restored && latest && latest.rightId !== prior && latest.reason === "acquired") {
      showSingleBanner(
        `Klaim Berpindah · ${name(latest.landmarkId)}`,
        "Kepemilikan otomatis berpindah ke timmu",
        "⬟",
        "claim",
      );
    }
  }, [team?.lastClaimRightOutcome?.rightId, room.restored, playerBoard]);

  useEffect(() => {
    if (!team || !playerBoard) return;
    const latestWiretap = team.wiretapEvents.at(-1);
    if (!room.restored && latestWiretap && latestWiretap.sequence > prevWiretapSeq.current) {
      showSingleBanner(
        "Intel Wiretap",
        `${teamName(latestWiretap.activatingTeamId)} memakai ${cardNames[latestWiretap.cardType]}`,
        "◉",
        "role",
      );
    }
    if (latestWiretap) prevWiretapSeq.current = latestWiretap.sequence;
  }, [team?.wiretapEvents.length, room.restored, playerBoard]);

  useEffect(() => {
    if (!team || !playerBoard) return;
    const signal = team.stakeoutSignal;
    const nextKey = signal ? `${signal.teamId}:${signal.landmarkId}` : undefined;
    const prior = prevStakeoutKey.current;
    prevStakeoutKey.current = nextKey;
    if (!room.restored && signal && nextKey !== prior) {
      showSingleBanner(
        "Kabar Stakeout",
        `Aktivitas ${teamName(signal.teamId)} terlihat di ${name(signal.landmarkId)}`,
        "◉",
        "role",
      );
    }
  }, [team?.stakeoutSignal?.teamId, team?.stakeoutSignal?.landmarkId, room.restored, playerBoard]);
  const queue = team?.claimRight?.status === "queued" && team.claimRight.landmarkId === selected ? team.claimRight : null;
  const outcome = playerQueue && team?.lastClaimRightOutcome?.landmarkId === selected ? team?.lastClaimRightOutcome : undefined;
  const discovery = team?.discoveries.find(item => item.landmarkId === selected);
  const action = (type: string, fields: Record<string, unknown> = {}) => act("claim-team-match-action", {
    action: { type, ...(type === "abandon" ? {} : { actionId: fields.actionId ?? crypto.randomUUID() }), ...fields },
  });
  const canPlay = team?.isCaptain && !match.ended;
  const playing = canPlay && !busy;
  const pendingRewards = team?.rewardOffers.filter(offer => offer.status === "pending" && offer.expiresAt > now).length ?? 0;
  const openHandActive = Boolean(team?.curse.active?.cardType === "open-hand" && team.curse.active.expiresAt > now);
  useLayoutEffect(() => {
    const prior = prevRewards.current;
    prevRewards.current = pendingRewards;
    if (!firstClaim && !room.restored && prior !== undefined && pendingRewards > prior && cardsTab.current) {
      return animatePop(cardsTab.current, { fromScale: 0.9, preset: "bouncy" });
    }
  }, [pendingRewards, room.restored, firstClaim]);
  // Keep the player's team on the left. In larger rooms compare against
  // the highest-ranked rival, retaining the complete table under Skor.
  const left = own ?? match.standings[0];
  const right = match.standings.reduce<typeof left | undefined>((best, row) =>
    row.teamId !== left?.teamId && (!best || row.rank < best.rank) ? row : best, undefined);
  function teamScore(row: typeof left | undefined) {
    if (!row) return null;
    const tied = match.standings.some(other => other !== row && other.rank === row.rank);
    const name = teamName(row.teamId);
    return <div class="rush-team" data-own={row === own || undefined}>
      <dt title={name}>{name}</dt>
      <dd><RollingNumber value={row.ownedLandmarks} />
        <span class="sr-only">{firstClaim ? " poin" : " landmark dikuasai"}</span>
        <small>#{row.rank}{tied ? " Seri" : ""}</small>
      </dd>
    </div>;
  }

  function showTab(next: typeof tab) {
    setTab(next);
    if (playerBoard && next !== tab) window.scrollTo(0, 0);
  }

  function openPlace(id: string, focusPlace = true, source?: HTMLElement) {
    fx.clear();
    const trigger = source ?? document.activeElement;
    select({ id, trigger: trigger instanceof HTMLElement ? trigger : null, focusPlace });
    confirmLock(undefined);
    confirmAbandon(undefined);
    showTab("map");
  }

  async function openChallenge(id: string, moveFirst = false) {
    setCheckingLandmark(id);
    try {
      await action(moveFirst ? "select-location" : "start", { landmarkId: id });
    } finally {
      setCheckingLandmark(undefined);
    }
  }

  function closePlace() {
    restorePlaceFocus.current = selection?.trigger ?? null;
    select(undefined);
    confirmLock(undefined);
    confirmAbandon(undefined);
  }

  function renderAttempt(current: NonNullable<typeof active>) {
    const expired = now >= current.deadline;
    const confirming = abandonId === current.id;
    return <>
      {playerBoard ? <div class="claim-challenge-progress">
        <h3>Tantangan virtual</h3>
        <div class="claim-challenge-clock" role="timer" aria-label="Sisa waktu tantangan">
          <small>Sisa waktu</small>
          <RollingClock seconds={Math.max(0, Math.ceil((current.deadline - now) / 1000))} animated={!paused} />
        </div>
      </div> : <h3>{fieldMode ? "Tantangan aktif" : "Tantangan virtual"}</h3>}
      <p>{!fieldMode && (playerBoard ? "Hasil simulasi tersedia saat waktu tantangan habis. " : "Server menghitung hasil tantangan. ")}
        {expired ? "Waktu tantangan habis." : !playerBoard && <>Waktu tersisa <time>{duration(current.deadline - now)}</time>.</>}</p>
      {fieldMode && canPlay && <div hidden={confirming}>
        <FieldAnswers key={current.id} attempt={current} busy={busy} expired={expired} notice={team.photoEvidenceNotice}
          submit={(responses, actionId) => action("submit", { attemptId: current.id, actionId, responses })} />
      </div>}
      {fieldMode && !canPlay && <ClaimChallengeInstructions steps={current.steps} />}
      {canPlay && (confirming ? <div class="tabletop-confirm">
        <p ref={placeConfirmation} tabIndex={-1}>Jika dihentikan, tim harus menunggu 20 menit waktu permainan sebelum mencoba lagi di sini.</p>
        <div class="tabletop-actions">
          <button type="button" class="primary" disabled={!playing || expired}
            onClick={() => void action("abandon", { attemptId: current.id })}>Ya, hentikan</button>
          <button type="button" class="secondary" onClick={() => {
            confirmAbandon(undefined);
            requestAnimationFrame(() => abandonButton.current?.focus());
          }}>Tetap lanjutkan tantangan</button>
        </div>
      </div> : <button type="button" class="secondary" ref={abandonButton} disabled={!playing || expired}
        onClick={() => confirmAbandon(current.id)}>Hentikan tantangan</button>)}
    </>;
  }

  if ((fieldMode || playerLayout) && match.ended) {
    const history = events && <>
      <History events={events} name={name} headingRef={historyTitle} fieldMode={fieldMode}
        postGame teamIds={match.standings.map(standing => standing.teamId)}
        startedAt={events.find(event => event.kind === "started" && event.activity === "match")?.at ?? match.deadline} />
      {audit && <SandboxAudit audit={audit} deadline={match.deadline} name={name} />}
    </>;
    return <ClaimPostGame title={title} packId={packId} result={match.result} firstClaim={firstClaim} modeLabel={modeLabel}
      teamId={team?.teamId} teamName={teamName} history={history} loadHistory={loadPostGameHistory}
      map={board.map} events={events} team={team}
      colors={new Map(room.lobby.teams.map((row, i) => [row.teamId, lobbyTeamColor(row, i)]))}
      editionVersion={playerLayout && !modeLabel ? room.lobby.version : undefined}
      refresh={refresh} connection={connection === "offline" ? "Sambungan terputus. Coba perbarui hasil." : undefined}
      onArena={onExit} studioHref={returnToStudio} loadPhotos={fieldMode ? loadPostGamePhotos : undefined} photoHref={photoHref}
      placeName={name} queueEnded={team?.lastClaimRightOutcome?.reason === "game-ended"} />;
  }

  const navTabs = (!match.ended || team) && <nav class="tabletop-actions tabletop-tabs" ref={tabs} aria-label="Tampilan pertandingan">
    {!match.ended && <button type="button" class="secondary" ref={mapTab} aria-pressed={tab === "map"} onClick={() => showTab("map")}>Peta</button>}
    {team && <button type="button" class="secondary" ref={cardsTab} aria-pressed={tab === "cards"} onClick={() => showTab("cards")}>
      Kartu{pendingRewards > 0 && <span class="claim-player-tab-count"> ({pendingRewards})</span>}
      {pendingRewards > 0 && resultFx.reward?.surface === "dock" && <ClaimResultSprite key={resultFx.reward.id} kind="reward-offer" />}
      {openHandActive && <span class="claim-tab-eye" data-augmented-ui="tl-clip br-clip border inlay" aria-hidden="true">◉</span>}
    </button>}
    <button type="button" class="secondary" aria-pressed={tab === "score" || (match.ended && tab !== "cards")} onClick={() => showTab("score")}>Skor</button>
  </nav>;

  const ownership = point ? ownershipLabel(point, teamName, playerBoard && firstClaim) +
    (point.ownership.status === "protected" ? ` · ${duration(point.ownership.protectedUntil - now)} perlindungan tersisa` : "") : "";
  const directions = fieldMode && placeInfo && <DirectionsLink coord={placeInfo} testId="claim-landmark-directions-link" />;
  const placeAccess = <>
    {placeInfo?.publicHours && <p>Jam buka · {placeInfo.publicHours}</p>}
    {placeInfo?.accessNotes && <p>{placeInfo.accessNotes}</p>}
    {directions}
  </>;
  const rewardPreview = teamPoint?.eligibility === "available" && teamPoint.effortMinutes !== undefined &&
    (teamPoint.rewardPreview
      ? <p>Hadiah dasar · Tarik hingga {teamPoint.rewardPreview.draw} kartu, simpan hingga {teamPoint.rewardPreview.keep}.</p>
      : <p>Tantangan berhasil membuka hadiah kartu tim.</p>);
  const eligibility = teamPoint?.eligibility;
  const moveFirst = selectableLocation && selected !== movement?.atLandmarkId;
  const virtualDescription = team?.isCaptain
    ? moveFirst ? "Pindahkan tim ke landmark ini untuk memulai tantangan." : "Tim sudah berada di lokasi virtual ini."
    : "Kapten memulai tantangan dari lokasi virtual tim.";
  const challengeDescription = eligibility === "available"
    ? teamPoint?.narrativeHook || (team?.isCaptain
      ? "Tiba di landmark, lalu periksa posisi untuk membuka tantangan."
      : "Kapten memeriksa posisi di landmark untuk membuka tantangan.")
    : eligibility === "pending-claim-right" && queue
      ? "Selesaikan atau tinggalkan antrean sebelum memulai tantangan baru."
      : eligibility ? eligibilityCopy[eligibility] : "Lihat status landmark dan tentukan tujuan berikutnya.";
  const cooldown = teamPoint?.cooldown && teamPoint.cooldown.until > now ? teamPoint.cooldown : undefined;
  const cooldownText = cooldown ? `Percobaan berikutnya dalam ${duration(cooldown.until - now)}.` : undefined;
  const cancellation = team?.lastAttemptCancellation?.landmarkId === selected ? team?.lastAttemptCancellation : undefined;
  const placeError = fieldError?.landmarkId === selected ? fieldError?.message : undefined;
  const lockControls = point && canPlay && (playerBoard ? (
    team.permanentLockToken.status !== "unavailable" && (
      <section class="kr-lock-bay" data-augmented-ui="tl-2-clip-x br-2-clip-x border inlay" data-armed={confirmingLock || undefined} aria-label="Token kunci permanen">
        <div class="kr-lock-bay-head">
          <span
            class={`kr-lock-hex${team.permanentLockToken.status !== "available" ? " kr-lock-hex--spent" : ""}`}
            data-augmented-ui="all-hex border inlay"
            aria-hidden="true"
          >
            ⬢
          </span>
          <div>
            <p class="kr-lock-bay-title">
              Token kunci · {team.permanentLockToken.status === "available" ? "1 tersedia" : "Sudah digunakan"}
            </p>
            {!confirmingLock && teamPoint?.canRequestPermanentLock && (
              <p>Kunci {point.name} secara permanen hingga akhir ronde.</p>
            )}
          </div>
        </div>
        {teamPoint?.canRequestPermanentLock && !confirmingLock && (
          <button type="button" class="kr-aug-btn-wrap" ref={lockButton} disabled={!playing} onClick={() => confirmLock(point.id)}>
            <span class="kr-aug-cta" data-augmented-ui="tl-clip br-clip border inlay">
              <span>Kunci permanen</span>
              <span aria-hidden="true">⬢</span>
            </span>
          </button>
        )}
        {confirmingLock && <>
          <p ref={placeConfirmation} tabIndex={-1}>{playerQueue
            ? "Gunakan satu token tim untuk mengunci landmark secara permanen. Kunci membatalkan tantangan, keputusan, dan antrean lawan di sini. Penemuan dan hak hadiah mereka tetap tercatat."
            : "Kunci menghabiskan satu token tim dan membatalkan usaha klaim lawan di sini. Kunci tidak dapat dilepas."}</p>
          <div class="tabletop-actions">
            <button type="button" class="kr-aug-btn-wrap" style={{ flex: "1.4 1 10rem" }} disabled={!playing}
              onClick={() => void action("permanent-lock", { landmarkId: point.id })}>
              <span class="kr-aug-cta" data-augmented-ui="tl-clip br-clip border inlay">
                <span>Gunakan token kunci</span>
                <span aria-hidden="true">⬢</span>
              </span>
            </button>
            <button type="button" class="secondary" onClick={() => {
              confirmLock(undefined);
              requestAnimationFrame(() => lockButton.current?.focus());
            }}>Batal</button>
          </div>
        </>}
      </section>
    )
  ) : <>
    {team.permanentLockToken.status !== "unavailable" &&
      <p>Token kunci · {team.permanentLockToken.status === "available" ? "1 tersedia" : "Sudah digunakan"}</p>}
    {teamPoint?.canRequestPermanentLock && !confirmingLock && <button type="button" class="secondary" ref={lockButton}
      disabled={!playing} onClick={() => confirmLock(point.id)}>Kunci permanen</button>}
    {confirmingLock && <div class="tabletop-confirm">
      <p ref={placeConfirmation} tabIndex={-1}>{playerQueue
        ? "Gunakan satu token tim untuk mengunci landmark secara permanen. Kunci membatalkan tantangan, keputusan, dan antrean lawan di sini. Penemuan dan hak hadiah mereka tetap tercatat."
        : "Kunci menghabiskan satu token tim dan membatalkan usaha klaim lawan di sini. Kunci tidak dapat dilepas."}</p>
      <div class="tabletop-actions">
        <button type="button" class="primary" disabled={!playing}
          onClick={() => void action("permanent-lock", { landmarkId: point.id })}>Gunakan token kunci</button>
        <button type="button" class="secondary" onClick={() => {
          confirmLock(undefined);
          requestAnimationFrame(() => lockButton.current?.focus());
        }}>Batal</button>
      </div>
    </div>}
  </>);
  const placeDetail = !playerBoard && point && <section class="tabletop-place" id="tabletop-place"
    aria-labelledby="tabletop-place-title" onKeyDown={event => { if (event.key === "Escape") closePlace(); }}>
    <div class="tabletop-place-header">
      <h2 ref={placeTitle} tabIndex={-1} id="tabletop-place-title">{point.name}</h2>
      <button type="button" class="secondary" onClick={closePlace}>Tutup detail landmark</button>
    </div>
    <p>{ownership}</p>
    {placeInfo?.district && <p>Kecamatan {placeInfo.district}</p>}
    {placeAccess}
    {attempt ? renderAttempt(attempt) : <>
      {queue && <p>Antrean tim · Posisi {queue.position}. Tetap di landmark agar tim dapat menerima giliran.</p>}
      {discovery && <div class="tabletop-discovery">
        <h3>Penemuan terkonfirmasi</h3>
        {discovery.learningExplanation && <p>{discovery.learningExplanation}</p>}
        <button type="button" class="secondary" onClick={() => {
          showTab("cards");
          cardsTab.current?.focus();
        }}>Lihat hadiah tim</button>
      </div>}
      {teamPoint?.narrativeHook && <p>{teamPoint.narrativeHook}</p>}
      {teamPoint && <p>Upaya tantangan · {teamPoint.effortMinutes === undefined
        ? "Disembunyikan" : `${teamPoint.effortMinutes} menit`}</p>}
      {rewardPreview}
      {teamPoint?.imageUrl && <img class="tabletop-place-image" src={teamPoint.imageUrl} alt="" loading="lazy" />}
      {cooldownText ? <p>{cooldownText}</p> : eligibility && eligibility !== "available" && <p>{eligibilityCopy[eligibility]}</p>}
      {placeError && <p class="tabletop-error" role="alert">{placeError}</p>}
      {route && travel?.landmarkId !== point.id && <p>{Math.round(route.distanceMeters)} m · {duration(route.durationMs)} waktu permainan</p>}
      {!selectableLocation && !fieldMode && team && !route && movement?.atLandmarkId !== point.id && travel?.landmarkId !== point.id && <p>Rute dari posisi tim belum tersedia.</p>}
      {canPlay && !confirmingLock && <div class="tabletop-actions">
        {route && travel?.landmarkId !== point.id && <button type="button" class="primary" disabled={!playing || Boolean(team.attempt || team.claimRight)}
          onClick={() => action("travel", { landmarkId: point.id })}>{travel ? "Ubah tujuan" : "Jalan ke sini"}</button>}
        {(fieldMode || movement?.atLandmarkId === point.id && !travel) && <button type="button" class="primary"
          disabled={!playing || eligibility !== "available"} onClick={() => action("start", { landmarkId: point.id })}>
          Mulai tantangan
        </button>}
      </div>}
      {lockControls}
    </>}
  </section>;

  const challengeOpen = Boolean(point && openLandmark);
  const recoveryPanel = challengeOpen && (connection !== "connected" || recoveryNotice) &&
    <RoomRecoveryStatus state={connection} notice={recoveryNotice} onRetry={retryConnection} />;
  const canOpenReward = team?.rewardOffers.some(offer =>
    offer.landmarkId === selected && offer.status === "pending" && offer.expiresAt > now);
  const challengeScreen = playerBoard && <ClaimChallengeScreen open={challengeOpen} name={point?.name ?? "Tantangan landmark"}
    view={attempt?.id ?? (discovery ? "discovery" : cooldown ? "cooldown" : "brief")}
    restoreFocus={false} onBack={closePlace}>
    {fieldMode && active && <LiveChallengeAttempt key={`${active.id}-${canPlay}`} attempt={active}
      hidden={!challengeOpen || !attempt} seconds={Math.max(0, Math.ceil((active.deadline - now) / 1000))}
      canAnswer={Boolean(canPlay)} busy={busy} photoNotice={team?.photoEvidenceNotice}
      error={fieldError?.attemptId === active.id ? fieldError.message : undefined}
      verify={() => verifyAttempt(active.id)}
      submit={request => action("submit", { attemptId: active.id, ...request })}
      abandon={() => action("abandon", { attemptId: active.id })}>
      {attempt && recoveryPanel}
    </LiveChallengeAttempt>}
    {!fieldMode && challengeOpen && attempt && <section class="claim-challenge-view">
      <div class="claim-challenge-body">
        {renderAttempt(attempt)}
        {fieldError?.attemptId === attempt.id && <p class="claim-challenge-alert" role="alert">{fieldError.message}</p>}
        {recoveryPanel}
      </div>
    </section>}
    {challengeOpen && point && !attempt && (discovery || cooldownText
      ? <ClaimChallengeResult confirmed={Boolean(discovery)}
        effect={detailFx && <ClaimResultSprite kind={detailFx} />}
        rewardEffect={resultFx.reward?.surface === "detail" && <ClaimResultSprite key={resultFx.reward.id} kind="reward-offer" />}
        title={discovery ? "Penemuan terkonfirmasi" : challengeFailure(cooldown?.reason, fieldMode)}
        message={discovery ? outcome ? claimQueueOutcomeLabel(outcome)
          : discovery.ownership === "acquired" ? "Klaim diperoleh." : "Penemuan dan hak hadiah tercatat."
          : cooldownText ?? ""}
        onReturn={closePlace} onReward={canOpenReward ? () => {
          select(undefined);
          confirmLock(undefined);
          showTab("cards");
          requestAnimationFrame(() => cardsTab.current?.focus());
        } : undefined}>
        <p>{ownership}</p>
        {discovery && team && <HighFive key={point.id} team={team} landmarkId={point.id}
          send={sendHighFive} disabled={connection !== "connected"} />}
        {discovery?.learningExplanation && (
          <aside class="claim-challenge-reveal" aria-label="Jejak tempat">
            <h3>Jejak tempat</h3>
            <p>{discovery.learningExplanation}</p>
          </aside>
        )}
        {directions}
        {placeError && <p class="claim-challenge-alert" role="alert">{placeError}</p>}
        {lockControls}
        {recoveryPanel}
      </ClaimChallengeResult>
      : <ClaimChallengeBrief subtitle={placeInfo?.district ? `Kecamatan ${placeInfo.district}` : undefined}
        effect={detailFx && <ClaimResultSprite kind={detailFx} />}
        art={cityArt(point.name)} mapArt={teamPoint?.imageUrl ?? cityScene(packId, point.id)} ownership={ownership} owned={point.ownership.status !== "unclaimed"}
        ownershipState={(cooldown ? "cooldown"
          : playerBoard && firstClaim && point.ownership.status === "claimed" ? "locked"
          : point.ownership.status) as ChallengeOwnershipState}
        detoured={Boolean(team?.curse.active?.cardType === "detour" && team.curse.active.landmarkId === point.id && team.curse.active.expiresAt > now)}
        description={cancellation ? reasons[cancellation.reason] : !fieldMode && eligibility === "available"
          ? teamPoint?.narrativeHook || virtualDescription : challengeDescription}
        duration={teamPoint?.challengeTimeLimitMs !== undefined ? duration(teamPoint.challengeTimeLimitMs) : undefined}
        stepCount={teamPoint?.challengeStepCount}
        canCheckIn={Boolean(canPlay && eligibility === "available" && !confirmingLock &&
          (!moveFirst || (!team.attempt && !team.claimRight)))}
        checking={checkingLandmark === point.id} checkInDisabled={busy}
        checkInLabel={fieldMode ? undefined : moveFirst ? "Pindah ke sini" : "Mulai tantangan"}
        checkingLabel={fieldMode ? undefined : moveFirst ? "Memindahkan tim…" : "Memulai tantangan…"}
        error={placeError} onCheckIn={() => void openChallenge(point.id, moveFirst)}>
        {fieldMode && simulatedLocationAllowed && canPlay && (
          <div class="claim-staging-brief-gps" data-testid="claim-staging-brief-gps">
            <span>{simulatedLocationId === point.id ? `Posisi GPS uji sudah di ${point.name}.` : "Mode demo staging: atur GPS simulasi ke landmark ini sebelum mulai."}</span>
            {simulatedLocationId !== point.id && (
              <button type="button" class="secondary" data-testid="claim-staging-arrive-btn"
                onClick={() => onSimulatedLocationChange(point.id)}>
                Simulasikan tiba di sini
              </button>
            )}
          </div>
        )}
        {placeAccess}
        {rewardPreview}
        {lockControls}
        {recoveryPanel}
      </ClaimChallengeBrief>)}
  </ClaimChallengeScreen>;

  return <>
    {playerBoard ? <dl class="claim-player-hud">
      {teamScore(left)}
      <div class="rush-clock"><dt>{connection === "connected" ? "Sisa ronde" : "Waktu terakhir"}</dt><dd><span aria-label={connection === "connected" ? "Sisa waktu permainan" : "Waktu terakhir diterima"}><RollingClock seconds={Math.max(0, Math.ceil((match.deadline - now) / 1000))} autoHours padHours={false} padMinutes={false} animated={connection === "connected" && !paused} /></span></dd></div>
      {teamScore(right)}
      {!firstClaim && team && team.permanentLockToken.status !== "unavailable" && (
        <div class="claim-player-hud-lock">
          <dt>Kunci</dt>
          <dd>
            <span
              class={`kr-lock-hex kr-lock-hex--mini${team.permanentLockToken.status !== "available" ? " kr-lock-hex--spent" : ""}`}
              data-augmented-ui="all-hex border inlay"
              aria-label={team.permanentLockToken.status === "available" ? "1 token kunci permanen tersedia" : "Token kunci permanen sudah digunakan"}
            >
              {team.permanentLockToken.status === "available" ? "⬢1" : "⬢0"}
            </span>
          </dd>
        </div>
      )}
    </dl> : !match.ended && <div class="tabletop-hud"><p>Kuasai landmark terbanyak.</p><p>
      {team ? `${teamName(team.teamId)} · ${team.isCaptain ? "Kapten" : "Hanya lihat"}` : "Pengamat kreator"}
      {own && ` · Peringkat ${own.rank} · ${own.ownedLandmarks} dikuasai`}
      {" · "}<span>{connection !== "connected" && "Waktu terakhir · "}{duration(match.deadline - now)} tersisa</span>
    </p></div>}
    {!match.ended && paused && <p role="status">Waktu permainan dijeda</p>}
    {room.sandbox?.facilitator && <SandboxControls
      targets={room.sandbox.facilitator} paused={paused} teams={room.lobby.teams}
      landmarks={board.map.landmarks} act={act} busy={busy || cardBusy} />}
    {match.ended && <h2>Hasil akhir · {room.sandbox ? "Uji Sandbox" : "Uji virtual"}</h2>}
    {!playerBoard && navTabs}
    {team && playerQueue && <ClaimPlayerQueue team={team} now={now} busy={busy} connected={connection === "connected"} roundEnded={match.ended} headingRef={queueTitle}
      detailOpen={Boolean(queue && tab === "map" && queueDetails === queue.id)} duration={duration}
      ownershipLabel={point => ownershipLabel(point, teamName)}
      error={queueError?.rightId === team.claimRight?.id ? queueError?.message : undefined}
      decide={(type, rightId, actionId) => action(type, { rightId, actionId })}
      refresh={refreshTeam} renew={fieldMode ? renewQueuePresence : undefined}
      onOpen={(id, focusQueue) => {
        if (focusQueue) setQueueDetails(team.claimRight?.id);
        openPlace(id, !focusQueue);
      }}
      onCloseDetail={() => setQueueDetails(undefined)}
      onDismiss={() => tabs.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus()} />}
    {fieldMode && simulatedLocationAllowed && canPlay && !match.ended && tab === "map" && <label class="rb-field tabletop-virtual-location claim-staging-gps" data-testid="claim-staging-gps">
      <span>Lokasi GPS simulasi <small>(Staging)</small></span>
      <select value={simulatedLocationId} disabled={busy}
        onChange={event => onSimulatedLocationChange(event.currentTarget.value)}>
        <option value="device">GPS Perangkat (Asli)</option>
        <option value="start">Titik Mulai</option>
        {board.map.landmarks.map(landmark => <option key={landmark.id} value={landmark.id}>{landmark.name}</option>)}
      </select>
    </label>}
    {selectableLocation && canPlay && !match.ended && tab === "map" && <label class="rb-field tabletop-virtual-location">
      Lokasi virtual tim
      <select value={movement?.atLandmarkId ?? ""} disabled={!playing || Boolean(team.attempt || team.claimRight)}
        onChange={event => {
          const landmarkId = event.currentTarget.value;
          event.currentTarget.value = movement?.atLandmarkId ?? "";
          void action("select-location", { landmarkId });
        }}>
        {board.map.landmarks.map(landmark => <option key={landmark.id} value={landmark.id}>{landmark.name}</option>)}
      </select>
      {!challengeOpen && fieldError?.type === "select-location" && <span class="tabletop-error" role="alert">{fieldError.message}</span>}
    </label>}
    {team && !match.ended && <Activity
      onCards={playerBoard && tab !== "cards" ? () => {
        showTab("cards");
        requestAnimationFrame(() => cardsTab.current?.focus());
      } : undefined}
      team={team} travel={travel} name={name} now={now} currentLandmarkId={movement?.atLandmarkId}
      fieldMode={fieldMode} publicMode={playerBoard} attemptOpen={challengeOpen && Boolean(attempt)}
      playerQueue={playerQueue}
      discoveryOpen={playerBoard && challengeOpen && Boolean(discovery)}
      progress={progress}
      onOpen={openPlace} busy={busy}
      onCancel={travel && playing ? () => action("cancel-travel") : undefined}
      onRight={canPlay ? (type, rightId) => action(type, { rightId }) : undefined} />}
    {team && <section class="claim-player-cards" hidden={tab !== "cards"} aria-label="Kartu tim">
      {cardBusy && <p role="status">Menunggu konfirmasi kartu…</p>}
      {cardError && <p role="alert" class="tabletop-error">{cardError}</p>}
      <TabletopRewards team={team} name={name} now={now} duration={duration} enabled={Boolean(canPlay && !cardBusy)}
        visible={tab === "cards"} restored={room.restored} source={cardsTab.current} publicMode={playerBoard}
        onResolve={(offerId, keep, replace) => action("resolve-reward", { offerId, keep, replace })}
        onShield={(instanceId, landmarkId, expectedProtectedUntil) =>
          action("activate-shield", { instanceId, landmarkId, expectedProtectedUntil })}
        onSecondChance={(instanceId, landmarkId, expectedCooldownUntil) =>
          action("activate-second-chance", { instanceId, landmarkId, expectedCooldownUntil })}
        onExtraDraw={instanceId => action("activate-extra-draw", { instanceId })}
        onRecycle={(instanceId, targetInstanceId) => action("activate-recycle", { instanceId, targetInstanceId })}
        onFilteringCard={selection => action("activate-filtering-card", selection)}
        onEspionageCard={selection => action("activate-espionage-card", selection)}
        onCurseCard={selection => action("activate-curse-card", selection)} />
    </section>}
    {challengeScreen}
    <section ref={mapView} class={playerBoard ? "claim-player-map-view" : undefined} data-map-failed={mapUnavailable || undefined}
      hidden={tab !== "map" || match.ended} aria-label="Peta dan landmark">
      {fieldMode && canPlay && <ClaimCaptainLocation connected={connection === "connected"}
        locationSource={simulatedLocationId} share={shareCaptainPosition} />}
      <div class={`tabletop-map-layout${point && !playerBoard ? " tabletop-map-layout--selected" : ""}`}>
        <TabletopMapView packId={packId} board={board} teams={room.lobby.teams} now={now} selected={selected}
          resultFx={mapFx}
          select={(id, source) => openPlace(id, true, source ?? mapView.current?.querySelector<HTMLElement>(`button[data-map-point="${CSS.escape(id)}"]`) ?? undefined)}
          fieldMode={fieldMode} playerBoard={playerBoard} hideStart={fieldMode && Boolean(room.info.briefing)}
          locateSelf={fieldMode && Boolean(team) && !match.ended && (!simulatedLocationAllowed || simulatedLocationId === "device")}
          unavailable={mapUnavailable} onUnavailableChange={setMapUnavailable} />
        {placeDetail}
      </div>
      {playerBoard && mapUnavailable && <h2 class="claim-player-list-title" ref={listTitle} tabIndex={-1}>Daftar landmark</h2>}
      {(!playerBoard || mapUnavailable) && <div class="tabletop-landmarks" aria-label="Daftar landmark">
        {match.landmarks.map(landmark => {
          const activity = challengeActivityLabel(match.activeChallenges, landmark.id, teamName);
          const detail = team?.landmarks.find(place => place.id === landmark.id);
          const district = board.map.landmarks.find(place => place.id === landmark.id)?.district;
          return <button key={landmark.id} type="button" class="secondary" aria-pressed={selected === landmark.id}
            data-ownership={landmark.ownership.status}
            onClick={event => openPlace(landmark.id, true, event.currentTarget)}>
            {mapFx?.landmarkId === landmark.id && <ClaimResultSprite kind={mapFx.kind} />}
            <strong>{landmark.name}</strong><span>{ownershipLabel(landmark, teamName, playerBoard && firstClaim)}</span>
            {playerBoard && detail?.eligibility === "available" && <span>Tersedia{detail.challengeTimeLimitMs !== undefined
              && ` · Tantangan ${duration(detail.challengeTimeLimitMs)}`}</span>}
            {detail?.cooldown?.reason === "wrong-answer" && detail.cooldown.until > now &&
              <span>Jeda percobaan · {duration(detail.cooldown.until - now)}</span>}
            {district && <span>Kecamatan {district}</span>}
            {team?.curse.active?.cardType === "detour" && team.curse.active.landmarkId === landmark.id &&
              <span>Detour · Tantangan diblokir</span>}
            {activity && <span>{activity}</span>}
          </button>;
        })}
      </div>}
    </section>
    {(tab === "score" || (match.ended && tab !== "cards")) && <section class="claim-player-score">
      {!match.ended && <h2>Klasemen</h2>}
      {match.result && <header class="tabletop-result" data-augmented-ui="tl-clip br-clip border">
        <h3>{match.result.winnerTeamIds.length > 1 ? "Menang bersama" : "Pemenang"}</h3>
        <p>{match.result.winnerTeamIds.map(teamName).join(", ")}</p>
      </header>}
      {playerBoard ? <ClaimStandings standings={match.standings} firstClaim={firstClaim} teamId={team?.teamId} teamName={teamName} />
      : <ul class="tabletop-ranking" role="list" aria-label="Klasemen tim">
        {match.standings.map(item => {
          const isOwn = item.teamId === team?.teamId;
          return <li class="tabletop-standing" data-rank={item.rank} data-own={isOwn || undefined} key={item.teamId}>
            <span class="tabletop-rank" aria-label={`Peringkat ${item.rank}`}>{item.rank}</span>
            <div><strong>{teamName(item.teamId)}</strong>{isOwn && <small>Tim kamu</small>}</div>
            <div class="tabletop-score"><strong>{item.ownedLandmarks} dikuasai</strong><small>{item.uniqueDiscoveries} penemuan</small></div>
          </li>;
        })}
      </ul>}
      <p>{match.ownershipPolicy === "first-claim" ? "Satu poin per landmark. Jika jumlah poin sama, peringkat dibagi."
        : "Penemuan memecah seri kepemilikan. Jika keduanya sama, peringkat dibagi."}</p>
      {team?.highFives?.filter(item => !item.sent).map(item =>
        <button key={"five-" + item.landmarkId} class="secondary" type="button" onClick={() => openPlace(item.landmarkId)}>
          Balas tos · {name(item.landmarkId)}
        </button>)}
      {!match.ended && <CaptainTransfer lobby={room.lobby} act={act} busy={busy} />}
      {audit && <SandboxAudit audit={audit} deadline={match.deadline} name={name} />}
      {match.ended && (events
        ? <History events={events} name={name} headingRef={historyTitle} fieldMode={fieldMode}
          startedAt={events.find(event => event.kind === "started" && event.activity === "match")?.at ?? match.deadline} />
        : <button type="button" class="secondary" disabled={busy} onClick={async () => {
          focusHistory.current = true;
          if (!await act("read-claim-team-history")) focusHistory.current = false;
        }}>{busy ? "Memuat riwayat…" : fieldMode ? "Buka riwayat pertandingan" : "Buka riwayat virtual"}</button>)}
    </section>}
    {playerBoard && <div class="claim-cleanse-wave" ref={cleanseWaveRef} aria-hidden="true" />}
    {playerBoard && <GameFxOverlay controller={fx} />}
    {playerBoard && navTabs}
  </>;
}

function LiveChallengeAttempt({ attempt, hidden, seconds, canAnswer, busy, photoNotice, error, verify, submit, abandon, children }: {
  attempt: NonNullable<ClaimTeamChallengeView["attempt"]>;
  hidden: boolean;
  seconds: number;
  canAnswer: boolean;
  busy: boolean;
  photoNotice?: string;
  error?: string;
  verify: () => Promise<boolean>;
  submit: (request: ChallengeSubmission) => Promise<boolean | undefined>;
  abandon: () => Promise<boolean | undefined>;
  children: ComponentChildren;
}) {
  const [status, setStatus] = useState<ChallengeSubmissionStatus>("idle");
  const pending = useRef(false);
  async function send(request: ChallengeSubmission) {
    if (busy || pending.current) return;
    pending.current = true;
    setStatus("sending");
    try {
      const result = await submit(request);
      setStatus(result === false ? "idle" : result ? "received" : "unconfirmed");
    } finally {
      pending.current = false;
    }
  }
  async function check() {
    if (busy || pending.current || (status !== "unconfirmed" && status !== "received")) return;
    pending.current = true;
    setStatus("checking");
    try {
      const stillActive = await verify();
      setStatus(stillActive && status === "unconfirmed" ? "retry" : status);
    } finally {
      pending.current = false;
    }
  }
  return <ClaimChallengeAttempt hidden={hidden} steps={attempt.steps} seconds={seconds} canAnswer={canAnswer}
    status={status} actionsDisabled={busy} photoNotice={photoNotice} error={error}
    onSubmit={request => void send(request)} onCheckSubmission={() => void check()} onAbandon={() => void abandon()}>
    {children}
  </ClaimChallengeAttempt>;
}

function FieldAnswers({ attempt, busy, expired, notice, submit }: {
  attempt: NonNullable<ClaimTeamChallengeView["attempt"]>;
  busy: boolean;
  expired: boolean;
  notice?: string;
  submit: (responses: ClaimTeamChallengeResponse[], actionId: string) => Promise<boolean | undefined>;
}) {
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState("");
  const pending = busy || preparing;

  return <form class="tabletop-field-answers" onSubmit={async event => {
    event.preventDefault();
    if (pending || expired) return;
    const values = new FormData(event.currentTarget);
    setPreparing(true);
    setError("");
    try {
      const responses = await Promise.all(attempt.steps.map(async (step, index): Promise<ClaimTeamChallengeResponse> => {
        const answer = values.get(String(index));
        if (step.primitive === "observation_mcq") return { choiceId: String(answer) };
        if (step.primitive === "observation_input") return { inputValue: String(answer) };
        if (!(answer instanceof File) || !answer.size) throw new Error("Pilih foto sebelum mengirim jawaban.");
        const { preparePhotoFile } = await import("../photo-capture");
        return { photoBase64: (await preparePhotoFile(answer)).base64 };
      }));
      await submit(responses, crypto.randomUUID());
    } catch {
      setError("Foto belum dapat disiapkan. Pilih foto lain dan coba lagi.");
    } finally {
      setPreparing(false);
    }
  }}>
    <fieldset class="tabletop-answer-fields" disabled={pending || expired} aria-label="Jawaban tantangan">
    {attempt.steps.map((step, index) => step.primitive === "observation_mcq"
      ? <fieldset key={index}>
        <legend>{step.prompt}</legend>
        {step.choices.map(choice => <label class="tabletop-field-choice" key={choice.id}>
          <input type="radio" name={String(index)} value={choice.id} required /> {choice.label}
        </label>)}
      </fieldset>
      : <label key={index}>{step.prompt}
        {step.primitive === "photo_proof"
          ? <input type="file" name={String(index)} accept="image/*" required />
          : <input type="text" inputMode={step.inputMode === "number" ? "decimal" : "text"} name={String(index)} required />}
      </label>)}
    </fieldset>
    {notice && attempt.steps.some(step => step.primitive === "photo_proof") && <p>{notice}</p>}
    {error && <p role="alert">{error}</p>}
    <button type="submit" class="primary" disabled={pending || expired}>
      {busy || preparing ? "Mengirim jawaban…" : "Kirim jawaban"}
    </button>
  </form>;
}

function challengeFailure(reason: string | undefined, fieldMode: boolean) {
  return reason === "wrong-answer" ? fieldMode ? "Jawaban belum tepat" : "Tantangan virtual gagal"
    : reason === "timeout" ? "Tantangan habis waktu"
    : reason === "departed" ? "Tim keluar dari radius landmark" : "Percobaan dihentikan";
}

function Activity({ team, onCards, travel, name, now, currentLandmarkId, fieldMode, publicMode, playerQueue, attemptOpen, discoveryOpen, busy, progress, onOpen, onCancel, onRight }: {
  team: ClaimTeamChallengeView;
  onCards?: () => void;
  travel: NonNullable<TabletopMatch["movement"]>["travel"] | undefined;
  name: (id: string) => string;
  now: number;
  currentLandmarkId?: string | null;
  fieldMode: boolean;
  publicMode: boolean;
  playerQueue: boolean;
  attemptOpen: boolean;
  discoveryOpen: boolean;
  busy: boolean;
  progress: string;
  onOpen: (id: string) => void;
  onCancel?: () => void;
  onRight?: (type: string, id: string) => void;
}) {
  const teamName = useContext(ClaimTeamNames);
  const { attempt, discoveries, lastAttemptCancellation } = team;
  const claimRight = playerQueue ? null : team.claimRight;
  const lastClaimRightOutcome = playerQueue ? null : team.lastClaimRightOutcome;
  const [leaveId, confirmLeave] = useState<string>();
  const leaveExplanation = useRef<HTMLParagraphElement>(null);
  const leaveButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (leaveId) leaveExplanation.current?.focus();
  }, [leaveId]);
  const discovery = discoveries.at(-1);
  const shownDiscovery = discoveryOpen || (playerQueue && discovery?.ownership === "conditional-right") ? undefined : discovery;
  const cooldown = team.landmarks.filter(place => (place.cooldown?.until ?? 0) > now)
    .sort((a, b) => (b.cooldown?.until ?? 0) - (a.cooldown?.until ?? 0))[0];
  const claimPoint = claimRight && team.landmarks.find(landmark => landmark.id === claimRight.landmarkId);
  const hasStatus = travel || attempt || claimRight || shownDiscovery || cooldown || lastAttemptCancellation || lastClaimRightOutcome ||
    busy || progress || team.undercoverUntil || team.decoy || team.stakeout || team.stakeoutSignal ||
    team.curse.active || team.curse.immunityUntil || team.curse.safePassageUntil;
  if (publicMode && !hasStatus) return null;
  return <aside class="tabletop-activity" aria-label="Aktivitas tim">
    {(!publicMode || travel || attempt || claimRight) && <p role="status">
      {travel ? `Berjalan ke ${name(travel.landmarkId)}.`
        : attempt ? `Tantangan${fieldMode ? "" : " virtual"} di ${name(attempt.landmarkId)} sedang berlangsung.`
        : claimRight ? `Hak klaim di ${name(claimRight.landmarkId)}.`
        : currentLandmarkId ? `Tim berada di ${name(currentLandmarkId)}.`
        : fieldMode ? "Pilih landmark tujuan dari peta atau daftar." : "Tim berada di antara landmark."}
    </p>}
    {travel && <>
      <p>{duration(travel.arrivesAt - now)} hingga perkiraan tiba · {Math.ceil(travel.remainingMeters)} m tersisa</p>
      <div class="tabletop-actions">
        <button type="button" class="secondary" onClick={() => onOpen(travel.landmarkId)}>Lihat tujuan</button>
        {onCancel && <button type="button" class="secondary" onClick={onCancel}>Batalkan perjalanan</button>}
      </div>
    </>}
    {attempt && <div class="tabletop-actions">
      {(!publicMode || !attemptOpen) && <button type="button" class="secondary" onClick={() => onOpen(attempt.landmarkId)}>
        {publicMode && team.isCaptain ? "Lanjutkan tantangan" : "Lihat tantangan"}
      </button>}
      {(!publicMode || !attemptOpen) && <time>{duration(attempt.deadline - now)} tersisa</time>}
    </div>}
    {claimRight && <>
      <p>{claimRight.status === "decision"
        ? `Perkiraan posisi ${claimRight.prospectivePosition} · ${duration(claimRight.decisionExpiresAt - now)} untuk memilih.`
        : `Posisi antrean ${claimRight.position}. Tetap di landmark. Kepemilikan berpindah otomatis jika giliran dan syarat terpenuhi.`}</p>
      {onRight && <>
        {claimRight.status === "queued" && leaveId === claimRight.id &&
          <p ref={leaveExplanation} tabIndex={-1}>Keluar melepas hak klaim. Penemuan dan hak hadiah tetap tercatat.</p>}
        <div class="tabletop-actions">
          {claimRight.status === "decision" ? <>
            <button type="button" class="primary" disabled={busy} onClick={() => onRight("wait", claimRight.id)}>Ikut antrean</button>
            <button type="button" class="secondary" disabled={busy} onClick={() => onRight("leave-queue", claimRight.id)}>Lanjut eksplorasi</button>
          </> : leaveId === claimRight.id ? <>
            <button type="button" class="primary" disabled={busy} onClick={() => onRight("leave-queue", claimRight.id)}>Ya, keluar</button>
            <button type="button" class="secondary" onClick={() => {
              confirmLeave(undefined);
              requestAnimationFrame(() => leaveButton.current?.focus());
            }}>Tetap mengantre</button>
          </> : <button type="button" class="secondary" ref={leaveButton} disabled={busy}
            onClick={() => confirmLeave(claimRight.id)}>Keluar dari antrean</button>}
        </div>
        {claimRight.status === "decision" && <p>Lanjut eksplorasi melepas hak klaim. Penemuan dan hak hadiah tetap tercatat.</p>}
      </>}
      {claimPoint?.ownership.status === "protected" && <p>{ownershipLabel(claimPoint, teamName)} · {duration(claimPoint.ownership.protectedUntil - now)} perlindungan tersisa</p>}
      <p>{claimRight.estimatedWaitMs === null ? "Waktu tunggu belum pasti." : `Perkiraan tunggu ${duration(claimRight.estimatedWaitMs)}.`}
        {claimRight.presence.status === "unverified" && ` Kehadiran perlu diverifikasi dalam ${duration(claimRight.presence.graceExpiresAt - now)}.`}</p>
      {claimRight.status === "queued" && <button type="button" class="secondary" onClick={() => onOpen(claimRight.landmarkId)}>Lihat landmark antrean</button>}
    </>}
    <div role="status">
      {cooldown && <p>{name(cooldown.id)} · {fieldMode || cooldown.cooldown?.reason === "wrong-answer"
        ? `${challengeFailure(cooldown.cooldown?.reason, fieldMode)}.` : "Percobaan ditutup."} Jeda sebelum mencoba kembali.</p>}
      {lastAttemptCancellation && <p>{name(lastAttemptCancellation.landmarkId)} · {reasons[lastAttemptCancellation.reason]}.</p>}
      {lastClaimRightOutcome && <p>{name(lastClaimRightOutcome.landmarkId)} · {reasons[lastClaimRightOutcome.reason]}.</p>}
    </div>
    {shownDiscovery && <button type="button" class="secondary" title={name(shownDiscovery.landmarkId)}
      onClick={() => onOpen(shownDiscovery.landmarkId)}>Lihat penemuan terakhir</button>}
    {busy && <p role="status">Menunggu konfirmasi ruang…</p>}
    {progress && <p class="tabletop-card-feedback tabletop-score-feedback" role="status">{progress}</p>}
    {team.undercoverUntil !== null && team.undercoverUntil > now && <p role="status">
      Undercover · Tantangan tim tersembunyi · <span aria-live="off">{duration(team.undercoverUntil - now)}</span> tersisa.
    </p>}
    {team.decoy && team.decoy.expiresAt > now && <p role="status">
      Decoy · {name(team.decoy.landmarkId)} · <span aria-live="off">{duration(team.decoy.expiresAt - now)}</span> tersisa.
    </p>}
    {team.stakeout && team.stakeout.expiresAt > now && <p role="status">
      Stakeout · {name(team.stakeout.landmarkId)} · <span aria-live="off">{duration(team.stakeout.expiresAt - now)}</span> tersisa.
    </p>}
    {team.stakeoutSignal && <p role="status">
      Stakeout · Aktivitas {teamName(team.stakeoutSignal.teamId)} terlihat di {name(team.stakeoutSignal.landmarkId)}.
    </p>}
    <CurseStatus onCards={onCards} counter={team.hand.some(card => card.cardType === "counter")} curse={team.curse} now={now} duration={duration} name={name} />
  </aside>;
}

function ClaimCaptainLocation({ connected, locationSource, share }: {
  connected: boolean;
  locationSource: string;
  share: (signal: AbortSignal) => Promise<boolean>;
}) {
  const [message, setMessage] = useState("Mencari posisi kapten…");
  useEffect(() => {
    if (!connected) return;
    const lifetime = new AbortController();
    let active: AbortController | undefined;
    let timer: number | undefined;
    let denied = false;

    function pause() {
      active?.abort();
      active = undefined;
      window.clearTimeout(timer);
    }

    function showDenied() {
      denied = true;
      setMessage("Izin lokasi ditolak. Aktifkan izin lokasi di pengaturan browser.");
    }

    function start() {
      if (active || lifetime.signal.aborted || document.hidden || !navigator.onLine) return;
      active = new AbortController();
      const { signal } = active;
      denied = false;
      setMessage("Mencari posisi kapten…");

      async function publish() {
        try {
          if (await share(signal) && !signal.aborted) setMessage("Posisi kapten terlihat di peta ruang.");
        } catch (error) {
          if (signal.aborted) return;
          if (error instanceof LocationError && error.code === "gps-denied") {
            showDenied();
            return;
          }
          if (error instanceof LocationError && error.code === "gps-unsupported") {
            setMessage("Lokasi kapten tidak tersedia di browser ini.");
            return;
          }
          setMessage("Posisi kapten belum tersedia. GPS akan diperiksa lagi.");
        }
        if (!signal.aborted) timer = window.setTimeout(publish, 6_000);
      }

      void publish();
    }

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) pause();
      else start();
    }, { signal: lifetime.signal });
    window.addEventListener("offline", pause, { signal: lifetime.signal });
    if (locationSource === "device") {
      void navigator.permissions?.query({ name: "geolocation" }).then(permission => {
        if (lifetime.signal.aborted) return;
        permission.addEventListener("change", () => {
          if (permission.state === "denied") {
            pause();
            showDenied();
          } else if (permission.state === "granted" && denied) {
            pause();
            start();
          }
        }, { signal: lifetime.signal });
      }).catch(() => { /* Resume on foreground entry where permission events are unavailable. */ });
    }
    start();
    return () => {
      lifetime.abort();
      pause();
    };
  }, [connected, locationSource, share]);

  return <p class="claim-captain-location" role="status">
    {connected ? message : "Berbagi posisi dijeda saat ruang terputus."}
  </p>;
}

function TabletopMapView({ packId, board, teams, now, selected, select, fieldMode, hideStart, playerBoard, resultFx, locateSelf, unavailable, onUnavailableChange }: {
  packId: string; board: TabletopMatch; teams: ClaimTeamLobbyView["teams"]; now: number;
  selected?: string; select: (id: string, source?: HTMLElement) => void; fieldMode: boolean; hideStart: boolean; playerBoard: boolean;
  resultFx?: ClaimLandmarkFx; locateSelf: boolean; unavailable: boolean; onUnavailableChange: (unavailable: boolean) => void;
}) {
  const teamName = useContext(ClaimTeamNames);
  const handle = useRef<BoardMapHandle | null>(null);
  const [mapVersion, setMapVersion] = useState(0);
  const liveLocation = useRef<LiveLocationWatcher | null>(null);
  const [selfFix, setSelfFix] = useState<LocationFix>();
  const canLocate = locateSelf && !unavailable;
  const selfLocation = canLocate ? selfFix : undefined;
  useEffect(() => {
    if (!canLocate) {
      setSelfFix(undefined);
      return;
    }
    const controller = new AbortController();
    const watcher = createLiveLocationWatcher({
      signal: controller.signal,
      onFix: setSelfFix,
      onStatusChange: status => {
        if (status === "denied" || status === "unavailable") setSelfFix(undefined);
      },
    });
    liveLocation.current = watcher;
    watcher.checkPermissionAndAutoStart();
    return () => {
      controller.abort();
      liveLocation.current = null;
    };
  }, [canLocate]);
  const { map, match, captainPositions } = board;
  const teamColors = new Map(teams.map((team, index) => [team.teamId, lobbyTeamColor(team, index)]));
  const teamView = board.scope === "team" ? board.match : undefined;
  const curse = teamView?.curse.active;
  const detourLandmarkId = curse?.cardType === "detour" ? curse.landmarkId : undefined;
  const cooldowns = new Set(teamView?.landmarks.filter(point =>
    point.cooldown?.reason === "wrong-answer" && point.cooldown.until > now).map(point => point.id));
  const cooldownKey = JSON.stringify([...cooldowns]);
  const options: BoardMapUpdateOptions = {
    start: { ...map.start, name: "Titik awal", id: "start", x: 0, y: 0 },
    startSelectable: false,
    hideStart,
    gameBoundary: map.boundary,
    selectedId: selected,
    selfLocation,
    onRequestSelfLocation: canLocate ? () => liveLocation.current?.start() : undefined,
    checkpoints: map.landmarks.map(point => {
      const ownership = match.landmarks.find(landmark => landmark.id === point.id)?.ownership;
      const teamColor = ownership && "ownerTeamId" in ownership ? teamColors.get(ownership.ownerTeamId) : undefined;
      const cooldown = cooldowns.has(point.id);
      const indicators = [
        point.district ? `Kecamatan ${point.district}` : "",
        point.id === detourLandmarkId ? "Detour" : "",
        cooldown ? "Jeda percobaan" : "",
        challengeActivityLabel(match.activeChallenges, point.id, teamName),
      ].filter(Boolean);
      const label = [
        ownershipLabel({ ownership: ownership ?? { status: "unclaimed" } }, teamName, playerBoard && match.ownershipPolicy === "first-claim"),
        ...indicators,
      ].join(" · ");
      return {
        ...point, x: 0, y: 0, markerKind: "landmark", landmarkArt: cityToken(point.name), selectable: true,
        label,
        markerText: ownership && ownership.status !== "unclaimed" ? [point.name, ...indicators].join(" · ") : playerBoard ? point.name : undefined,
        colors: teamColor ? { foreground: teamColor, background: "#fffdf5" } : undefined,
        dataAttrs: {
          ...(teamColor && { "data-claim-team-owned": "true" }),
          ...(cooldown && { "data-claim-cooldown": "true" }),
          ...(ownership?.status === "protected" && { "data-protected": "true" }),
          ...(resultFx?.landmarkId === point.id && { "data-claim-fx": resultFx.kind }),
        },
        statusTag: playerBoard && match.ownershipPolicy === "first-claim" && ownership?.status === "claimed" ? "locked"
          : ownership?.status === "protected" ? "shielded" : ownership?.status,
        ownerStyle: ownership && "ownerTeamId" in ownership ? (ownership.ownerTeamId === teamView?.teamId ? "mine" : "rival") : undefined,
      };
    }),
    labels: captainPositions.filter(position =>
      !selfLocation || !teamView?.isCaptain || position.teamId !== teamView.teamId
    ).map(position => {
      const name = `Kapten · ${teamName(position.teamId)}`;
      const color = teamColors.get(position.teamId);
      return {
        ...position, name, markerText: name, id: `captain-${position.teamId}`,
        x: 0, y: 0, markerKind: "rival", selectable: false,
        colors: color ? { foreground: color, background: "#fffdf5" } : undefined,
      };
    }),
    onSelect: select,
    onError: () => onUnavailableChange(true),
  };
  const currentOptions = useRef(options);
  currentOptions.current = options;
  useEffect(() => { handle.current?.update(currentOptions.current); }, [board, selected, teams, cooldownKey, resultFx, canLocate, selfLocation]);
  const mapNode = <MapHost key={mapVersion} className="tabletop-map" ariaLabel={fieldMode ? "Peta landmark" : "Peta virtual landmark"} testId="tabletop-map" hidden={unavailable}
    onMount={container => {
      const controller = new AbortController();
      void Promise.all([import("../board-map"), fetchMapConfig(controller.signal)]).then(async ([{ mountBoardMap }, config]) => {
        if (controller.signal.aborted) return;
        const localBasemap = playerBoard && packId === "official-rediscover-blok-m" && config.mode === "offline-vector"
          ? await import("./blok-m/basemap").then(module => module.loadBlokMMap(controller.signal))
          : undefined;
        if (!controller.signal.aborted) handle.current = mountBoardMap({
          ...currentOptions.current, container, config, theme: "player", localBasemap, explorationControls: playerBoard,
        });
      }).catch(() => { if (!controller.signal.aborted) onUnavailableChange(true); });
      return () => {
        controller.abort();
        handle.current?.destroy();
        handle.current = null;
      };
    }} />;
  const legendNode = playerBoard && !unavailable && <ul class="claim-player-map-key" aria-label="Status penanda landmark">
    <li>Belum dikuasai</li>
    {match.ownershipPolicy === "first-claim" ? <li data-state="locked">Klaim permanen</li> : <>
      <li data-state="claimed">Dikuasai</li>
      <li data-state="protected">Dilindungi</li>
      <li data-state="locked">Dikunci</li>
    </>}
    {cooldowns.size > 0 && <li data-state="cooldown">Jeda percobaan</li>}
  </ul>;
  return <>
    {playerBoard ? <div class="claim-player-map-stage" hidden={unavailable}>
      {mapNode}
      {!unavailable && <LandmarkPicker packId={packId} points={options.checkpoints} select={select} />}
      {legendNode}
    </div> : mapNode}
    {unavailable && <div class="claim-player-map-fallback">
      <p role="status">Peta belum dapat dibuka. Pilih landmark dari daftar di bawah.</p>
      {playerBoard && <button type="button" class="secondary" onClick={() => {
        onUnavailableChange(false);
        setMapVersion(version => version + 1);
      }}>Coba muat peta</button>}
    </div>}
  </>;
}

const reasons: Record<string, string> = {
  "landmark-locked": "Dibatalkan karena landmark dikunci",
  "landmark-claimed": "Tantangan dibatalkan tanpa jeda karena landmark sudah diklaim",
  "game-ended": "Ditutup saat waktu permainan habis",
  "wrong-answer": "Hasil tantangan virtual gagal",
  timeout: "Tantangan habis waktu",
  acquired: "Klaim diperoleh",
  abandoned: "Hak dilepas atau percobaan ditinggalkan",
  departed: "Tim meninggalkan landmark",
  "decision-expired": "Waktu memilih antrean habis",
  "presence-expired": "Masa verifikasi kehadiran habis",
};
const facts: Record<string, string> = {
  "match/started": "Pertandingan dimulai",
  "match/ended": "Pertandingan selesai",
  "team/captain-changed": "Kapten diganti",
  "movement/started": "Jalan dimulai",
  "movement/arrived": "Tim tiba",
  "movement/canceled": "Perjalanan dibatalkan",
  "challenge/started": "Tantangan dimulai",
  "challenge/succeeded": "Tantangan berhasil",
  "ownership/acquired": "Klaim diperoleh",
  "ownership/protection-extended": "Perlindungan diperpanjang 2 menit",
  "ownership/locked": "Kunci permanen digunakan",
  "ownership/right-offered": "Hak klaim ditawarkan",
  "ownership/queued": "Tim masuk antrean",
  "ownership/presence-unverified": "Kehadiran belum terverifikasi",
  "ownership/presence-verified": "Kehadiran terverifikasi",
};

function History({ events, name, startedAt, headingRef, fieldMode, postGame, teamIds }: {
  events: ClaimTeamHistoryEvent[]; name: (id: string) => string; startedAt: number; headingRef: RefObject<HTMLHeadingElement | null>;
  fieldMode: boolean;
  postGame?: boolean;
  teamIds?: readonly string[];
}) {
  const teamName = useContext(ClaimTeamNames);
  const [team, setTeam] = useState("");
  const [activity, setActivity] = useState("");
  const teams = teamIds ?? [...new Set(events.flatMap(event => "teamId" in event ? [event.teamId] : []))];
  const filtered = events.filter(event => (!team || ("teamId" in event && event.teamId === team) ||
    ("targetTeamId" in event && event.targetTeamId === team)) && (!activity || event.activity === activity));
  if (postGame) filtered.sort((a, b) => a.at - b.at || a.sequence - b.sequence);
  const effectEnd = { "signal-seen": "menangkap aktivitas terlihat", "next-discovery": "terpakai pada penemuan berikutnya", "discovered-elsewhere": "berakhir karena penemuan di landmark lain", expired: "berakhir", countered: "diakhiri oleh Counter", "game-ended": "berakhir saat pertandingan ditutup" };
  return <section aria-labelledby="tabletop-history">
    <h3 id="tabletop-history" ref={headingRef} tabIndex={-1}>{postGame ? "Aktivitas pertandingan" : fieldMode ? "Riwayat pertandingan" : "Riwayat virtual"}</h3>
    <div class={postGame ? "player-result-filters" : "tabletop-actions"}>
      <label><span id="tabletop-history-team-label">Tim</span><select aria-labelledby="tabletop-history-team-label"
        value={team} onChange={event => setTeam(event.currentTarget.value)}>
        <option value="">Semua tim</option>
        {teams.map(id => <option key={id} value={id}>{teamName(id)}</option>)}
      </select></label>
      <label><span id="tabletop-history-activity-label">Aktivitas</span><select name="activity" aria-labelledby="tabletop-history-activity-label"
        value={activity} onChange={event => setActivity(event.currentTarget.value)}>
        <option value="">Semua aktivitas</option><option value="match">Pertandingan</option>
        <option value="team">Tim</option><option value="movement">Perjalanan</option>
        <option value="challenge">Tantangan</option><option value="ownership">Kepemilikan</option>
        <option value="tactical">Kartu</option>
      </select></label>
    </div>
    {filtered.length ? <ol class={postGame ? "player-result-list player-result-timeline" : "tabletop-history"}>{filtered.map(event => <li key={event.sequence}>
      <time>{duration(event.at - startedAt)}</time> · {"teamId" in event && `${teamName(event.teamId)} · `}
      {"landmarkId" in event && event.landmarkId && `${name(event.landmarkId)} · `}
      {event.activity === "tactical" ? <>
        {cardNames[event.cardType]} {event.kind === "ended" ? effectEnd[event.outcome] : "digunakan"}
        {event.targetTeamId && ` · Target ${teamName(event.targetTeamId)}`}
      </> : "reason" in event ? fieldMode && event.reason === "wrong-answer" ? challengeFailure(event.reason, true) : reasons[event.reason]
        : facts[`${event.activity}/${event.kind}`]}
      {postGame && event.activity === "challenge" && event.kind === "succeeded" && event.photoCount > 0 &&
        <small>Foto diterima · {event.photoCount} bukti</small>}
    </li>)}</ol> : <>
      <p role="status">{events.length ? "Belum ada catatan yang cocok." : "Belum ada catatan pertandingan."}</p>
      {events.length > 0 && <button type="button" class="secondary" onClick={() => {
        setTeam("");
        setActivity("");
        headingRef.current?.focus();
      }}>Tampilkan semua catatan</button>}
    </>}
  </section>;
}
