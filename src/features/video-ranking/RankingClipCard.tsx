import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { SliderBar } from "../../components/ui/SliderBar";
import {
  formatDurationSecondsUs,
  type MediaAsset,
} from "../../lib/schemas/media";
import {
  DEFAULT_PROJECT_SETTINGS,
  DEFAULT_RANKING_CLIP_PROPERTIES,
  parseRankingClipProperties,
  type CanvasBackgroundSettings,
  type RankingClip,
  type RankingClipProperties,
} from "../../lib/schemas/ranking";
import {
  clampPersistedTrimToSourceUs,
  clampSeekTargetToTrimRangeUs,
  computeEffectiveTrimRangeUs,
  formatSecondsInputUs,
  pixelOffsetToSourceUs,
  resolveAndValidateTrimBoundsUs,
  resolveLiveTrimUs,
} from "../../lib/time/trimTime";
import { useDraftRankingStore } from "../../stores/draftRankingStore";
import { useProjectStore } from "../../stores/projectStore";
import { ClipImportSection, type ClipSelectedMedia } from "./ClipImportSection";
import { ClipMonitorPlayer } from "./ClipMonitorPlayer";
import { RankingClipConfigTabs } from "./RankingClipConfigTabs";

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function buildTimelineTicks(totalUs: number): string[] {
  const safeTotal = totalUs > 0 ? totalUs : 7_000_000;
  const ticks: string[] = [];
  for (let i = 0; i < 8; i += 1) {
    const tickUs = Math.round((safeTotal * i) / 7);
    ticks.push(formatDurationSecondsUs(tickUs));
  }
  return ticks;
}

interface SlotDraftState {
  startSecText: string;
  endSecText: string;
  startEdited: boolean;
  endEdited: boolean;
  originalStartUs: number;
  originalEndUs: number;
  volumePercent: number;
  titleText: string;
  properties: RankingClipProperties;
}

function draftFromClip(
  clip: RankingClip | null,
  sourceDurationLimitUs: number | null = null,
): SlotDraftState {
  if (!clip) {
    return {
      startSecText: "0.0",
      endSecText: "0.0",
      startEdited: false,
      endEdited: false,
      originalStartUs: 0,
      originalEndUs: 0,
      volumePercent: 100,
      titleText: "",
      properties: DEFAULT_RANKING_CLIP_PROPERTIES,
    };
  }
  const safeTrim = clampPersistedTrimToSourceUs(
    clip.start_us,
    clip.end_us,
    sourceDurationLimitUs,
  );
  const clampedVolumePercent = Math.max(0, Math.min(100, Math.round(clip.volume * 100)));
  return {
    startSecText: formatSecondsInputUs(safeTrim.startUs),
    endSecText: formatSecondsInputUs(safeTrim.endUs),
    startEdited: false,
    endEdited: false,
    originalStartUs: safeTrim.startUs,
    originalEndUs: safeTrim.endUs,
    volumePercent: clampedVolumePercent,
    titleText: clip.title_text,
    properties: parseRankingClipProperties(clip.properties_json),
  };
}

interface RankingClipCardProps {
  rankNumber: number;
  /** Total ranking slot count for default Y preview calculations */
  totalSlots?: number;
  defaultExpanded?: boolean;
  /** True when this slot is the active selected slot driving the Clip Monitor */
  isSelected?: boolean;
  /** Active persisted project ID (null in project-less temporary draft mode) */
  projectId?: string | null;
  /** Ranking slot record (persisted project slot OR temporary draft slot) */
  clip?: RankingClip | null;
  /** True when editing in an unsaved project-less temporary draft session */
  isTemporarySession?: boolean;
  /** Assigned Project Media asset for this slot */
  assignedAsset?: MediaAsset | null;
  /** All assets available in the current session/project */
  projectAssets?: readonly MediaAsset[];
  /** Project-wide canvas background settings for displaying inheritance status */
  globalBackground?: CanvasBackgroundSettings;
  /** Project-wide canvas solid background hex color */
  globalBackgroundColor?: string;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  canDelete?: boolean;
  onSelect?: (clipId: string) => void;
  onMoveUp?: (clipId: string) => void;
  onMoveDown?: (clipId: string) => void;
  onDelete?: (clipId: string) => void;
  registerFlushPendingSave?: (clipId: string, flushFn: () => Promise<void>) => () => void;
}

export const RankingClipCard = memo(function RankingClipCard({
  rankNumber,
  totalSlots = 5,
  defaultExpanded = true,
  isSelected = true,
  projectId = null,
  clip = null,
  isTemporarySession = false,
  assignedAsset = null,
  projectAssets = [],
  globalBackground = DEFAULT_PROJECT_SETTINGS.canvas_background,
  globalBackgroundColor = "#2B2A2A",
  canMoveUp = false,
  canMoveDown = false,
  canDelete = false,
  onSelect,
  onMoveUp,
  onMoveDown,
  onDelete,
  registerFlushPendingSave,
}: RankingClipCardProps) {
  const isGlobalMutating = useProjectStore((s) => s.isMutating);
  const isSlotBusy = useProjectStore((s) =>
    !isTemporarySession && clip ? Boolean(s.mutatingSlotIds[clip.id]) : false,
  );
  const updateRankingSlot = useProjectStore((s) => s.updateRankingSlot);
  const patchRankingSlotLocal = useProjectStore((s) => s.patchRankingSlotLocal);
  const updateDraftSlot = useDraftRankingStore((s) => s.updateSlot);

  const [expanded, setExpanded] = useState(defaultExpanded);
  const [tempSelectedMedia, setTempSelectedMedia] = useState<ClipSelectedMedia | null>(null);
  const [detectedDurationUs, setDetectedDurationUs] = useState<number | null>(null);
  const sourceDurationLimitUs =
    assignedAsset && assignedAsset.kind !== "image"
      ? (assignedAsset.duration_us ?? detectedDurationUs)
      : null;

  const [draft, setDraft] = useState<SlotDraftState>(() =>
    draftFromClip(clip, sourceDurationLimitUs),
  );
  const [trimValidationError, setTrimValidationError] = useState<string | null>(null);
  const [playheadUs, setPlayheadUs] = useState<number>(0);

  useEffect(() => {
    setDetectedDurationUs(null);
  }, [assignedAsset?.id]);

  const seekHandlerRef = useRef<((targetUs: number) => void) | null>(null);
  const timelineTrackRef = useRef<HTMLDivElement | null>(null);
  const scrubCleanupRef = useRef<(() => void) | null>(null);
  const [isScrubbingTimeline, setIsScrubbingTimeline] = useState(false);

  const stopTimelineScrub = useCallback(() => {
    if (scrubCleanupRef.current) {
      scrubCleanupRef.current();
      scrubCleanupRef.current = null;
    }
    setIsScrubbingTimeline(false);
  }, []);

  useEffect(() => {
    return () => {
      stopTimelineScrub();
    };
  }, [stopTimelineScrub]);

  const isDirtyRef = useRef(false);
  const commitSeqRef = useRef(0);
  const debouncedCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastNonZeroVolumeRef = useRef<number>(draft.volumePercent > 0 ? draft.volumePercent : 100);

  const clearDebouncedCommit = useCallback(() => {
    if (debouncedCommitTimerRef.current !== null) {
      clearTimeout(debouncedCommitTimerRef.current);
      debouncedCommitTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearDebouncedCommit();
    };
  }, [clearDebouncedCommit]);
  const lastSlotMediaKeyRef = useRef<string>(
    clip ? `${clip.id}:${clip.media_asset_id ?? ""}` : "no-clip",
  );
  const draftRef = useRef<SlotDraftState>(draft);
  draftRef.current = draft;
  if (draft.volumePercent > 0) {
    lastNonZeroVolumeRef.current = draft.volumePercent;
  }

  // Hydrate slot draft whenever switching clips/media, receiving a persisted SQLite update,
  // or learning an authoritative source duration limit while no newer local edit is in progress.
  const clipSyncKey = clip
    ? `${clip.id}:${clip.updated_at}:${clip.media_asset_id ?? ""}:${clip.start_us}:${clip.end_us}:${clip.volume}:${clip.title_text}:${clip.properties_json}:${sourceDurationLimitUs ?? "none"}`
    : "no-clip";
  const slotMediaKey = clip ? `${clip.id}:${clip.media_asset_id ?? ""}` : "no-clip";
  useEffect(() => {
    const mediaOrSlotChanged = lastSlotMediaKeyRef.current !== slotMediaKey;
    lastSlotMediaKeyRef.current = slotMediaKey;
    if (!mediaOrSlotChanged && isDirtyRef.current) {
      return;
    }
    setDraft(draftFromClip(clip, sourceDurationLimitUs));
    setTrimValidationError(null);
    isDirtyRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clipSyncKey]);

  const isPersisted = clip !== null;

  const validateLiveDraftInputs = useCallback(
    (nextDraft: SlotDraftState) => {
      const check = resolveAndValidateTrimBoundsUs({
        startText: nextDraft.startSecText,
        endText: nextDraft.endSecText,
        originalStartUs: nextDraft.originalStartUs,
        originalEndUs: nextDraft.originalEndUs,
        startEdited: nextDraft.startEdited,
        endEdited: nextDraft.endEdited,
        sourceDurationUs: sourceDurationLimitUs,
      });
      setTrimValidationError(check.ok ? null : check.error);
    },
    [sourceDurationLimitUs],
  );

  const commitSlotState = useCallback(
    async (override?: Partial<SlotDraftState>) => {
      if (!clip) {
        return;
      }
      const next = { ...draftRef.current, ...override };
      const resolvedTrim = resolveAndValidateTrimBoundsUs({
        startText: next.startSecText,
        endText: next.endSecText,
        originalStartUs: next.originalStartUs,
        originalEndUs: next.originalEndUs,
        startEdited: next.startEdited,
        endEdited: next.endEdited,
        sourceDurationUs: sourceDurationLimitUs,
      });

      if (!resolvedTrim.ok) {
        // Surface the clear validation error AND revert the input text to the last
        // valid clamped integer-microsecond bounds so invalid values (e.g. 17.6s on a 12.8s clip)
        // never remain stuck in the input or reach persistence.
        const safeFallback = clampPersistedTrimToSourceUs(
          next.originalStartUs,
          next.originalEndUs,
          sourceDurationLimitUs,
        );
        isDirtyRef.current = false;
        setDraft((prev) => ({
          ...prev,
          startSecText: formatSecondsInputUs(safeFallback.startUs),
          endSecText: formatSecondsInputUs(safeFallback.endUs),
          startEdited: false,
          endEdited: false,
          originalStartUs: safeFallback.startUs,
          originalEndUs: safeFallback.endUs,
        }));
        setTrimValidationError(resolvedTrim.error);
        return;
      }

      setTrimValidationError(null);
      const normalizedBadgeColor = HEX_COLOR_RE.test(next.properties.number_appearance.color.trim())
        ? next.properties.number_appearance.color.trim().toUpperCase()
        : DEFAULT_RANKING_CLIP_PROPERTIES.number_appearance.color;
      const normalizedBadgeStrokeColor = HEX_COLOR_RE.test(
        next.properties.number_appearance.stroke_color.trim(),
      )
        ? next.properties.number_appearance.stroke_color.trim().toUpperCase()
        : DEFAULT_RANKING_CLIP_PROPERTIES.number_appearance.stroke_color;
      const normalizedTitleColor = HEX_COLOR_RE.test(next.properties.title_style.color.trim())
        ? next.properties.title_style.color.trim().toUpperCase()
        : DEFAULT_RANKING_CLIP_PROPERTIES.title_style.color;
      const normalizedTitleStrokeColor = HEX_COLOR_RE.test(
        next.properties.title_style.stroke_color.trim(),
      )
        ? next.properties.title_style.stroke_color.trim().toUpperCase()
        : DEFAULT_RANKING_CLIP_PROPERTIES.title_style.stroke_color;

      const sanitizedProps: RankingClipProperties = {
        ...next.properties,
        number_appearance: {
          ...next.properties.number_appearance,
          label_override:
            next.properties.number_appearance.label_override &&
            next.properties.number_appearance.label_override.trim().length > 0
              ? next.properties.number_appearance.label_override.trim()
              : null,
          color: normalizedBadgeColor,
          stroke_color: normalizedBadgeStrokeColor,
        },
        title_style: {
          ...next.properties.title_style,
          color: normalizedTitleColor,
          stroke_color: normalizedTitleStrokeColor,
        },
      };

      const clampedVolumePercent = Math.max(0, Math.min(100, Math.round(next.volumePercent)));
      const updatePayload = {
        clip_id: clip.id,
        start_us: resolvedTrim.startUs,
        end_us: resolvedTrim.endUs,
        volume: Math.max(0, Math.min(1, Number((clampedVolumePercent / 100).toFixed(2)))),
        title_text: next.titleText,
        properties: sanitizedProps,
      };

      const commitSeq = ++commitSeqRef.current;
      clearDebouncedCommit();
      isDirtyRef.current = false;

      if (isTemporarySession) {
        const updatedDraft = updateDraftSlot(updatePayload);
        if (!updatedDraft) {
          const safeFallback = clampPersistedTrimToSourceUs(
            clip.start_us,
            clip.end_us,
            sourceDurationLimitUs,
          );
          setDraft((prev) => ({
            ...prev,
            startSecText: formatSecondsInputUs(safeFallback.startUs),
            endSecText: formatSecondsInputUs(safeFallback.endUs),
            startEdited: false,
            endEdited: false,
            originalStartUs: safeFallback.startUs,
            originalEndUs: safeFallback.endUs,
          }));
          setTrimValidationError("Unable to apply trim bounds outside source media duration.");
          return;
        }
        setDraft((prev) => ({
          ...prev,
          startSecText: formatSecondsInputUs(resolvedTrim.startUs),
          endSecText: formatSecondsInputUs(resolvedTrim.endUs),
          startEdited: false,
          endEdited: false,
          originalStartUs: resolvedTrim.startUs,
          originalEndUs: resolvedTrim.endUs,
        }));
        return;
      }

      const savedClip = await updateRankingSlot(updatePayload, { silentNotice: true });
      if (commitSeqRef.current !== commitSeq) {
        return;
      }
      if (!savedClip) {
        const latestError = useProjectStore.getState().error;
        if (!isDirtyRef.current) {
          setDraft(draftFromClip(clip, sourceDurationLimitUs));
        }
        if (latestError) {
          setTrimValidationError(latestError.message);
        }
        return;
      }

      if (!isDirtyRef.current) {
        setDraft((prev) => ({
          ...prev,
          startSecText: formatSecondsInputUs(savedClip.start_us),
          endSecText: formatSecondsInputUs(savedClip.end_us),
          startEdited: false,
          endEdited: false,
          originalStartUs: savedClip.start_us,
          originalEndUs: savedClip.end_us,
        }));
      }
    },
    [
      clearDebouncedCommit,
      clip,
      isTemporarySession,
      sourceDurationLimitUs,
      updateDraftSlot,
      updateRankingSlot,
    ],
  );

  const scheduleDebouncedCommit = useCallback(() => {
    clearDebouncedCommit();
    debouncedCommitTimerRef.current = setTimeout(() => {
      debouncedCommitTimerRef.current = null;
      if (isDirtyRef.current) {
        void commitSlotState();
      }
    }, 350);
  }, [clearDebouncedCommit, commitSlotState]);

  const flushDebouncedLabelEdit = useCallback(() => {
    if (debouncedCommitTimerRef.current !== null) {
      clearDebouncedCommit();
      if (isDirtyRef.current) {
        void commitSlotState();
      }
    }
  }, [clearDebouncedCommit, commitSlotState]);

  const syncLivePreview = useCallback(
    (patch: { titleText?: string; properties?: RankingClipProperties }) => {
      if (!clip) {
        return;
      }
      if (isTemporarySession) {
        updateDraftSlot({
          clip_id: clip.id,
          ...(patch.titleText !== undefined ? { title_text: patch.titleText } : {}),
          ...(patch.properties !== undefined ? { properties: patch.properties } : {}),
        });
        return;
      }
      patchRankingSlotLocal(clip.id, {
        ...(patch.titleText !== undefined ? { title_text: patch.titleText } : {}),
        ...(patch.properties !== undefined ? { properties: patch.properties } : {}),
      });
    },
    [clip, isTemporarySession, patchRankingSlotLocal, updateDraftSlot],
  );

  const clipIdForCallbacks = clip?.id ?? "";

  const handleSelectSlot = useCallback(() => {
    onSelect?.(clipIdForCallbacks);
  }, [clipIdForCallbacks, onSelect]);

  const handleTabPropertiesChange = useCallback(
    (nextProps: RankingClipProperties) => {
      isDirtyRef.current = true;
      setDraft((prev) => ({ ...prev, properties: nextProps }));
      syncLivePreview({ properties: nextProps });
    },
    [syncLivePreview],
  );

  const handleTabClipLabelEdit = useCallback(
    (
      nextTitleText: string,
      nextProps: RankingClipProperties,
      commitMode: "debounced" | "immediate",
    ) => {
      isDirtyRef.current = true;
      setDraft((prev) => ({
        ...prev,
        titleText: nextTitleText,
        properties: nextProps,
      }));
      syncLivePreview({ titleText: nextTitleText, properties: nextProps });
      if (commitMode === "immediate") {
        void commitSlotState({ titleText: nextTitleText, properties: nextProps });
      } else if (!isTemporarySession) {
        scheduleDebouncedCommit();
      } else {
        isDirtyRef.current = false;
      }
    },
    [commitSlotState, isTemporarySession, scheduleDebouncedCommit, syncLivePreview],
  );

  const handleTabCommit = useCallback(
    (override?: { titleText?: string; properties?: RankingClipProperties }) => {
      void commitSlotState(override);
    },
    [commitSlotState],
  );

  // Register flush hook so clicking "Save as Draft" commits any unblurred or debounced slot edits first
  useEffect(() => {
    if (!clip || !registerFlushPendingSave) {
      return;
    }
    return registerFlushPendingSave(clip.id, async () => {
      clearDebouncedCommit();
      if (isDirtyRef.current) {
        await commitSlotState();
      }
    });
  }, [clearDebouncedCommit, clip, commitSlotState, registerFlushPendingSave]);

  const { startUs: parsedStartUs, endUs: parsedEndUs } = resolveLiveTrimUs({
    startText: draft.startSecText,
    endText: draft.endSecText,
    originalStartUs: draft.originalStartUs,
    originalEndUs: draft.originalEndUs,
    startEdited: draft.startEdited,
    endEdited: draft.endEdited,
    sourceDurationUs: sourceDurationLimitUs,
  });

  const sourceTotalUs = isPersisted
    ? assignedAsset
      ? assignedAsset.kind === "image"
        ? Math.max(parsedEndUs, 3_000_000)
        : (assignedAsset.duration_us ?? Math.max(parsedEndUs, 1_000_000))
      : 7_000_000
    : (tempSelectedMedia?.duration_us ?? 7_000_000);

  const { trimStartUs, trimEndUs } = computeEffectiveTrimRangeUs(
    parsedStartUs,
    parsedEndUs,
    sourceTotalUs,
  );
  const clampedPlayheadUs = clampSeekTargetToTrimRangeUs(playheadUs, trimStartUs, trimEndUs);

  const timelineTicks = useMemo(() => buildTimelineTicks(sourceTotalUs), [sourceTotalUs]);
  const startPercent =
    isPersisted && assignedAsset && sourceTotalUs > 0
      ? Math.max(0, Math.min(100, (trimStartUs / sourceTotalUs) * 100))
      : 0;
  const endPercent =
    isPersisted && assignedAsset && sourceTotalUs > 0
      ? Math.max(startPercent, Math.min(100, (trimEndUs / sourceTotalUs) * 100))
      : 100;
  const playheadPercent =
    isPersisted && assignedAsset && sourceTotalUs > 0
      ? Math.max(0, Math.min(100, (clampedPlayheadUs / sourceTotalUs) * 100))
      : 0;

  const endAtDisplay = isPersisted
    ? formatDurationSecondsUs(parsedEndUs)
    : tempSelectedMedia?.duration_us !== null && tempSelectedMedia?.duration_us !== undefined
      ? formatDurationSecondsUs(tempSelectedMedia.duration_us)
      : "0.0s";

  const isSlotMuted = isPersisted && (draft.properties.is_muted || draft.volumePercent === 0);
  const displayedVolumePercent = isPersisted ? (isSlotMuted ? 0 : draft.volumePercent) : 100;

  const handleToggleSlotMute = useCallback(() => {
    if (!isPersisted) {
      return;
    }
    const current = draftRef.current;
    const currentlyMuted = current.properties.is_muted || current.volumePercent === 0;
    if (currentlyMuted) {
      const restoredPercent =
        current.volumePercent > 0
          ? Math.min(100, current.volumePercent)
          : lastNonZeroVolumeRef.current > 0
            ? Math.min(100, lastNonZeroVolumeRef.current)
            : 100;
      lastNonZeroVolumeRef.current = restoredPercent;
      const nextProps: RankingClipProperties = {
        ...current.properties,
        is_muted: false,
      };
      isDirtyRef.current = true;
      setDraft((prev) => ({
        ...prev,
        volumePercent: restoredPercent,
        properties: nextProps,
      }));
      void commitSlotState({ volumePercent: restoredPercent, properties: nextProps });
      return;
    }

    if (current.volumePercent > 0) {
      lastNonZeroVolumeRef.current = Math.min(100, current.volumePercent);
    }
    const nextProps: RankingClipProperties = {
      ...current.properties,
      is_muted: true,
    };
    isDirtyRef.current = true;
    setDraft((prev) => ({
      ...prev,
      properties: nextProps,
    }));
    void commitSlotState({ properties: nextProps });
  }, [commitSlotState, isPersisted]);

  const headerControlsDisabled = !isPersisted || isGlobalMutating || isSlotBusy;

  const seekTimelineAtClientX = useCallback(
    (clientX: number) => {
      const trackEl = timelineTrackRef.current;
      if (!trackEl || !assignedAsset || sourceTotalUs <= 0) {
        return;
      }
      const rect = trackEl.getBoundingClientRect();
      if (rect.width <= 0) {
        return;
      }
      const rawSourceUs = pixelOffsetToSourceUs(clientX, rect.left, rect.width, sourceTotalUs);
      const clampedUs = clampSeekTargetToTrimRangeUs(rawSourceUs, trimStartUs, trimEndUs);
      setPlayheadUs(clampedUs);
      seekHandlerRef.current?.(clampedUs);
    },
    [assignedAsset, sourceTotalUs, trimEndUs, trimStartUs],
  );

  const handleTimelinePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !assignedAsset || sourceTotalUs <= 0) {
      return;
    }
    if (!isSelected) {
      handleSelectSlot();
      return;
    }

    event.preventDefault();
    stopTimelineScrub();
    setIsScrubbingTimeline(true);
    seekTimelineAtClientX(event.clientX);

    const handlePointerMove = (moveEvent: PointerEvent) => {
      moveEvent.preventDefault();
      seekTimelineAtClientX(moveEvent.clientX);
    };

    const handlePointerEnd = () => {
      stopTimelineScrub();
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("pointercancel", handlePointerEnd);

    scrubCleanupRef.current = () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("pointercancel", handlePointerEnd);
    };
  };

  const handleTimelineKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!isPersisted || !assignedAsset || !isSelected || sourceTotalUs <= 0) {
      return;
    }
    const stepUs = event.shiftKey ? 1_000_000 : 100_000;
    let nextUs: number | null = null;
    if (event.key === "ArrowLeft") {
      nextUs = clampedPlayheadUs - stepUs;
    } else if (event.key === "ArrowRight") {
      nextUs = clampedPlayheadUs + stepUs;
    } else if (event.key === "Home") {
      nextUs = trimStartUs;
    } else if (event.key === "End") {
      nextUs = trimEndUs;
    }
    if (nextUs === null) {
      return;
    }
    event.preventDefault();
    const clampedUs = clampSeekTargetToTrimRangeUs(nextUs, trimStartUs, trimEndUs);
    setPlayheadUs(clampedUs);
    seekHandlerRef.current?.(clampedUs);
  };

  return (
    <article
      aria-label={`Video Rank ${rankNumber}`}
      className={[
        "rounded-[12px] border bg-[var(--bg-panel)] transition-colors",
        isSelected && expanded
          ? "border-[var(--accent-primary-border)]"
          : "border-[var(--border-subtle)]",
      ].join(" ")}
    >
      {/* Card Header matching Screenshots 2 & 4 */}
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <button
          type="button"
          onClick={() => {
            const next = !expanded;
            setExpanded(next);
            if (next) {
              handleSelectSlot();
            }
          }}
          aria-expanded={expanded}
          className="flex min-w-0 cursor-pointer items-center gap-2 rounded-[6px] py-0.5 pr-2 text-left text-[12.5px] font-semibold text-[var(--text-primary)] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
        >
          {expanded ? (
            <ChevronUp
              className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
              strokeWidth={1.7}
              aria-hidden="true"
            />
          ) : (
            <ChevronDown
              className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
              strokeWidth={1.7}
              aria-hidden="true"
            />
          )}
          <span className="shrink-0">Video Rank {rankNumber}</span>
          {!expanded && assignedAsset ? (
            <span className="truncate text-[11px] font-normal text-[var(--text-secondary)]">
              · {assignedAsset.display_name}
            </span>
          ) : null}
          {!expanded && assignedAsset?.is_missing ? (
            <Badge tone="ranking">Missing File</Badge>
          ) : null}
        </button>

        <div className="flex shrink-0 items-center gap-1 text-[var(--text-muted)]">
          <button
            type="button"
            disabled={headerControlsDisabled || !canDelete}
            onClick={() => onDelete?.(clipIdForCallbacks)}
            title={
              !isPersisted
                ? "Open a project to manage ranking slots"
                : !canDelete
                  ? "At least 1 ranking slot is required"
                  : `Delete Video Rank ${rankNumber}`
            }
            aria-label={`Delete Video Rank ${rankNumber}`}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--status-danger)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.65} aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={headerControlsDisabled || !canMoveUp}
            onClick={() => onMoveUp?.(clipIdForCallbacks)}
            title={`Move Video Rank ${rankNumber} up`}
            aria-label={`Move Video Rank ${rankNumber} up`}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <ArrowUp className="h-3.5 w-3.5" strokeWidth={1.65} aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={headerControlsDisabled || !canMoveDown}
            onClick={() => onMoveDown?.(clipIdForCallbacks)}
            title={`Move Video Rank ${rankNumber} down`}
            aria-label={`Move Video Rank ${rankNumber} down`}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.65} aria-hidden="true" />
          </button>
        </div>
      </div>

      {expanded ? (
        <div className="space-y-4 border-t border-[var(--border-subtle)] px-4 pt-4 pb-4">
          {/* Dual Media Import Section: URL Import + Choose from Project Media + Browse Files */}
          <ClipImportSection
            rankNumber={rankNumber}
            clipId={clip?.id ?? null}
            isTemporarySession={isTemporarySession}
            assignedAsset={assignedAsset}
            projectAssets={projectAssets}
            selectedMedia={tempSelectedMedia}
            onMediaSelected={setTempSelectedMedia}
          />

          {/* Centered Compact Clip Monitor matching Screenshot 5 */}
          <ClipMonitorPlayer
            rankNumber={rankNumber}
            clipId={clip?.id ?? null}
            isSelected={isSelected}
            isTemporarySession={isTemporarySession}
            projectId={projectId}
            assignedAsset={isPersisted ? assignedAsset : null}
            fallbackSelectedMedia={!isPersisted ? tempSelectedMedia : null}
            startUs={parsedStartUs}
            endUs={parsedEndUs}
            volumePercent={displayedVolumePercent}
            isMuted={isSlotMuted}
            onToggleMute={handleToggleSlotMute}
            {...(onSelect ? { onSelectSlot: handleSelectSlot } : {})}
            onPlayheadChange={setPlayheadUs}
            onSourceDurationDetected={setDetectedDurationUs}
            seekHandlerRef={seekHandlerRef}
          />

          {/* Start at / End at + Volume controls row matching Screenshot 5 */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-2 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px]">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-[var(--status-success)]"
                />
                <label
                  htmlFor={`rank-${rankNumber}-start`}
                  className="text-[var(--text-secondary)]"
                >
                  Start at
                </label>
                {isPersisted ? (
                  <div className="inline-flex items-center gap-0.5">
                    <input
                      id={`rank-${rankNumber}-start`}
                      type="number"
                      min={0}
                      max={
                        sourceDurationLimitUs !== null
                          ? formatSecondsInputUs(sourceDurationLimitUs)
                          : undefined
                      }
                      step={0.1}
                      aria-label={`Video Rank ${rankNumber} Start at seconds`}
                      value={draft.startSecText}
                      onChange={(event) => {
                        isDirtyRef.current = true;
                        const nextDraft: SlotDraftState = {
                          ...draftRef.current,
                          startSecText: event.target.value,
                          startEdited: true,
                        };
                        setDraft(nextDraft);
                        validateLiveDraftInputs(nextDraft);
                      }}
                      onBlur={() => void commitSlotState()}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          void commitSlotState();
                        }
                      }}
                      className="font-mono-code w-12 rounded bg-transparent text-right font-semibold text-[var(--text-primary)] focus:bg-[var(--bg-panel)] focus:outline-1 focus:outline-[var(--border-focus)]"
                    />
                    <span className="font-mono-code text-[var(--text-muted)]">s</span>
                  </div>
                ) : (
                  <span className="font-mono-code font-semibold text-[var(--text-primary)]">
                    0.0s
                  </span>
                )}
              </div>

              <div className="inline-flex items-center gap-2 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px]">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-[var(--status-danger)]"
                />
                <label
                  htmlFor={`rank-${rankNumber}-end`}
                  className="text-[var(--text-secondary)]"
                >
                  End at
                </label>
                {isPersisted ? (
                  <div className="inline-flex items-center gap-0.5">
                    <input
                      id={`rank-${rankNumber}-end`}
                      type="number"
                      min={0}
                      max={
                        sourceDurationLimitUs !== null
                          ? formatSecondsInputUs(sourceDurationLimitUs)
                          : undefined
                      }
                      step={0.1}
                      aria-label={`Video Rank ${rankNumber} End at seconds`}
                      value={draft.endSecText}
                      onChange={(event) => {
                        isDirtyRef.current = true;
                        const nextDraft: SlotDraftState = {
                          ...draftRef.current,
                          endSecText: event.target.value,
                          endEdited: true,
                        };
                        setDraft(nextDraft);
                        validateLiveDraftInputs(nextDraft);
                      }}
                      onBlur={() => void commitSlotState()}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          void commitSlotState();
                        }
                      }}
                      className="font-mono-code w-12 rounded bg-transparent text-right font-semibold text-[var(--text-primary)] focus:bg-[var(--bg-panel)] focus:outline-1 focus:outline-[var(--border-focus)]"
                    />
                    <span className="font-mono-code text-[var(--text-muted)]">s</span>
                  </div>
                ) : (
                  <span className="font-mono-code font-semibold text-[var(--text-primary)]">
                    {endAtDisplay}
                  </span>
                )}
              </div>
            </div>

            <div className="flex min-w-[215px] items-center gap-2 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px]">
              <button
                type="button"
                disabled={!isPersisted}
                aria-label={
                  isSlotMuted
                    ? `Unmute Video Rank ${rankNumber} volume`
                    : `Mute Video Rank ${rankNumber} volume`
                }
                aria-pressed={isSlotMuted}
                title={isSlotMuted ? "Unmute clip audio" : "Mute clip audio"}
                onClick={handleToggleSlotMute}
                className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isSlotMuted ? (
                  <VolumeX
                    className="h-3.5 w-3.5 text-[var(--status-danger)]"
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" strokeWidth={1.65} aria-hidden="true" />
                )}
              </button>
              <span className="shrink-0 text-[var(--text-secondary)]">Volume</span>
              <div className="w-24">
                {isPersisted ? (
                  <SliderBar
                    ariaLabel={`Video Rank ${rankNumber} volume`}
                    min={0}
                    max={100}
                    step={1}
                    value={displayedVolumePercent}
                    onChange={(val) => {
                      const clamped = Math.max(0, Math.min(100, Math.round(val)));
                      isDirtyRef.current = true;
                      if (clamped === 0) {
                        setDraft((prev) => ({
                          ...prev,
                          volumePercent: 0,
                          properties: { ...prev.properties, is_muted: true },
                        }));
                        return;
                      }
                      lastNonZeroVolumeRef.current = clamped;
                      setDraft((prev) => ({
                        ...prev,
                        volumePercent: clamped,
                        properties: { ...prev.properties, is_muted: false },
                      }));
                    }}
                    onCommit={(val) => {
                      const clamped = Math.max(0, Math.min(100, Math.round(val)));
                      if (clamped === 0) {
                        const nextProps: RankingClipProperties = {
                          ...draftRef.current.properties,
                          is_muted: true,
                        };
                        setDraft((prev) => ({
                          ...prev,
                          volumePercent: 0,
                          properties: nextProps,
                        }));
                        void commitSlotState({ volumePercent: 0, properties: nextProps });
                        return;
                      }
                      lastNonZeroVolumeRef.current = clamped;
                      const nextProps: RankingClipProperties = {
                        ...draftRef.current.properties,
                        is_muted: false,
                      };
                      setDraft((prev) => ({
                        ...prev,
                        volumePercent: clamped,
                        properties: nextProps,
                      }));
                      void commitSlotState({ volumePercent: clamped, properties: nextProps });
                    }}
                  />
                ) : (
                  <SliderBar percent={100} ariaLabel={`Clip ${rankNumber} volume (placeholder)`} />
                )}
              </div>
              <span className="font-mono-code w-9 text-right text-[10.5px] text-[var(--text-secondary)]">
                {`${displayedVolumePercent}%`}
              </span>
            </div>
          </div>

          {trimValidationError ? (
            <p
              role="alert"
              className="rounded-[7px] border border-[var(--status-danger)]/40 bg-[var(--status-danger)]/10 px-3 py-1.5 text-[11px] text-[var(--text-primary)]"
            >
              {trimValidationError}
            </p>
          ) : null}

          {/* Trimming Timeline Strip matching Screenshot 5 */}
          <div
            aria-label={`Video Rank ${rankNumber} trimming timeline`}
            className="relative h-[74px] overflow-hidden rounded-[8px] border border-[var(--border-subtle)] bg-[#05070d]"
          >
            <div className="flex h-6 items-start justify-between border-b border-white/5 px-3 pt-1">
              {timelineTicks.map((tick, idx) => (
                <div key={`${tick}-${idx}`} className="flex flex-col items-center">
                  <span className="h-1.5 w-px bg-white/15" aria-hidden="true" />
                  <span className="font-mono-code mt-0.5 text-[9.5px] text-[var(--text-muted)]">
                    {tick}
                  </span>
                </div>
              ))}
            </div>

            <div
              ref={timelineTrackRef}
              role="slider"
              tabIndex={isPersisted && assignedAsset && isSelected ? 0 : -1}
              aria-label={`Video Rank ${rankNumber} timeline scrubber`}
              aria-valuemin={trimStartUs}
              aria-valuemax={trimEndUs}
              aria-valuenow={clampedPlayheadUs}
              aria-valuetext={formatDurationSecondsUs(clampedPlayheadUs)}
              onPointerDown={handleTimelinePointerDown}
              onKeyDown={handleTimelineKeyDown}
              onDragStart={(event) => event.preventDefault()}
              className={[
                "relative mx-3 h-[48px] select-none touch-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--border-focus)]",
                isPersisted && assignedAsset
                  ? isScrubbingTimeline
                    ? "cursor-grabbing"
                    : "cursor-pointer"
                  : "",
              ].join(" ")}
            >
              {isPersisted && assignedAsset ? (
                <div
                  data-testid={`timeline-selected-range-${rankNumber}`}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 bottom-1 rounded-[4px] bg-[var(--accent-primary)]/18"
                  style={{
                    left: `${startPercent}%`,
                    width: `${Math.max(1, endPercent - startPercent)}%`,
                  }}
                />
              ) : null}

              {isPersisted && assignedAsset && isSelected ? (
                <div
                  data-testid={`timeline-playhead-${rankNumber}`}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 bottom-0 z-10 w-[2px] -translate-x-1/2 bg-[var(--playhead-color)]"
                  style={{ left: `${playheadPercent}%` }}
                />
              ) : null}

              <div
                data-testid={`timeline-trim-in-${rankNumber}`}
                className="pointer-events-none absolute top-0 bottom-0 flex -translate-x-1/2 flex-col items-center"
                style={{ left: `${startPercent}%` }}
              >
                <span className="font-mono-code rounded-[3px] bg-[var(--trim-start-color)] px-1 py-0.5 text-[8.5px] leading-none font-bold text-[#090a0d]">
                  IN
                </span>
                <span className="w-[2px] flex-1 bg-[var(--trim-start-color)]" />
              </div>

              <div
                data-testid={`timeline-trim-out-${rankNumber}`}
                className="pointer-events-none absolute top-0 bottom-0 flex -translate-x-1/2 flex-col items-center"
                style={{ left: `${endPercent}%` }}
              >
                <span className="h-0 w-0 border-x-[4px] border-t-[6px] border-x-transparent border-t-[var(--trim-end-color)]" />
                <span className="w-[2px] flex-1 bg-[var(--trim-end-color)]" />
              </div>
            </div>
          </div>

          {/* Sound Effect Cue Chip matching Screenshot 5 */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)]">
              <span>No SFX attached</span>
              <span className="font-mono-code text-[10px] text-[var(--text-muted)]">0.0s</span>
            </span>
          </div>

          {/* 7 Horizontal Clip Configuration Tabs */}
          <RankingClipConfigTabs
            rankNumber={rankNumber}
            totalSlots={totalSlots}
            isPersisted={isPersisted}
            titleText={draft.titleText}
            properties={draft.properties}
            globalBackground={globalBackground}
            globalBackgroundColor={globalBackgroundColor}
            onPropertiesChange={handleTabPropertiesChange}
            onClipLabelEdit={handleTabClipLabelEdit}
            onFlushLabelEdit={flushDebouncedLabelEdit}
            onCommit={handleTabCommit}
          />
        </div>
      ) : null}
    </article>
  );
});
