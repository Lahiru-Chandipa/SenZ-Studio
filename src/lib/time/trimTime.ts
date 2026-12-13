import { formatDurationSecondsUs } from "../schemas/media";

const US_PER_SECOND_BIGINT = 1_000_000n;
const MAX_SAFE_US_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const DIGITS_ONLY_RE = /^[0-9]+$/;

/**
 * Formats integer microseconds into a 1-decimal seconds string for editable inputs
 * (e.g. `7_000_000 -> "7.0"`, `12_766_667 -> "12.8"`) using pure integer rounding
 * matching `formatDurationSecondsUs`.
 */
export function formatSecondsInputUs(us: number): string {
  const safeUs = Math.max(0, Math.round(us));
  const tenths = Math.round(safeUs / 100_000);
  const wholeSecs = Math.floor(tenths / 10);
  const remTenths = tenths % 10;
  return `${wholeSecs}.${remTenths}`;
}

/**
 * Parses a non-negative decimal seconds string (e.g. `"0"`, `"12.8"`, `"12.766667"`)
 * into exact integer microseconds using pure integer/BigInt arithmetic—avoiding IEEE-754
 * floating-point multiplication drift (such as `0.29 * 1e6` or `12.8 * 1e6`).
 *
 * Fractional digits beyond 6 decimal places are rounded half-up to the nearest microsecond.
 * Returns `null` for negative, empty, non-decimal, or out-of-range inputs.
 */
export function parseDecimalSecondsToUs(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  const parts = trimmed.split(".");
  if (parts.length > 2) {
    return null;
  }

  const wholeStr = parts[0] ?? "";
  const fracStr = parts[1] ?? "";

  if (wholeStr.length === 0 && fracStr.length === 0) {
    return null;
  }
  if (wholeStr.length > 0 && !DIGITS_ONLY_RE.test(wholeStr)) {
    return null;
  }
  if (fracStr.length > 0 && !DIGITS_ONLY_RE.test(fracStr)) {
    return null;
  }

  const wholeSecs = wholeStr.length > 0 ? BigInt(wholeStr) : 0n;
  const paddedSix = fracStr.slice(0, 6).padEnd(6, "0");
  let fracUs = BigInt(paddedSix);

  // Round half-up on the 7th fractional digit (sub-microsecond precision)
  if (fracStr.length > 6 && fracStr.charCodeAt(6) >= 53) {
    fracUs += 1n;
  }

  const totalUs = wholeSecs * US_PER_SECOND_BIGINT + fracUs;
  if (totalUs < 0n || totalUs > MAX_SAFE_US_BIGINT) {
    return null;
  }

  return Number(totalUs);
}

export interface ResolveTrimInput {
  startText: string;
  endText: string;
  originalStartUs: number;
  originalEndUs: number;
  startEdited: boolean;
  endEdited: boolean;
  /** Exact FFprobe source media duration in integer microseconds (null for images or unassigned slots). */
  sourceDurationUs: number | null;
}

export type ResolveTrimResult =
  | { ok: true; startUs: number; endUs: number }
  | { ok: false; error: string };

/**
 * Resolves and validates Start at / End at text inputs into canonical integer microseconds:
 * 1. Preserves exact `originalStartUs` / `originalEndUs` when untouched by the user.
 * 2. When the user explicitly enters the exact 1-decimal displayed source duration
 *    (e.g. `"12.8"` for a `12_766_667 µs` clip whose display rounds to `12.8s`), normalizes
 *    that exact displayed duration to `sourceDurationUs` instead of failing with a false error.
 * 3. Strictly rejects any value genuinely above `sourceDurationUs` (no arbitrary tolerance window).
 */
export function resolveAndValidateTrimBoundsUs(input: ResolveTrimInput): ResolveTrimResult {
  const trimmedStart = input.startText.trim();
  const trimmedEnd = input.endText.trim();

  let startUs: number | null;
  if (!input.startEdited && trimmedStart === formatSecondsInputUs(input.originalStartUs)) {
    startUs = Math.max(0, Math.round(input.originalStartUs));
  } else {
    startUs = parseDecimalSecondsToUs(trimmedStart);
  }

  let endUs: number | null;
  if (!input.endEdited && trimmedEnd === formatSecondsInputUs(input.originalEndUs)) {
    endUs = Math.max(0, Math.round(input.originalEndUs));
  } else {
    endUs = parseDecimalSecondsToUs(trimmedEnd);
  }

  if (startUs === null || endUs === null) {
    return {
      ok: false,
      error: "Start and End times must be valid non-negative seconds.",
    };
  }

  if (input.sourceDurationUs !== null) {
    const exactDurationUs = Math.max(0, Math.round(input.sourceDurationUs));
    const displayedDurationUs = parseDecimalSecondsToUs(formatSecondsInputUs(exactDurationUs));

    // Normalize ONLY when the user entered the exact displayed 1-decimal source duration
    // (e.g., "12.8" when actual duration is 12_766_667 µs). Any other value > exactDurationUs
    // (such as "12.79", "12.81", or "12.9") is genuinely rejected below.
    if (endUs > exactDurationUs && displayedDurationUs !== null && endUs === displayedDurationUs) {
      endUs = exactDurationUs;
    }

    if (endUs > exactDurationUs) {
      return {
        ok: false,
        error: `End time cannot exceed source media duration (${formatDurationSecondsUs(exactDurationUs)}).`,
      };
    }
  }

  if (endUs < startUs) {
    return {
      ok: false,
      error: "End time must be greater than or equal to Start time.",
    };
  }

  return { ok: true, startUs, endUs };
}

/**
 * Clamps persisted integer-microsecond trim bounds `[startUs, endUs]` against an optional
 * authoritative `sourceDurationUs` so legacy or externally modified invalid values
 * (e.g. `end_us > sourceDurationUs`) are immediately sanitized in integer microseconds.
 */
export function clampPersistedTrimToSourceUs(
  startUs: number,
  endUs: number,
  sourceDurationUs: number | null,
): { startUs: number; endUs: number } {
  const safeStart = Math.max(0, Math.round(startUs));
  const safeEnd = Math.max(0, Math.round(endUs));

  if (sourceDurationUs === null) {
    return {
      startUs: safeStart,
      endUs: Math.max(safeStart, safeEnd),
    };
  }

  const exactDurationUs = Math.max(0, Math.round(sourceDurationUs));
  const clampedStart = Math.min(safeStart, exactDurationUs);
  const clampedEnd = Math.max(clampedStart, Math.min(safeEnd, exactDurationUs));
  return {
    startUs: clampedStart,
    endUs: clampedEnd,
  };
}

/**
 * Non-throwing helper deriving live integer-microsecond preview bounds for markers/player
 * while preserving exact underlying `originalStartUs` / `originalEndUs` when untouched
 * and strictly clamping any invalid/in-progress input to `[0, sourceDurationUs]`.
 */
export function resolveLiveTrimUs(input: ResolveTrimInput): { startUs: number; endUs: number } {
  const result = resolveAndValidateTrimBoundsUs(input);
  if (result.ok) {
    return { startUs: result.startUs, endUs: result.endUs };
  }

  const parsedStart = parseDecimalSecondsToUs(input.startText);
  const parsedEnd = parseDecimalSecondsToUs(input.endText);
  const rawStart = parsedStart ?? Math.max(0, Math.round(input.originalStartUs));
  const rawEnd = parsedEnd ?? Math.max(0, Math.round(input.originalEndUs));
  return clampPersistedTrimToSourceUs(rawStart, rawEnd, input.sourceDurationUs);
}

export interface EffectiveTrimRangeUs {
  trimStartUs: number;
  trimEndUs: number;
}

/**
 * Computes canonical integer-microsecond trim bounds `[trimStartUs, trimEndUs]`
 * within the full original `sourceDurationUs` without rescaling the source timeline.
 */
export function computeEffectiveTrimRangeUs(
  startUs: number,
  endUs: number,
  sourceDurationUs: number,
): EffectiveTrimRangeUs {
  const safeDurationUs = Math.max(0, Math.round(sourceDurationUs));
  const safeStartUs = Math.max(0, Math.round(startUs));
  const safeEndUs = Math.max(0, Math.round(endUs));

  const trimStartUs = safeDurationUs > 0 ? Math.min(safeStartUs, safeDurationUs) : safeStartUs;

  if (safeEndUs === 0 && trimStartUs === 0 && safeDurationUs > 0) {
    return { trimStartUs: 0, trimEndUs: safeDurationUs };
  }

  const boundedEndUs = safeDurationUs > 0 ? Math.min(safeEndUs, safeDurationUs) : safeEndUs;
  const trimEndUs = Math.max(trimStartUs, boundedEndUs);
  return { trimStartUs, trimEndUs };
}

/**
 * Clamps any seek position strictly to `[trimStartUs, trimEndUs]` using integer microseconds.
 * Seeking before `trimStartUs` returns `trimStartUs`; seeking after `trimEndUs` returns `trimEndUs`.
 */
export function clampSeekTargetToTrimRangeUs(
  targetUs: number,
  trimStartUs: number,
  trimEndUs: number,
): number {
  const minUs = Math.max(0, Math.round(trimStartUs));
  const maxUs = Math.max(minUs, Math.round(trimEndUs));
  const roundedTarget = Math.round(targetUs);
  if (roundedTarget <= minUs) {
    return minUs;
  }
  if (roundedTarget >= maxUs) {
    return maxUs;
  }
  return roundedTarget;
}

export type TrimBoundaryAction =
  | { action: "keep"; targetUs: number }
  | { action: "seek_to_start"; targetUs: number }
  | { action: "pause_at_end"; targetUs: number };

/**
 * Evaluates a playhead position against `[trimStartUs, trimEndUs]` using exact integer
 * microsecond comparisons so playback never escapes the active trim range and never
 * jumps or pauses unnecessarily when already inside the range.
 */
export function evaluatePlaybackTrimBoundsUs(
  currentTimeUs: number,
  trimStartUs: number,
  trimEndUs: number,
): TrimBoundaryAction {
  const current = Math.max(0, Math.round(currentTimeUs));
  const minUs = Math.max(0, Math.round(trimStartUs));
  const maxUs = Math.max(minUs, Math.round(trimEndUs));

  if (current < minUs) {
    return { action: "seek_to_start", targetUs: minUs };
  }
  if (maxUs > minUs && current >= maxUs) {
    return { action: "pause_at_end", targetUs: maxUs };
  }
  if (maxUs === minUs && current !== minUs) {
    return { action: "pause_at_end", targetUs: minUs };
  }
  return { action: "keep", targetUs: current };
}

/**
 * Converts a horizontal pointer coordinate on a full-duration timeline track into
 * an integer microsecond position in `[0, sourceDurationUs]`.
 */
export function pixelOffsetToSourceUs(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
  sourceDurationUs: number,
): number {
  const safeDurationUs = Math.max(0, Math.round(sourceDurationUs));
  if (safeDurationUs === 0 || rectWidth <= 0) {
    return 0;
  }
  const offsetPx = Math.max(0, Math.min(rectWidth, clientX - rectLeft));
  return Math.round((offsetPx / rectWidth) * safeDurationUs);
}

