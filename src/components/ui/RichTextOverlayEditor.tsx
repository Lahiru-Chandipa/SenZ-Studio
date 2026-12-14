import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { HEADER_FONT_STACKS } from "../../lib/composition/rankingComposition";
import {
  clampSelection,
  deleteSelection,
  getLineTextLength,
  insertNewlineAtSelection,
  insertTextAtSelection,
  isRichTextEmpty,
  normalizeRichTextDocument,
  type RichTextBaseStyle,
  type RichTextEditResult,
  type RichTextPoint,
  type RichTextSelection,
} from "../../lib/composition/richText";
import type { HeaderAlignment, RichTextDocument } from "../../lib/schemas/ranking";

export interface RichTextOverlayEditorProps {
  ariaLabel: string;
  mode: "editable" | "format-only";
  doc: RichTextDocument;
  selection: RichTextSelection;
  baseStyle: RichTextBaseStyle;
  alignment?: HeaderAlignment;
  placeholder?: string;
  disabled?: boolean;
  onSelectionChange: (nextSelection: RichTextSelection) => void;
  onEdit?: (result: RichTextEditResult) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  testId?: string;
  className?: string;
}

function resolveDomPoint(root: HTMLElement, targetNode: Node, targetOffset: number): RichTextPoint | null {
  const lineEls = root.querySelectorAll<HTMLElement>("[data-rich-line]");
  if (lineEls.length === 0) {
    return null;
  }

  // If the DOM selection landed directly on the root container itself (e.g. Select All / triple-click)
  if (targetNode === root) {
    if (targetOffset >= lineEls.length) {
      const lastIdx = lineEls.length - 1;
      return { line: lastIdx, offset: lineEls[lastIdx]?.textContent?.length ?? 0 };
    }
    const lineIdx = Math.max(0, Math.min(lineEls.length - 1, targetOffset));
    return { line: lineIdx, offset: 0 };
  }

  for (let lineIdx = 0; lineIdx < lineEls.length; lineIdx += 1) {
    const lineEl = lineEls[lineIdx]!;
    if (!lineEl.contains(targetNode)) {
      continue;
    }

    if (targetNode === lineEl) {
      let charOffset = 0;
      const children = lineEl.childNodes;
      const limit = Math.min(targetOffset, children.length);
      for (let c = 0; c < limit; c += 1) {
        charOffset += children[c]?.textContent?.length ?? 0;
      }
      return { line: lineIdx, offset: charOffset };
    }

    let charOffset = 0;
    const runEls = lineEl.querySelectorAll<HTMLElement>("[data-rich-run]");
    for (let runIdx = 0; runIdx < runEls.length; runIdx += 1) {
      const runEl = runEls[runIdx]!;
      const text = runEl.textContent ?? "";
      if (targetNode === runEl) {
        return {
          line: lineIdx,
          offset: charOffset + (targetOffset > 0 ? text.length : 0),
        };
      }
      if (runEl.contains(targetNode)) {
        const clampedLocal = Math.max(0, Math.min(text.length, targetOffset));
        return { line: lineIdx, offset: charOffset + clampedLocal };
      }
      charOffset += text.length;
    }

    return { line: lineIdx, offset: charOffset };
  }

  return null;
}

function locateDomNodeForPoint(
  root: HTMLElement,
  point: RichTextPoint,
): { node: Node; offset: number } | null {
  const lineEls = root.querySelectorAll<HTMLElement>("[data-rich-line]");
  const lineEl = lineEls[point.line];
  if (!lineEl) {
    return null;
  }

  const runEls = lineEl.querySelectorAll<HTMLElement>("[data-rich-run]");
  if (runEls.length === 0) {
    return { node: lineEl, offset: 0 };
  }

  let cursor = 0;
  for (let i = 0; i < runEls.length; i += 1) {
    const runEl = runEls[i]!;
    const textNode = runEl.firstChild;
    const len = textNode?.textContent?.length ?? 0;
    const end = cursor + len;
    if (point.offset <= end || i === runEls.length - 1) {
      if (textNode && textNode.nodeType === Node.TEXT_NODE) {
        return {
          node: textNode,
          offset: Math.max(0, Math.min(len, point.offset - cursor)),
        };
      }
      return { node: runEl, offset: 0 };
    }
    cursor = end;
  }

  return { node: lineEl, offset: 0 };
}

/**
 * Controlled rich-text editor backed strictly by the shared `RichTextDocument` AST.
 *
 * - `mode="editable"`: Full multi-line editing (Enter creates genuine lines), per-word
 *   selection & formatting, plain-text-only paste, IME/emoji safety, and Undo/Redo.
 * - `mode="format-only"`: Locks text content strictly to the generated ranking identity
 *   (`#N - Rank clip NN`) while allowing native word/range selection for per-word styling.
 * - Renders strictly escaped React text nodes (ZERO `dangerouslySetInnerHTML`, ZERO HTML storage).
 */
export function RichTextOverlayEditor({
  ariaLabel,
  mode,
  doc,
  selection,
  baseStyle,
  alignment = "left",
  placeholder = "Enter text...",
  disabled = false,
  onSelectionChange,
  onEdit,
  onUndo,
  onRedo,
  testId,
  className = "",
}: RichTextOverlayEditorProps) {
  const safeDoc = normalizeRichTextDocument(doc);
  const clampedSelection = clampSelection(safeDoc, selection);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const isComposingRef = useRef(false);
  const lastEditOriginRef = useRef<"internal" | "external">("external");
  const pendingDomSyncRef = useRef(false);

  const latestRef = useRef({
    safeDoc,
    clampedSelection,
    mode,
    disabled,
    onEdit,
    onSelectionChange,
    onUndo,
    onRedo,
  });
  latestRef.current = {
    safeDoc,
    clampedSelection,
    mode,
    disabled,
    onEdit,
    onSelectionChange,
    onUndo,
    onRedo,
  };

  const readDomSelection = useCallback((): RichTextSelection | null => {
    const root = editorRef.current;
    if (!root || isComposingRef.current) {
      return null;
    }
    const domSel = window.getSelection();
    if (!domSel || domSel.rangeCount === 0 || !domSel.anchorNode || !domSel.focusNode) {
      return null;
    }
    if (!root.contains(domSel.anchorNode) || !root.contains(domSel.focusNode)) {
      return null;
    }
    const anchor = resolveDomPoint(root, domSel.anchorNode, domSel.anchorOffset);
    const focus = resolveDomPoint(root, domSel.focusNode, domSel.focusOffset);
    if (!anchor || !focus) {
      return null;
    }
    return clampSelection(latestRef.current.safeDoc, { anchor, focus });
  }, []);

  const getEffectiveSelection = useCallback((): RichTextSelection => {
    if (!pendingDomSyncRef.current) {
      const liveSel = readDomSelection();
      if (liveSel) {
        latestRef.current.clampedSelection = liveSel;
        return liveSel;
      }
    }
    return latestRef.current.clampedSelection;
  }, [readDomSelection]);

  const syncSelectionFromDom = useCallback(() => {
    if (pendingDomSyncRef.current) {
      return;
    }
    const nextSel = readDomSelection();
    if (!nextSel) {
      return;
    }
    const prevSel = latestRef.current.clampedSelection;
    if (
      nextSel.anchor.line !== prevSel.anchor.line ||
      nextSel.anchor.offset !== prevSel.anchor.offset ||
      nextSel.focus.line !== prevSel.focus.line ||
      nextSel.focus.offset !== prevSel.focus.offset
    ) {
      latestRef.current.clampedSelection = nextSel;
      latestRef.current.onSelectionChange(nextSel);
    }
  }, [readDomSelection]);

  // Track native selection changes (mouse drag, double-click word select, Shift+Arrow, Cmd+A)
  useEffect(() => {
    const handleSelectionChange = () => {
      syncSelectionFromDom();
    };
    document.addEventListener("selectionchange", handleSelectionChange);
    return () => {
      document.removeEventListener("selectionchange", handleSelectionChange);
    };
  }, [syncSelectionFromDom]);

  // Reconcile DOM caret/selection deterministically after React updates controlled runs
  useLayoutEffect(() => {
    pendingDomSyncRef.current = false;
    const root = editorRef.current;
    if (!root || isComposingRef.current || document.activeElement !== root) {
      return;
    }
    if (mode !== "editable" && lastEditOriginRef.current !== "internal") {
      return;
    }
    lastEditOriginRef.current = "external";

    const anchorDom = locateDomNodeForPoint(root, clampedSelection.anchor);
    const focusDom = locateDomNodeForPoint(root, clampedSelection.focus);
    if (!anchorDom || !focusDom) {
      return;
    }
    const domSel = window.getSelection();
    if (!domSel) {
      return;
    }
    try {
      if (typeof domSel.setBaseAndExtent === "function") {
        domSel.setBaseAndExtent(anchorDom.node, anchorDom.offset, focusDom.node, focusDom.offset);
      } else {
        const range = document.createRange();
        range.setStart(anchorDom.node, anchorDom.offset);
        range.setEnd(focusDom.node, focusDom.offset);
        domSel.removeAllRanges();
        domSel.addRange(range);
      }
    } catch {
      // Safe guard if DOM range cannot be applied in synthetic environment.
    }
  }, [clampedSelection, mode, safeDoc]);

  const commitEdit = useCallback((result: RichTextEditResult) => {
    lastEditOriginRef.current = "internal";
    pendingDomSyncRef.current = true;
    // Synchronously advance ref state so rapid multi-character input inside one render tick never drops chars
    latestRef.current.safeDoc = result.doc;
    latestRef.current.clampedSelection = result.selection;
    latestRef.current.onEdit?.(result);
  }, []);

  // Intercept non-keydown input events (macOS Emoji panel, dictation, Touch Bar) cleanly
  useEffect(() => {
    const root = editorRef.current;
    if (!root) {
      return;
    }
    const handleBeforeInput = (event: InputEvent) => {
      const cur = latestRef.current;
      if (cur.disabled || cur.mode !== "editable") {
        event.preventDefault();
        return;
      }
      if (isComposingRef.current || event.isComposing) {
        return;
      }

      const inputType = event.inputType;
      const activeSel = getEffectiveSelection();
      if (inputType === "insertText" || inputType === "insertReplacementText") {
        event.preventDefault();
        const text = event.data ?? "";
        if (text.length > 0) {
          commitEdit(insertTextAtSelection(cur.safeDoc, activeSel, text));
        }
      } else if (inputType === "insertParagraph" || inputType === "insertLineBreak") {
        event.preventDefault();
        commitEdit(insertNewlineAtSelection(cur.safeDoc, activeSel));
      } else if (
        inputType === "deleteContentBackward" ||
        inputType === "deleteWordBackward"
      ) {
        event.preventDefault();
        commitEdit(deleteSelection(cur.safeDoc, activeSel, "backward"));
      } else if (
        inputType === "deleteContentForward" ||
        inputType === "deleteWordForward"
      ) {
        event.preventDefault();
        commitEdit(deleteSelection(cur.safeDoc, activeSel, "forward"));
      } else if (inputType === "historyUndo") {
        event.preventDefault();
        cur.onUndo?.();
      } else if (inputType === "historyRedo") {
        event.preventDefault();
        cur.onRedo?.();
      } else if (inputType === "insertFromPaste") {
        event.preventDefault();
        const plain = event.dataTransfer?.getData("text/plain") ?? "";
        if (plain.length > 0) {
          commitEdit(insertTextAtSelection(cur.safeDoc, activeSel, plain));
        }
      } else if (inputType.startsWith("format")) {
        // Prevent browser's uncontrolled execCommand HTML formatting tags
        event.preventDefault();
      }
    };

    root.addEventListener("beforeinput", handleBeforeInput);
    return () => {
      root.removeEventListener("beforeinput", handleBeforeInput);
    };
  }, [commitEdit, getEffectiveSelection]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) {
      return;
    }

    const isMeta = event.metaKey || event.ctrlKey;

    // Undo / Redo shortcuts work in both modes when handlers are provided
    if (isMeta && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) {
        onRedo?.();
      } else {
        onUndo?.();
      }
      return;
    }
    if (event.ctrlKey && event.key.toLowerCase() === "y") {
      event.preventDefault();
      onRedo?.();
      return;
    }

    // Select All updates canonical selection deterministically across all lines
    if (isMeta && event.key.toLowerCase() === "a") {
      event.preventDefault();
      const lastLineIdx = safeDoc.lines.length - 1;
      const lastOffset = getLineTextLength(safeDoc.lines[lastLineIdx]!);
      const allSel: RichTextSelection = {
        anchor: { line: 0, offset: 0 },
        focus: { line: lastLineIdx, offset: lastOffset },
      };
      lastEditOriginRef.current = "internal";
      pendingDomSyncRef.current = true;
      latestRef.current.clampedSelection = allSel;
      onSelectionChange(allSel);
      return;
    }

    // Format-only mode NEVER allows mutating the locked generated characters
    if (mode !== "editable") {
      if (
        event.key === "Enter" ||
        event.key === "Backspace" ||
        event.key === "Delete" ||
        (!isMeta && !event.altKey && event.key.length === 1)
      ) {
        event.preventDefault();
      }
      return;
    }

    if (isComposingRef.current || event.nativeEvent.isComposing) {
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      commitEdit(insertNewlineAtSelection(latestRef.current.safeDoc, getEffectiveSelection()));
      return;
    }

    if (event.key === "Backspace") {
      event.preventDefault();
      commitEdit(deleteSelection(latestRef.current.safeDoc, getEffectiveSelection(), "backward"));
      return;
    }

    if (event.key === "Delete") {
      event.preventDefault();
      commitEdit(deleteSelection(latestRef.current.safeDoc, getEffectiveSelection(), "forward"));
      return;
    }

    if (!isMeta && !event.altKey && event.key.length === 1) {
      event.preventDefault();
      commitEdit(
        insertTextAtSelection(latestRef.current.safeDoc, getEffectiveSelection(), event.key),
      );
    }
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (disabled || mode !== "editable") {
      return;
    }
    const plain = event.clipboardData.getData("text/plain");
    if (plain.length > 0) {
      commitEdit(insertTextAtSelection(latestRef.current.safeDoc, getEffectiveSelection(), plain));
    }
  };

  const showPlaceholder = mode === "editable" && isRichTextEmpty(safeDoc);

  return (
    <div className="relative">
      {showPlaceholder ? (
        <div
          aria-hidden="true"
          style={{
            fontFamily: HEADER_FONT_STACKS[baseStyle.fontFamily],
            textAlign: alignment,
          }}
          className="pointer-events-none absolute inset-0 text-[18px] leading-7 font-bold text-[var(--text-muted)] select-none"
        >
          {placeholder}
        </div>
      ) : null}

      <div
        ref={editorRef}
        role="textbox"
        tabIndex={disabled ? -1 : 0}
        aria-label={ariaLabel}
        aria-multiline={mode === "editable"}
        aria-readonly={mode === "format-only"}
        data-testid={testId}
        contentEditable={!disabled && mode === "editable"}
        suppressContentEditableWarning
        spellCheck={false}
        onKeyDown={handleKeyDown}
        onKeyUp={syncSelectionFromDom}
        onMouseUp={syncSelectionFromDom}
        onSelect={syncSelectionFromDom}
        onPaste={handlePaste}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={(event) => {
          isComposingRef.current = false;
          if (!disabled && mode === "editable" && event.data.length > 0) {
            commitEdit(insertTextAtSelection(safeDoc, clampedSelection, event.data));
          }
        }}
        style={{
          fontFamily: HEADER_FONT_STACKS[baseStyle.fontFamily],
          color: baseStyle.color,
          fontWeight: baseStyle.bold ? 800 : 500,
          fontStyle: baseStyle.italic ? "italic" : "normal",
          textAlign: alignment,
        }}
        className={[
          "relative min-h-[34px] w-full tracking-[-0.01em] outline-none",
          mode === "editable"
            ? "cursor-text text-[18px] leading-7"
            : "cursor-text select-text text-[13px] leading-6",
          disabled ? "opacity-60" : "",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {safeDoc.lines.map((line, lineIdx) => (
          <div
            key={lineIdx}
            data-rich-line={lineIdx}
            className="min-h-[1.35em] break-words"
          >
            {line.runs.length > 0 ? (
              line.runs.map((run, runIdx) => {
                const runColor = run.style?.color ?? baseStyle.color;
                const runBold = run.style?.bold ?? baseStyle.bold;
                const runItalic = run.style?.italic ?? baseStyle.italic;
                const runUnderline = run.style?.underline ?? Boolean(baseStyle.underline);
                const runFontFamily = run.style?.font_family ?? baseStyle.fontFamily;
                const runFontSize = run.style?.font_size;
                // Keep editor legible while visually reflecting relative run font-size overrides
                const editorRunSize =
                  runFontSize !== undefined
                    ? `${Math.max(12, Math.min(34, Math.round(runFontSize * 0.65)))}px`
                    : undefined;
                return (
                  <span
                    key={runIdx}
                    data-rich-run={runIdx}
                    style={{
                      color: runColor,
                      fontWeight: runBold ? 800 : 500,
                      fontStyle: runItalic ? "italic" : "normal",
                      textDecoration: runUnderline ? "underline" : "none",
                      fontFamily: HEADER_FONT_STACKS[runFontFamily],
                      fontSize: editorRunSize,
                    }}
                  >
                    {run.text}
                  </span>
                );
              })
            ) : (
              <br />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
