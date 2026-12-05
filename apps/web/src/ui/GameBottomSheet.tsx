import type { ComponentChildren } from "preact";
import { createPortal } from "preact/compat";
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import { motionAllowed } from "../game-motion";
import "./game-bottom-sheet.css";

export interface GameBottomSheetProps {
  open: boolean;
  ariaLabel: string;
  /** "overlay" floats over the map; "docked" renders inline inside a flex dock above nav tabs. */
  surface?: "overlay" | "docked";
  /**
   * Portal host for overlay sheets.
   * - Omit (`undefined`) to portal into `document.body` (overlay) or render inline (docked).
   * - Pass `false` to render inline inside the parent stacking context.
   * - Pass an `HTMLElement` to portal into that container, or `null` while waiting for a ref.
   */
  mountHost?: HTMLElement | null | false;
  /** Optional max-width for centered desktop phone shells (e.g. "560px"). */
  maxWidth?: string;
  /** Optional CSS max-height cap for overlay sheets (e.g. "min(52dvh, 430px)"). */
  maxHeight?: string;
  /** Keep map behind the sheet interactive (no modal backdrop capture). */
  peekMapInteractive?: boolean;
  /** Prevent Escape or backdrop closing while an action is pending or required. */
  locked?: boolean;
  /** When false, caller owns initial heading focus & close focus restoration. */
  manageFocus?: boolean;
  /** Force instant appearance without entrance motion. */
  reducedMotion?: boolean;
  /** Accent color for top border (overlay mode). */
  accentColor?: string;
  /** Space reserved at bottom for persistent navigation dock (px, overlay mode). */
  dockOffsetPx?: number;
  onClose?: () => void;
  children: ComponentChildren;
}

/**
 * Deterministic, non-swipe bottom sheet for map-first gameplay views.
 * `open` is the single source of truth: no swipe/drag gesture state machine,
 * no body overflow locking, and no async close animations that can desync tabs.
 */
export function GameBottomSheet({
  open,
  ariaLabel,
  surface = "overlay",
  mountHost,
  maxWidth,
  maxHeight,
  peekMapInteractive = true,
  locked = false,
  manageFocus = true,
  reducedMotion = false,
  accentColor = "#104a40",
  dockOffsetPx = 64,
  onClose,
  children,
}: GameBottomSheetProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const isDocked = surface === "docked";
  const effectiveReduced = reducedMotion || !motionAllowed();
  const showBackdrop = !peekMapInteractive && !isDocked;

  useLayoutEffect(() => {
    if (!manageFocus) {
      wasOpenRef.current = open;
      return;
    }
    if (open && !wasOpenRef.current) {
      const prior = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (prior && !rootRef.current?.contains(prior)) {
        openerRef.current = prior;
      }
      const focusTarget =
        rootRef.current?.querySelector<HTMLElement>(
          "[data-sheet-focus], h1[tabindex], h2[tabindex], button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled)",
        ) ?? rootRef.current;
      focusTarget?.focus({ preventScroll: true });
    } else if (!open && wasOpenRef.current) {
      const opener = openerRef.current;
      openerRef.current = null;
      if (opener && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    }
    wasOpenRef.current = open;
  }, [open, manageFocus]);

  useEffect(() => {
    if (!open || locked || !manageFocus || !onCloseRef.current) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      onCloseRef.current?.();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, locked, manageFocus]);

  if (!open || mountHost === null) return null;

  const style: Record<string, string> = {
    "--kr-sheet-dock-offset": `${dockOffsetPx}px`,
    "--kr-sheet-accent": accentColor,
  };
  if (maxWidth) style["--kr-sheet-max-width"] = maxWidth;
  if (maxHeight) style["--kr-sheet-max-height"] = maxHeight;

  const sheetNode = (
    <>
      {showBackdrop && (
        <div
          class="kr-sheet-backdrop kr-sheet-backdrop--dim"
          style={style}
          aria-hidden="true"
          onClick={() => {
            if (!locked) onCloseRef.current?.();
          }}
        />
      )}
      <div
        ref={rootRef}
        class={isDocked ? "kr-sheet-root kr-sheet-root--docked" : "kr-sheet-root"}
        role={showBackdrop ? "dialog" : "region"}
        aria-modal={showBackdrop ? "true" : undefined}
        aria-label={ariaLabel}
        tabIndex={manageFocus ? -1 : undefined}
        data-reduced-motion={effectiveReduced ? "true" : undefined}
        style={style}
      >
        <div class={isDocked ? "kr-sheet-container kr-sheet-container--docked" : "kr-sheet-container"}>
          <div class={isDocked ? "kr-sheet-content kr-sheet-content--docked" : "kr-sheet-content"}>
            {children}
          </div>
        </div>
      </div>
    </>
  );

  if (isDocked || mountHost === false) {
    return sheetNode;
  }

  const target = mountHost ?? (typeof document !== "undefined" ? document.body : null);
  return target ? createPortal(sheetNode, target) : null;
}
