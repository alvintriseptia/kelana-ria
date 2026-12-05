import type { HTMLAttributes } from "preact";
import { useEffect, useRef } from "preact/hooks";
import type NumberFlowElement from "number-flow";
import type { Digits, Format, Trend } from "number-flow";
import "number-flow";
import "number-flow/group";
import "./rolling-number.css";

declare module "preact" {
  namespace JSX {
    interface IntrinsicElements {
      "number-flow": HTMLAttributes<NumberFlowElement>;
      "number-flow-group": HTMLAttributes<HTMLElement>;
    }
  }
}

export interface RollingNumberProps {
  value: number;
  prefix?: string;
  suffix?: string;
  format?: Format;
  digits?: Digits;
  trend?: Trend;
  locales?: Intl.LocalesArgument;
  animated?: boolean;
  /** Optional explicit plain-text fallback for screen readers and DOM text queries. */
  plainText?: string;
  /** Internal flag used by RollingClock to avoid duplicating screen-reader text per segment. */
  visualOnly?: boolean;
  className?: string;
  ariaLabel?: string;
}

function formatFallback(value: number, prefix?: string, suffix?: string, format?: Format, locales?: Intl.LocalesArgument): string {
  const formatted = new Intl.NumberFormat(locales, format).format(value);
  return `${prefix ?? ""}${formatted}${suffix ?? ""}`;
}

/**
 * Native Preact wrapper around the `<number-flow>` Web Component.
 * Updates imperatively via `el.update(value)`, honors `prefers-reduced-motion`,
 * and provides exact accessible light-DOM text so screen readers and DOM queries
 * never see Shadow DOM digit strips.
 */
export function RollingNumber({
  value,
  prefix,
  suffix,
  format,
  digits,
  trend = 0,
  locales = "id-ID",
  animated = true,
  plainText,
  visualOnly = false,
  className,
  ariaLabel,
}: RollingNumberProps) {
  const ref = useRef<NumberFlowElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.locales = locales;
    el.format = format;
    el.digits = digits;
    el.numberPrefix = prefix;
    el.numberSuffix = suffix;
    el.trend = trend;
    el.animated = animated;
    el.respectMotionPreference = true;
    el.update(value);
  }, [value, prefix, suffix, format, digits, trend, locales, animated]);

  if (visualOnly) {
    return (
      <number-flow
        ref={ref}
        class={className}
        aria-hidden="true"
        style={{ fontVariantNumeric: "tabular-nums" }}
      />
    );
  }

  const text = plainText ?? formatFallback(value, prefix, suffix, format, locales);
  return (
    <span class={className ? `kr-rolling-wrap ${className}` : "kr-rolling-wrap"} aria-label={ariaLabel}>
      <span class="kr-rolling-sr">{text}</span>
      <number-flow
        ref={ref}
        aria-hidden="true"
        style={{ fontVariantNumeric: "tabular-nums" }}
      />
    </span>
  );
}

const TWO_DIGITS: Format = { minimumIntegerDigits: 2 };
const UNGROUPED: Format = { useGrouping: false };
const BASE_60_DIGITS: Digits = { 1: { max: 5 } };

export interface RollingClockProps {
  /** Remaining duration in whole seconds. */
  seconds: number;
  /** Force HH:MM:SS display even when under 1 hour. */
  showHours?: boolean;
  /** Show hours only when >= 1 hour (otherwise MM:SS or M:SS). */
  autoHours?: boolean;
  /** Zero-pad hours when hours are shown (default true -> 01:05:00; false -> 1:05:00). */
  padHours?: boolean;
  /** Zero-pad minutes when hours are not shown (default true -> 05:00; false -> 5:00). */
  padMinutes?: boolean;
  animated?: boolean;
  className?: string;
  ariaLabel?: string;
}

/**
 * Synchronized HH:MM:SS / MM:SS / M:SS rolling countdown clock using `<number-flow-group>`.
 * Renders visual separators via CSS pseudo-elements and authoritative text in `.kr-rolling-sr`
 * so `innerText` and screen readers always read the exact clock string.
 */
export function RollingClock({
  seconds,
  showHours = false,
  autoHours = true,
  padHours = true,
  padMinutes = true,
  animated = true,
  className,
  ariaLabel,
}: RollingClockProps) {
  const clamped = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(clamped / 3600);
  const includeHours = showHours || (autoHours && hrs > 0);
  const mins = includeHours ? Math.floor((clamped % 3600) / 60) : Math.floor(clamped / 60);
  const secs = clamped % 60;

  const pad2 = (n: number) => String(n).padStart(2, "0");
  const plain = includeHours
    ? `${padHours ? pad2(hrs) : String(hrs)}:${pad2(mins)}:${pad2(secs)}`
    : `${padMinutes ? pad2(mins) : String(mins)}:${pad2(secs)}`;

  return (
    <span class={className ? `kr-rolling-wrap ${className}` : "kr-rolling-wrap"} aria-label={ariaLabel}>
      <span class="kr-rolling-sr">{plain}</span>
      <number-flow-group class="kr-rolling-visual" aria-hidden="true">
        {includeHours && (
          <>
            <RollingNumber
              value={hrs}
              format={padHours ? TWO_DIGITS : UNGROUPED}
              trend={-1}
              animated={animated}
              visualOnly
            />
            <span class="kr-rolling-sep" aria-hidden="true" />
          </>
        )}
        <RollingNumber
          value={mins}
          format={includeHours || padMinutes ? TWO_DIGITS : UNGROUPED}
          digits={includeHours ? BASE_60_DIGITS : undefined}
          trend={-1}
          animated={animated}
          visualOnly
        />
        <span class="kr-rolling-sep" aria-hidden="true" />
        <RollingNumber
          value={secs}
          format={TWO_DIGITS}
          digits={BASE_60_DIGITS}
          trend={-1}
          animated={animated}
          visualOnly
        />
      </number-flow-group>
    </span>
  );
}
