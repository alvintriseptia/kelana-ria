import type { ClaimSeatPosition } from "@kelana-ria/contracts";

export interface ActiveRoomSnapshot {
  code: string;
  stateRev: number;
}

export type RoomConnectionState = "connected" | "checking" | "offline";

export interface RoomEventBridgeOptions {
  signal: AbortSignal;
  getActiveRoom: () => ActiveRoomSnapshot | null;
  isBusy: () => boolean;
  onSync: () => Promise<void>;
  onPresence?: (positions: ClaimSeatPosition[], now: number) => void;
  onConnectionChange?: (state: RoomConnectionState) => void;
  revisionStream?: { url: (code: string) => string; field: "revision" | "stateRev" };
  heartbeatMs?: number;
  fallbackPollMs?: number;
  reconnectBackoffMs?: number;
}

export interface RoomEventBridge {
  sync: () => void;
  markSynced: () => void;
  markUnavailable: () => void;
  beginRead: () => number;
  retry: () => void;
  getRecoveryEpoch: () => number;
  destroy: () => void;
  isConnected: () => boolean;
  getConnectionState: () => RoomConnectionState;
}

const DEFAULT_HEARTBEAT_MS = 15_000;
const DEFAULT_FALLBACK_POLL_MS = 3_000;
const DEFAULT_RECONNECT_BACKOFF_MS = 15_000;

export function createRoomEventBridge(options: RoomEventBridgeOptions): RoomEventBridge {
  const {
    signal,
    getActiveRoom,
    isBusy,
    onSync,
    onPresence,
    onConnectionChange,
    revisionStream,
    heartbeatMs = DEFAULT_HEARTBEAT_MS,
    fallbackPollMs = DEFAULT_FALLBACK_POLL_MS,
    reconnectBackoffMs = DEFAULT_RECONNECT_BACKOFF_MS,
  } = options;

  let source: EventSource | null = null;
  let sourceRoomCode = "";
  let connected = false;
  let syncInFlight = false;
  let deferredRev = 0;
  let lastSyncAt = Date.now();
  let nextReconnectAt = 0;
  let recoveryEpoch = 0;
  let needsSync = typeof navigator !== "undefined" && !navigator.onLine;
  let networkOnline = typeof navigator === "undefined" ? true : navigator.onLine;
  let connectionState: RoomConnectionState = networkOnline ? "connected" : "offline";
  const isOnline = () => networkOnline && navigator.onLine;

  function setConnectionState(next: RoomConnectionState) {
    if (connectionState === next) return;
    connectionState = next;
    onConnectionChange?.(next);
  }

  function closeSource(nextState?: RoomConnectionState) {
    if (source) {
      source.close();
      source = null;
    }
    sourceRoomCode = "";
    connected = false;
    if (nextState) setConnectionState(nextState);
  }

  function requireSync(state: RoomConnectionState) {
    recoveryEpoch++;
    needsSync = true;
    setConnectionState(state);
  }

  function markUnavailable() {
    requireSync("offline");
  }

  function beginRead() {
    if (needsSync && isOnline()) setConnectionState("checking");
    return recoveryEpoch;
  }

  function triggerSync() {
    if (signal.aborted || syncInFlight || isBusy() || document.hidden || !isOnline()) return;
    if (!getActiveRoom()) return;
    syncInFlight = true;
    lastSyncAt = Date.now();
    const epoch = beginRead();
    void onSync()
      .catch(() => {
        if (!signal.aborted && epoch === recoveryEpoch) markUnavailable();
      })
      .finally(() => {
        syncInFlight = false;
        if (signal.aborted) return;
        const active = getActiveRoom();
        if (!active) {
          closeSource();
          deferredRev = 0;
          return;
        }
        if (deferredRev > active.stateRev && !isBusy() && isOnline()) {
          deferredRev = 0;
          triggerSync();
        }
      });
  }

  function ensureStream(forceReconnect = false) {
    if (signal.aborted) {
      closeSource();
      return;
    }
    const active = getActiveRoom();
    if (!active || document.hidden || !isOnline() || typeof EventSource === "undefined") {
      closeSource(!isOnline() ? "offline" : undefined);
      return;
    }
    if (source && sourceRoomCode === active.code) {
      if (source.readyState !== EventSource.CLOSED && !forceReconnect) {
        return;
      }
      closeSource();
    }
    if (!forceReconnect && Date.now() < nextReconnectAt) {
      return;
    }
    closeSource();
    sourceRoomCode = active.code;
    const url = revisionStream?.url(active.code) ?? `/api/rulebooks/rooms/${encodeURIComponent(active.code)}/events`;
    const es = new EventSource(url);
    source = es;

    es.addEventListener("open", () => {
      if (source !== es || signal.aborted) return;
      connected = true;
      nextReconnectAt = 0;
      if (needsSync) triggerSync();
    });

    es.addEventListener("rev", (event) => {
      if (source !== es || signal.aborted) return;
      connected = true;
      nextReconnectAt = 0;
      if (needsSync) triggerSync();
      let rev = 0;
      try {
        const parsed = JSON.parse((event as MessageEvent<string>).data) as { stateRev?: unknown; revision?: unknown };
        const revision = parsed[revisionStream?.field ?? "stateRev"];
        if (typeof revision === "number") rev = revision;
      } catch {
        return;
      }
      const current = getActiveRoom();
      if (!current || current.code !== active.code) {
        closeSource();
        return;
      }
      if (rev > current.stateRev) {
        if (isBusy() || syncInFlight) {
          deferredRev = Math.max(deferredRev, rev);
        } else {
          triggerSync();
        }
      }
    });

    es.addEventListener("presence", (event) => {
      if (source !== es || signal.aborted) return;
      connected = true;
      nextReconnectAt = 0;
      if (needsSync) triggerSync();
      if (needsSync || !onPresence) return;
      try {
        const parsed = JSON.parse((event as MessageEvent<string>).data) as {
          positions?: ClaimSeatPosition[];
          now?: number;
        };
        if (Array.isArray(parsed.positions) && typeof parsed.now === "number") {
          const current = getActiveRoom();
          if (!current || current.code !== active.code) {
            closeSource();
            return;
          }
          onPresence(parsed.positions, parsed.now);
        }
      } catch {
        // Ignore malformed presence frames.
      }
    });

    es.addEventListener("error", () => {
      if (source !== es || signal.aborted) return;
      connected = false;
      if (isOnline()) {
        if (!needsSync) requireSync("checking");
        triggerSync();
      } else if (connectionState !== "offline") {
        markUnavailable();
      }
      if (es.readyState === EventSource.CLOSED) {
        closeSource();
        nextReconnectAt = Date.now() + reconnectBackoffMs;
      }
    });
  }

  function sync() {
    ensureStream(false);
    const active = getActiveRoom();
    if (active && (needsSync || deferredRev > active.stateRev) && !isBusy() && !syncInFlight && isOnline()) {
      deferredRev = 0;
      triggerSync();
    }
  }

  function markSynced() {
    lastSyncAt = Date.now();
    if (!isOnline()) return;
    needsSync = false;
    setConnectionState("connected");
    sync();
  }

  window.addEventListener("online", () => {
    networkOnline = true;
    if (signal.aborted || document.hidden) return;
    requireSync("checking");
    nextReconnectAt = 0;
    ensureStream(true);
    triggerSync();
  }, { signal });

  window.addEventListener("offline", () => {
    networkOnline = false;
    markUnavailable();
    closeSource();
  }, { signal });

  document.addEventListener("visibilitychange", () => {
    if (signal.aborted) return;
    if (document.hidden) {
      closeSource();
      return;
    }
    if (isOnline()) {
      requireSync("checking");
      nextReconnectAt = 0;
      ensureStream(true);
      triggerSync();
    }
  }, { signal });

  const pollTimer = window.setInterval(() => {
    if (signal.aborted || document.hidden || !isOnline()) return;
    const active = getActiveRoom();
    if (!active) {
      closeSource();
      return;
    }
    if (!source && Date.now() >= nextReconnectAt) {
      ensureStream(false);
    }
    const interval = connected && !needsSync ? heartbeatMs : fallbackPollMs;
    if (!isBusy() && !syncInFlight && Date.now() - lastSyncAt >= interval - 100) {
      triggerSync();
    }
  }, fallbackPollMs);

  function destroy() {
    window.clearInterval(pollTimer);
    closeSource();
  }

  signal.addEventListener("abort", destroy, { once: true });

  return {
    sync,
    markSynced,
    markUnavailable,
    beginRead,
    retry: triggerSync,
    getRecoveryEpoch: () => recoveryEpoch,
    destroy,
    isConnected: () => connected,
    getConnectionState: () => connectionState,
  };
}
