import {
  HEADER_FONT_FAMILY_OPTIONS,
  RICH_TEXT_DOCUMENT_SCHEMA_VERSION,
  type HeaderFontFamily,
  type RichTextDocument,
  type RichTextLine,
  type RichTextRun,
  type RichTextRunStyle,
} from "../schemas/ranking";

export const MAX_RICH_TEXT_LINES = 12;
export const MAX_RICH_TEXT_TOTAL_CHARS = 500;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export interface RichTextPoint {
  line: number;
  offset: number;
}

export interface RichTextSelection {
  anchor: RichTextPoint;
  focus: RichTextPoint;
}

export interface RichTextBaseStyle {
  color: string;
  bold: boolean;
  italic: boolean;
  underline?: boolean;
  fontSizePx: number;
  fontFamily: HeaderFontFamily;
}

export interface RichTextEditResult {
  doc: RichTextDocument;
  selection: RichTextSelection;
}

function sanitizeRunStyle(style?: RichTextRunStyle | null): RichTextRunStyle | undefined {
  if (!style) {
    return undefined;
  }
  const clean: RichTextRunStyle = {};
  if (typeof style.color === "string" && HEX_COLOR_RE.test(style.color.trim())) {
    clean.color = style.color.trim().toUpperCase();
  }
  if (typeof style.bold === "boolean") {
    clean.bold = style.bold;
  }
  if (typeof style.italic === "boolean") {
    clean.italic = style.italic;
  }
  if (typeof style.underline === "boolean") {
    clean.underline = style.underline;
  }
  if (typeof style.font_size === "number" && Number.isFinite(style.font_size)) {
    clean.font_size = Math.max(12, Math.min(120, Math.round(style.font_size)));
  }
  if (
    typeof style.font_family === "string" &&
    HEADER_FONT_FAMILY_OPTIONS.includes(style.font_family)
  ) {
    clean.font_family = style.font_family;
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

export function areRunStylesEqual(
  a?: RichTextRunStyle | null,
  b?: RichTextRunStyle | null,
): boolean {
  const sa = sanitizeRunStyle(a);
  const sb = sanitizeRunStyle(b);
  if (!sa && !sb) {
    return true;
  }
  if (!sa || !sb) {
    return false;
  }
  return (
    sa.color === sb.color &&
    sa.bold === sb.bold &&
    sa.italic === sb.italic &&
    sa.underline === sb.underline &&
    sa.font_size === sb.font_size &&
    sa.font_family === sb.font_family
  );
}

function mergeLineRuns(runs: readonly RichTextRun[]): RichTextRun[] {
  const merged: RichTextRun[] = [];
  for (const run of runs) {
    const cleanText = run.text.replace(/[\r\n\0]/g, "");
    if (cleanText.length === 0) {
      continue;
    }
    const cleanStyle = sanitizeRunStyle(run.style);
    const prev = merged[merged.length - 1];
    if (prev && areRunStylesEqual(prev.style, cleanStyle)) {
      prev.text += cleanText;
    } else {
      merged.push(cleanStyle ? { text: cleanText, style: cleanStyle } : { text: cleanText });
    }
  }
  return merged;
}

export function normalizeRichTextDocument(doc?: RichTextDocument | null): RichTextDocument {
  if (!doc || !Array.isArray(doc.lines) || doc.lines.length === 0) {
    return {
      schemaVersion: RICH_TEXT_DOCUMENT_SCHEMA_VERSION,
      lines: [{ runs: [] }],
    };
  }
  const normalizedLines: RichTextLine[] = doc.lines
    .slice(0, MAX_RICH_TEXT_LINES)
    .map((line) => ({ runs: mergeLineRuns(line.runs ?? []) }));

  return {
    schemaVersion: RICH_TEXT_DOCUMENT_SCHEMA_VERSION,
    lines: normalizedLines.length > 0 ? normalizedLines : [{ runs: [] }],
  };
}

export function richTextFromPlainText(plainText: string): RichTextDocument {
  const normalized = plainText.replace(/\r\n?/g, "\n").replace(/\0/g, "");
  const rawLines = normalized.split("\n").slice(0, MAX_RICH_TEXT_LINES);
  const lines: RichTextLine[] = rawLines.map((lineText) => ({
    runs: lineText.length > 0 ? [{ text: lineText }] : [],
  }));
  return {
    schemaVersion: RICH_TEXT_DOCUMENT_SCHEMA_VERSION,
    lines: lines.length > 0 ? lines : [{ runs: [] }],
  };
}

export function richTextToPlainText(doc: RichTextDocument): string {
  return normalizeRichTextDocument(doc)
    .lines.map((line) => line.runs.map((run) => run.text).join(""))
    .join("\n");
}

export function isRichTextEmpty(doc: RichTextDocument): boolean {
  return richTextToPlainText(doc).trim().length === 0;
}

export function getLineTextLength(line: RichTextLine): number {
  let len = 0;
  for (const run of line.runs) {
    len += run.text.length;
  }
  return len;
}

export function getDocumentCharCount(doc: RichTextDocument): number {
  let count = 0;
  for (let i = 0; i < doc.lines.length; i += 1) {
    count += getLineTextLength(doc.lines[i]!);
    if (i > 0) {
      count += 1;
    }
  }
  return count;
}

export function clampPoint(doc: RichTextDocument, point: RichTextPoint): RichTextPoint {
  const safeDoc = normalizeRichTextDocument(doc);
  const line = Math.max(0, Math.min(safeDoc.lines.length - 1, Math.round(point.line)));
  const maxOffset = getLineTextLength(safeDoc.lines[line]!);
  const offset = Math.max(0, Math.min(maxOffset, Math.round(point.offset)));
  return { line, offset };
}

export function clampSelection(
  doc: RichTextDocument,
  selection: RichTextSelection,
): RichTextSelection {
  return {
    anchor: clampPoint(doc, selection.anchor),
    focus: clampPoint(doc, selection.focus),
  };
}

export function comparePoints(a: RichTextPoint, b: RichTextPoint): number {
  if (a.line !== b.line) {
    return a.line - b.line;
  }
  return a.offset - b.offset;
}

export function isSelectionCollapsed(selection: RichTextSelection): boolean {
  return (
    selection.anchor.line === selection.focus.line &&
    selection.anchor.offset === selection.focus.offset
  );
}

export function normalizeSelectionRange(selection: RichTextSelection): {
  start: RichTextPoint;
  end: RichTextPoint;
} {
  if (comparePoints(selection.anchor, selection.focus) <= 0) {
    return { start: selection.anchor, end: selection.focus };
  }
  return { start: selection.focus, end: selection.anchor };
}

/**
 * Splits a single line's runs at UTF-16 `offset`, returning `[beforeRuns, afterRuns]`.
 */
function splitLineRunsAtOffset(
  runs: readonly RichTextRun[],
  offset: number,
): [RichTextRun[], RichTextRun[]] {
  const before: RichTextRun[] = [];
  const after: RichTextRun[] = [];
  let cursor = 0;

  for (const run of runs) {
    const start = cursor;
    const end = cursor + run.text.length;
    cursor = end;

    if (end <= offset) {
      before.push({ ...run, ...(run.style ? { style: { ...run.style } } : {}) });
    } else if (start >= offset) {
      after.push({ ...run, ...(run.style ? { style: { ...run.style } } : {}) });
    } else {
      const splitIdx = offset - start;
      const leftText = run.text.slice(0, splitIdx);
      const rightText = run.text.slice(splitIdx);
      if (leftText.length > 0) {
        before.push(run.style ? { text: leftText, style: { ...run.style } } : { text: leftText });
      }
      if (rightText.length > 0) {
        after.push(run.style ? { text: rightText, style: { ...run.style } } : { text: rightText });
      }
    }
  }

  return [before, after];
}

function getRunStyleAtCaret(line: RichTextLine, offset: number): RichTextRunStyle | undefined {
  if (line.runs.length === 0) {
    return undefined;
  }
  let cursor = 0;
  for (let i = 0; i < line.runs.length; i += 1) {
    const run = line.runs[i]!;
    const end = cursor + run.text.length;
    // Prefer the run immediately preceding the caret when offset > 0, or the first run at offset 0
    if (offset === 0) {
      return sanitizeRunStyle(run.style);
    }
    if (offset > cursor && offset <= end) {
      return sanitizeRunStyle(run.style);
    }
    cursor = end;
  }
  return sanitizeRunStyle(line.runs[line.runs.length - 1]?.style);
}

/**
 * Deletes the selected range (if non-collapsed), or deletes one character/surrogate-pair
 * backward/forward (joining lines cleanly at line boundaries).
 */
export function deleteSelection(
  doc: RichTextDocument,
  selection: RichTextSelection,
  direction: "backward" | "forward" = "backward",
): RichTextEditResult {
  const safeDoc = normalizeRichTextDocument(doc);
  const clamped = clampSelection(safeDoc, selection);
  let { start, end } = normalizeSelectionRange(clamped);

  if (comparePoints(start, end) === 0) {
    if (direction === "backward") {
      if (start.offset > 0) {
        const lineText = safeDoc.lines[start.line]!.runs.map((r) => r.text).join("");
        const prevCode = lineText.charCodeAt(start.offset - 1);
        // Handle UTF-16 surrogate pairs (e.g. emojis 🔥🏆) cleanly as one unit
        const step =
          start.offset >= 2 && prevCode >= 0xdc00 && prevCode <= 0xdfff ? 2 : 1;
        start = { line: start.line, offset: start.offset - step };
      } else if (start.line > 0) {
        const prevLineIdx = start.line - 1;
        start = {
          line: prevLineIdx,
          offset: getLineTextLength(safeDoc.lines[prevLineIdx]!),
        };
      } else {
        return { doc: safeDoc, selection: clamped };
      }
    } else {
      const currentLineLen = getLineTextLength(safeDoc.lines[end.line]!);
      if (end.offset < currentLineLen) {
        const lineText = safeDoc.lines[end.line]!.runs.map((r) => r.text).join("");
        const nextCode = lineText.charCodeAt(end.offset);
        const step =
          end.offset + 1 < currentLineLen && nextCode >= 0xd800 && nextCode <= 0xdbff ? 2 : 1;
        end = { line: end.line, offset: end.offset + step };
      } else if (end.line < safeDoc.lines.length - 1) {
        end = { line: end.line + 1, offset: 0 };
      } else {
        return { doc: safeDoc, selection: clamped };
      }
    }
  }

  const [beforeRuns] = splitLineRunsAtOffset(safeDoc.lines[start.line]!.runs, start.offset);
  const [, afterRuns] = splitLineRunsAtOffset(safeDoc.lines[end.line]!.runs, end.offset);

  const nextLines: RichTextLine[] = [
    ...safeDoc.lines.slice(0, start.line),
    { runs: mergeLineRuns([...beforeRuns, ...afterRuns]) },
    ...safeDoc.lines.slice(end.line + 1),
  ];

  const nextDoc = normalizeRichTextDocument({
    schemaVersion: RICH_TEXT_DOCUMENT_SCHEMA_VERSION,
    lines: nextLines,
  });
  const collapsedPoint = clampPoint(nextDoc, start);
  return {
    doc: nextDoc,
    selection: { anchor: collapsedPoint, focus: collapsedPoint },
  };
}

/**
 * Inserts plain text (supporting embedded `\n` for paste) at the selection while preserving
 * all surrounding runs' styles and honoring `activeStyle` or the caret's inherited run style.
 */
export function insertTextAtSelection(
  doc: RichTextDocument,
  selection: RichTextSelection,
  rawText: string,
  activeStyle?: RichTextRunStyle | null,
): RichTextEditResult {
  const sanitized = rawText.replace(/\r\n?/g, "\n").replace(/\0/g, "");
  if (sanitized.length === 0) {
    const safeDoc = normalizeRichTextDocument(doc);
    return { doc: safeDoc, selection: clampSelection(safeDoc, selection) };
  }

  const safeInitial = normalizeRichTextDocument(doc);
  const clampedInitial = clampSelection(safeInitial, selection);
  const { start: initialStart } = normalizeSelectionRange(clampedInitial);

  // Inherit style from the run at insertion point before deleting any selection
  const inheritedStyle =
    activeStyle !== undefined
      ? sanitizeRunStyle(activeStyle)
      : getRunStyleAtCaret(safeInitial.lines[initialStart.line]!, initialStart.offset);

  const afterDelete = isSelectionCollapsed(clampedInitial)
    ? { doc: safeInitial, selection: clampedInitial }
    : deleteSelection(safeInitial, clampedInitial);

  const baseDoc = afterDelete.doc;
  const caret = afterDelete.selection.anchor;

  const remainingBudget = Math.max(0, MAX_RICH_TEXT_TOTAL_CHARS - getDocumentCharCount(baseDoc));
  if (remainingBudget === 0) {
    return { doc: baseDoc, selection: afterDelete.selection };
  }
  const boundedText = sanitized.slice(0, remainingBudget);
  const insertParts = boundedText.split("\n");

  const [beforeRuns, afterRuns] = splitLineRunsAtOffset(
    baseDoc.lines[caret.line]!.runs,
    caret.offset,
  );

  const makeRun = (text: string): RichTextRun[] =>
    text.length > 0
      ? [inheritedStyle ? { text, style: { ...inheritedStyle } } : { text }]
      : [];

  if (insertParts.length === 1) {
    const inserted = insertParts[0]!;
    const updatedLine: RichTextLine = {
      runs: mergeLineRuns([...beforeRuns, ...makeRun(inserted), ...afterRuns]),
    };
    const nextLines = [...baseDoc.lines];
    nextLines[caret.line] = updatedLine;
    const nextDoc = normalizeRichTextDocument({
      schemaVersion: RICH_TEXT_DOCUMENT_SCHEMA_VERSION,
      lines: nextLines,
    });
    const nextPoint: RichTextPoint = clampPoint(nextDoc, {
      line: caret.line,
      offset: caret.offset + inserted.length,
    });
    return {
      doc: nextDoc,
      selection: { anchor: nextPoint, focus: nextPoint },
    };
  }

  const maxAllowedNewLines = Math.max(0, MAX_RICH_TEXT_LINES - baseDoc.lines.length);
  const clampedParts =
    insertParts.length - 1 > maxAllowedNewLines
      ? [
          ...insertParts.slice(0, maxAllowedNewLines),
          insertParts.slice(maxAllowedNewLines).join(" "),
        ]
      : insertParts;

  const firstPart = clampedParts[0]!;
  const lastPart = clampedParts[clampedParts.length - 1]!;
  const middleParts = clampedParts.slice(1, -1);

  const replacementLines: RichTextLine[] = [
    { runs: mergeLineRuns([...beforeRuns, ...makeRun(firstPart)]) },
    ...middleParts.map((part) => ({ runs: mergeLineRuns(makeRun(part)) })),
    { runs: mergeLineRuns([...makeRun(lastPart), ...afterRuns]) },
  ];

  const nextLines = [
    ...baseDoc.lines.slice(0, caret.line),
    ...replacementLines,
    ...baseDoc.lines.slice(caret.line + 1),
  ];

  const nextDoc = normalizeRichTextDocument({
    schemaVersion: RICH_TEXT_DOCUMENT_SCHEMA_VERSION,
    lines: nextLines,
  });
  const nextPoint: RichTextPoint = clampPoint(nextDoc, {
    line: caret.line + replacementLines.length - 1,
    offset: lastPart.length,
  });
  return {
    doc: nextDoc,
    selection: { anchor: nextPoint, focus: nextPoint },
  };
}

/**
 * Splits the active line at the selection into a genuine new `RichTextLine` (Enter key).
 */
export function insertNewlineAtSelection(
  doc: RichTextDocument,
  selection: RichTextSelection,
): RichTextEditResult {
  const safeInitial = normalizeRichTextDocument(doc);
  const clampedInitial = clampSelection(safeInitial, selection);
  const afterDelete = isSelectionCollapsed(clampedInitial)
    ? { doc: safeInitial, selection: clampedInitial }
    : deleteSelection(safeInitial, clampedInitial);

  const baseDoc = afterDelete.doc;
  const caret = afterDelete.selection.anchor;
  if (baseDoc.lines.length >= MAX_RICH_TEXT_LINES) {
    return { doc: baseDoc, selection: afterDelete.selection };
  }

  const [beforeRuns, afterRuns] = splitLineRunsAtOffset(
    baseDoc.lines[caret.line]!.runs,
    caret.offset,
  );

  const nextLines: RichTextLine[] = [
    ...baseDoc.lines.slice(0, caret.line),
    { runs: mergeLineRuns(beforeRuns) },
    { runs: mergeLineRuns(afterRuns) },
    ...baseDoc.lines.slice(caret.line + 1),
  ];

  const nextDoc = normalizeRichTextDocument({
    schemaVersion: RICH_TEXT_DOCUMENT_SCHEMA_VERSION,
    lines: nextLines,
  });
  const nextPoint: RichTextPoint = clampPoint(nextDoc, { line: caret.line + 1, offset: 0 });
  return {
    doc: nextDoc,
    selection: { anchor: nextPoint, focus: nextPoint },
  };
}

/**
 * Applies a partial `RichTextRunStyle` override strictly to the selected character range,
 * preserving every untouched word/run's style across all lines.
 */
export function applyStyleToSelection(
  doc: RichTextDocument,
  selection: RichTextSelection,
  stylePatch: Partial<RichTextRunStyle>,
): RichTextDocument {
  const safeDoc = normalizeRichTextDocument(doc);
  const clamped = clampSelection(safeDoc, selection);
  if (isSelectionCollapsed(clamped)) {
    return safeDoc;
  }

  const { start, end } = normalizeSelectionRange(clamped);
  const nextLines: RichTextLine[] = safeDoc.lines.map((line, lineIdx) => {
    if (lineIdx < start.line || lineIdx > end.line) {
      return line;
    }
    const lineLen = getLineTextLength(line);
    const segStart = lineIdx === start.line ? start.offset : 0;
    const segEnd = lineIdx === end.line ? end.offset : lineLen;
    if (segStart >= segEnd) {
      return line;
    }

    const [before, rest] = splitLineRunsAtOffset(line.runs, segStart);
    const [middle, after] = splitLineRunsAtOffset(rest, segEnd - segStart);

    const styledMiddle = middle.map((run) => {
      const mergedStyle = sanitizeRunStyle({
        ...(run.style ?? {}),
        ...stylePatch,
      });
      return mergedStyle ? { text: run.text, style: mergedStyle } : { text: run.text };
    });

    return {
      runs: mergeLineRuns([...before, ...styledMiddle, ...after]),
    };
  });

  return normalizeRichTextDocument({
    schemaVersion: RICH_TEXT_DOCUMENT_SCHEMA_VERSION,
    lines: nextLines,
  });
}

/**
 * Computes the resolved active formatting summary at the caret or across a selection so
 * toolbar controls accurately reflect the current word/range's style.
 */
export function getSelectionStyleSummary(
  doc: RichTextDocument,
  selection: RichTextSelection,
  baseStyle: RichTextBaseStyle,
): RichTextBaseStyle {
  const safeDoc = normalizeRichTextDocument(doc);
  const clamped = clampSelection(safeDoc, selection);

  if (isSelectionCollapsed(clamped)) {
    const caretStyle = getRunStyleAtCaret(
      safeDoc.lines[clamped.anchor.line]!,
      clamped.anchor.offset,
    );
    return {
      color: caretStyle?.color ?? baseStyle.color,
      bold: caretStyle?.bold ?? baseStyle.bold,
      italic: caretStyle?.italic ?? baseStyle.italic,
      underline: caretStyle?.underline ?? Boolean(baseStyle.underline),
      fontSizePx: caretStyle?.font_size ?? baseStyle.fontSizePx,
      fontFamily: caretStyle?.font_family ?? baseStyle.fontFamily,
    };
  }

  const { start, end } = normalizeSelectionRange(clamped);
  const selectedRuns: RichTextRun[] = [];
  for (let lineIdx = start.line; lineIdx <= end.line; lineIdx += 1) {
    const line = safeDoc.lines[lineIdx]!;
    const lineLen = getLineTextLength(line);
    const segStart = lineIdx === start.line ? start.offset : 0;
    const segEnd = lineIdx === end.line ? end.offset : lineLen;
    if (segStart >= segEnd) {
      continue;
    }
    const [, rest] = splitLineRunsAtOffset(line.runs, segStart);
    const [middle] = splitLineRunsAtOffset(rest, segEnd - segStart);
    selectedRuns.push(...middle);
  }

  const first = selectedRuns[0]?.style;
  return {
    color: first?.color ?? baseStyle.color,
    bold: first?.bold ?? baseStyle.bold,
    italic: first?.italic ?? baseStyle.italic,
    underline: first?.underline ?? Boolean(baseStyle.underline),
    fontSizePx: first?.font_size ?? baseStyle.fontSizePx,
    fontFamily: first?.font_family ?? baseStyle.fontFamily,
  };
}

export type TextCaseMode = "uppercase" | "lowercase" | "title";

function transformTextCase(
  text: string,
  mode: TextCaseMode,
  prevCharWasWord: boolean,
): { text: string; endsWithWord: boolean } {
  if (mode === "uppercase") {
    return { text: text.toUpperCase(), endsWithWord: /\p{L}|\p{N}$/u.test(text) };
  }
  if (mode === "lowercase") {
    return { text: text.toLowerCase(), endsWithWord: /\p{L}|\p{N}$/u.test(text) };
  }
  // Predictable Unicode-aware Title Case preserving run boundaries
  let inWord = prevCharWasWord;
  let out = "";
  for (const ch of text) {
    const isWordChar = /[\p{L}\p{N}']/u.test(ch);
    if (isWordChar) {
      out += inWord ? ch.toLowerCase() : ch.toUpperCase();
      inWord = true;
    } else {
      out += ch;
      inWord = false;
    }
  }
  return { text: out, endsWithWord: inWord };
}

/**
 * Converts text case (`uppercase`, `lowercase`, `title`) across the active selection
 * (or the entire document when the selection is collapsed), preserving every per-run
 * rich-text style and multi-line structure.
 */
export function applyCaseToSelection(
  doc: RichTextDocument,
  selection: RichTextSelection,
  mode: TextCaseMode,
): RichTextDocument {
  const safeDoc = normalizeRichTextDocument(doc);
  const clamped = clampSelection(safeDoc, selection);
  const applyAll = isSelectionCollapsed(clamped);
  const { start, end } = normalizeSelectionRange(clamped);

  const nextLines: RichTextLine[] = safeDoc.lines.map((line, lineIdx) => {
    if (!applyAll && (lineIdx < start.line || lineIdx > end.line)) {
      return line;
    }
    const lineLen = getLineTextLength(line);
    const segStart = applyAll ? 0 : lineIdx === start.line ? start.offset : 0;
    const segEnd = applyAll ? lineLen : lineIdx === end.line ? end.offset : lineLen;
    if (segStart >= segEnd) {
      return line;
    }

    const [before, rest] = splitLineRunsAtOffset(line.runs, segStart);
    const [middle, after] = splitLineRunsAtOffset(rest, segEnd - segStart);

    const beforeText = before.map((r) => r.text).join("");
    let prevWasWord = /[\p{L}\p{N}']$/u.test(beforeText);

    const convertedMiddle = middle.map((run) => {
      const converted = transformTextCase(run.text, mode, prevWasWord);
      prevWasWord = converted.endsWithWord;
      return run.style
        ? { text: converted.text, style: { ...run.style } }
        : { text: converted.text };
    });

    return {
      runs: mergeLineRuns([...before, ...convertedMiddle, ...after]),
    };
  });

  return normalizeRichTextDocument({
    schemaVersion: RICH_TEXT_DOCUMENT_SCHEMA_VERSION,
    lines: nextLines,
  });
}

/**
 * Guarantees that a format-only rich-text document (Active Clip Label) ALWAYS displays
 * the exact locked generated text (`#N - Rank clip NN`) while preserving valid per-word
 * formatting overrides whenever the text identity matches.
 */
export function reconcileRichTextWithLockedText(
  doc: RichTextDocument | null | undefined,
  lockedText: string,
): RichTextDocument {
  const cleanLocked = lockedText.replace(/[\r\n\0]/g, "");
  if (doc) {
    const normalized = normalizeRichTextDocument(doc);
    if (
      normalized.lines.length === 1 &&
      richTextToPlainText(normalized) === cleanLocked
    ) {
      return normalized;
    }
  }
  return richTextFromPlainText(cleanLocked);
}

/**
 * Clears all per-run formatting overrides while preserving exact text and line breaks.
 */
export function resetRichTextFormatting(doc: RichTextDocument): RichTextDocument {
  return richTextFromPlainText(richTextToPlainText(doc));
}

/**
 * Resolves a document from optional stored `rich_text` + fallback plain `titleText`.
 * If `rich_text` exists and its plain text matches `titleText`, uses `rich_text`;
 * otherwise hydrates cleanly from `titleText` (ensuring legacy plain-text compatibility).
 */
export function resolveRichTextDocument(
  richText: RichTextDocument | null | undefined,
  fallbackPlainText: string,
): RichTextDocument {
  const normalizedFallback = fallbackPlainText.replace(/\r\n?/g, "\n").replace(/\0/g, "");
  if (richText) {
    const normalizedDoc = normalizeRichTextDocument(richText);
    if (richTextToPlainText(normalizedDoc) === normalizedFallback) {
      return normalizedDoc;
    }
  }
  return richTextFromPlainText(normalizedFallback);
}
