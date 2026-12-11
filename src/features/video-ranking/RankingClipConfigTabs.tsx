import { useState } from "react";
import { SliderBar } from "../../components/ui/SliderBar";
import {
  ENTER_ANIMATION_PRESETS,
  TRANSITION_KIND_PRESETS,
  type ClipPositionOffsets,
  type RankingClipProperties,
} from "../../lib/schemas/ranking";

type ClipConfigTabId =
  | "video-title"
  | "number-appearance"
  | "size-position"
  | "voiceover"
  | "animation-transition"
  | "sound-effect";

const CLIP_CONFIG_TABS: readonly { id: ClipConfigTabId; label: string }[] = [
  { id: "video-title", label: "Video Title" },
  { id: "number-appearance", label: "Number Appearance" },
  { id: "size-position", label: "Size & Position" },
  { id: "voiceover", label: "Voiceover" },
  { id: "animation-transition", label: "Animation & Transition" },
  { id: "sound-effect", label: "Sound Effect" },
];

const POSITION_EDGES: readonly { key: keyof ClipPositionOffsets; label: string }[] = [
  { key: "top", label: "Top" },
  { key: "right", label: "Right" },
  { key: "left", label: "Left" },
  { key: "bottom", label: "Bottom" },
];

const BADGE_COLOR_SWATCHES = ["#F59E0B", "#EF4444", "#3B82F6", "#10B981", "#FFFFFF"] as const;
const TITLE_COLOR_SWATCHES = ["#FFFFFF", "#EF4444", "#F59E0B", "#60A5FA", "#34D399"] as const;

function formatPresetLabel(raw: string): string {
  return raw
    .split("_")
    .map((part) => (part.length > 0 ? part[0]!.toUpperCase() + part.slice(1) : part))
    .join(" ");
}

interface RankingClipConfigTabsProps {
  rankNumber: number;
  isPersisted: boolean;
  titleText: string;
  properties: RankingClipProperties;
  onTitleChange: (nextTitle: string) => void;
  onPropertiesChange: (nextProps: RankingClipProperties) => void;
  onCommit: (override?: { titleText?: string; properties?: RankingClipProperties }) => void;
}

export function RankingClipConfigTabs({
  rankNumber,
  isPersisted,
  titleText,
  properties,
  onTitleChange,
  onPropertiesChange,
  onCommit,
}: RankingClipConfigTabsProps) {
  const [activeTab, setActiveTab] = useState<ClipConfigTabId>("size-position");

  const updateAndCommitProps = (nextProps: RankingClipProperties) => {
    onPropertiesChange(nextProps);
    onCommit({ properties: nextProps });
  };

  return (
    <div>
      <div
        role="tablist"
        aria-label={`Video Rank ${rankNumber} settings tabs`}
        className="flex items-center gap-4 overflow-x-auto border-b border-[var(--border-subtle)]"
      >
        {CLIP_CONFIG_TABS.map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.id)}
              className={[
                "relative shrink-0 cursor-pointer pb-2.5 text-[11.5px] font-medium whitespace-nowrap transition-colors duration-150",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]",
                isSelected
                  ? "text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
              ].join(" ")}
            >
              {tab.label}
              {isSelected ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[var(--accent-primary-bright)]"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Active Tab Panel Content */}
      <div role="tabpanel" className="pt-3.5">
        {activeTab === "size-position" ? (
          <div>
            <span className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
              Video Position
            </span>
            <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {POSITION_EDGES.map(({ key, label }) => {
                const val = properties.position[key];
                return (
                  <div
                    key={key}
                    className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5"
                  >
                    <div className="mb-2 flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[var(--text-primary)]">{label}</span>
                      <span className="font-mono-code text-[var(--text-secondary)]">{val}</span>
                    </div>
                    {isPersisted ? (
                      <SliderBar
                        ariaLabel={`Video Rank ${rankNumber} ${label} position`}
                        min={-100}
                        max={100}
                        step={1}
                        value={val}
                        onChange={(nextVal) =>
                          onPropertiesChange({
                            ...properties,
                            position: { ...properties.position, [key]: Math.round(nextVal) },
                          })
                        }
                        onCommit={(nextVal) =>
                          updateAndCommitProps({
                            ...properties,
                            position: { ...properties.position, [key]: Math.round(nextVal) },
                          })
                        }
                      />
                    ) : (
                      <SliderBar
                        percent={50}
                        ariaLabel={`${label} video position offset (placeholder)`}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {activeTab === "video-title" ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
              <label
                htmlFor={`rank-${rankNumber}-clip-title`}
                className="block text-[11px] font-medium text-[var(--text-secondary)]"
              >
                Clip Title Overlay
              </label>
              <input
                id={`rank-${rankNumber}-clip-title`}
                type="text"
                maxLength={200}
                disabled={!isPersisted}
                value={titleText}
                placeholder={
                  isPersisted ? "Enter clip title..." : "Open a project to edit clip title"
                }
                onChange={(event) => onTitleChange(event.target.value)}
                onBlur={() => onCommit()}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    onCommit();
                  }
                }}
                className="mt-1.5 w-full rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none disabled:opacity-60"
              />
            </div>

            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Text Styling
              </span>
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {TITLE_COLOR_SWATCHES.map((hex) => {
                    const active = properties.title_style.color.toUpperCase() === hex;
                    return (
                      <button
                        key={hex}
                        type="button"
                        disabled={!isPersisted}
                        aria-label={`Set Video Rank ${rankNumber} title color ${hex}`}
                        aria-pressed={active}
                        onClick={() =>
                          updateAndCommitProps({
                            ...properties,
                            title_style: { ...properties.title_style, color: hex },
                          })
                        }
                        style={{ backgroundColor: hex }}
                        className={[
                          "h-5 w-5 cursor-pointer rounded-full border transition-transform disabled:opacity-50",
                          active
                            ? "scale-110 border-white ring-2 ring-[var(--accent-primary-bright)]"
                            : "border-white/25",
                        ].join(" ")}
                      />
                    );
                  })}
                </div>

                <div className="flex items-center gap-1.5 text-[11px]">
                  <label
                    htmlFor={`rank-${rankNumber}-title-size`}
                    className="text-[var(--text-muted)]"
                  >
                    Size
                  </label>
                  <input
                    id={`rank-${rankNumber}-title-size`}
                    type="number"
                    min={12}
                    max={96}
                    disabled={!isPersisted}
                    value={properties.title_style.font_size}
                    onChange={(event) => {
                      const parsed = Number(event.target.value);
                      if (!Number.isFinite(parsed)) {
                        return;
                      }
                      const clamped = Math.max(12, Math.min(96, Math.round(parsed)));
                      onPropertiesChange({
                        ...properties,
                        title_style: { ...properties.title_style, font_size: clamped },
                      });
                    }}
                    onBlur={() => onCommit()}
                    className="font-mono-code w-14 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 py-1 text-right text-[11.5px] text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none disabled:opacity-60"
                  />
                  <span className="font-mono-code text-[10px] text-[var(--text-muted)]">px</span>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {activeTab === "number-appearance" ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
              <label
                htmlFor={`rank-${rankNumber}-label-override`}
                className="block text-[11px] font-medium text-[var(--text-secondary)]"
              >
                Rank Label
              </label>
              <input
                id={`rank-${rankNumber}-label-override`}
                type="text"
                maxLength={32}
                disabled={!isPersisted}
                value={properties.number_appearance.label_override ?? ""}
                placeholder={`${rankNumber}.`}
                onChange={(event) => {
                  const val = event.target.value;
                  onPropertiesChange({
                    ...properties,
                    number_appearance: {
                      ...properties.number_appearance,
                      label_override: val.length > 0 ? val : null,
                    },
                  });
                }}
                onBlur={() => onCommit()}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    onCommit();
                  }
                }}
                className="font-mono-code mt-1.5 w-full rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1 text-[12px] font-bold text-[var(--track-ranking)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none disabled:opacity-60"
              />
            </div>

            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Badge Color
              </span>
              <div className="mt-2 flex items-center gap-1.5">
                {BADGE_COLOR_SWATCHES.map((hex) => {
                  const active = properties.number_appearance.color.toUpperCase() === hex;
                  return (
                    <button
                      key={hex}
                      type="button"
                      disabled={!isPersisted}
                      aria-label={`Set Video Rank ${rankNumber} badge color ${hex}`}
                      aria-pressed={active}
                      onClick={() =>
                        updateAndCommitProps({
                          ...properties,
                          number_appearance: { ...properties.number_appearance, color: hex },
                        })
                      }
                      style={{ backgroundColor: hex }}
                      className={[
                        "h-5 w-5 cursor-pointer rounded-full border transition-transform disabled:opacity-50",
                        active
                          ? "scale-110 border-white ring-2 ring-[var(--accent-primary-bright)]"
                          : "border-white/25",
                      ].join(" ")}
                    />
                  );
                })}
              </div>
            </div>

            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="font-medium text-[var(--text-secondary)]">Badge Size</span>
                <span className="font-mono-code text-[var(--text-secondary)]">
                  {properties.number_appearance.size_percent}%
                </span>
              </div>
              {isPersisted ? (
                <SliderBar
                  ariaLabel={`Video Rank ${rankNumber} badge size`}
                  min={25}
                  max={200}
                  step={5}
                  value={properties.number_appearance.size_percent}
                  onChange={(val) =>
                    onPropertiesChange({
                      ...properties,
                      number_appearance: {
                        ...properties.number_appearance,
                        size_percent: Math.round(val),
                      },
                    })
                  }
                  onCommit={(val) =>
                    updateAndCommitProps({
                      ...properties,
                      number_appearance: {
                        ...properties.number_appearance,
                        size_percent: Math.round(val),
                      },
                    })
                  }
                />
              ) : (
                <SliderBar percent={50} ariaLabel="Rank badge size (placeholder)" />
              )}
            </div>
          </div>
        ) : null}

        {activeTab === "voiceover" ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-2.5">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Local Voiceover Track
              </span>
              <span className="mt-1 block text-[11.5px] text-[var(--text-muted)]">
                Attach local WAV/MP3 narration (planned)
              </span>
            </div>
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="font-medium text-[var(--text-secondary)]">Voiceover Volume</span>
                <span className="font-mono-code text-[var(--text-secondary)]">
                  {Math.round(properties.voiceover_volume * 100)}%
                </span>
              </div>
              {isPersisted ? (
                <SliderBar
                  ariaLabel={`Video Rank ${rankNumber} voiceover volume`}
                  min={0}
                  max={200}
                  step={5}
                  value={Math.round(properties.voiceover_volume * 100)}
                  onChange={(val) =>
                    onPropertiesChange({
                      ...properties,
                      voiceover_volume: Number((val / 100).toFixed(2)),
                    })
                  }
                  onCommit={(val) =>
                    updateAndCommitProps({
                      ...properties,
                      voiceover_volume: Number((val / 100).toFixed(2)),
                    })
                  }
                />
              ) : (
                <SliderBar percent={100} ariaLabel="Voiceover volume (placeholder)" />
              )}
            </div>
          </div>
        ) : null}

        {activeTab === "animation-transition" ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
              <label
                htmlFor={`rank-${rankNumber}-enter-animation`}
                className="block text-[11px] font-medium text-[var(--text-secondary)]"
              >
                Entrance Animation
              </label>
              <select
                id={`rank-${rankNumber}-enter-animation`}
                disabled={!isPersisted}
                value={properties.animation_transition.enter_animation}
                onChange={(event) => {
                  const preset = event.target
                    .value as RankingClipProperties["animation_transition"]["enter_animation"];
                  updateAndCommitProps({
                    ...properties,
                    animation_transition: {
                      ...properties.animation_transition,
                      enter_animation: preset,
                    },
                  });
                }}
                className="mt-1.5 w-full rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none disabled:opacity-60"
              >
                {ENTER_ANIMATION_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {formatPresetLabel(preset)}
                  </option>
                ))}
              </select>
            </div>
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
              <label
                htmlFor={`rank-${rankNumber}-transition-kind`}
                className="block text-[11px] font-medium text-[var(--text-secondary)]"
              >
                Clip Transition
              </label>
              <select
                id={`rank-${rankNumber}-transition-kind`}
                disabled={!isPersisted}
                value={properties.animation_transition.transition_kind}
                onChange={(event) => {
                  const preset = event.target
                    .value as RankingClipProperties["animation_transition"]["transition_kind"];
                  updateAndCommitProps({
                    ...properties,
                    animation_transition: {
                      ...properties.animation_transition,
                      transition_kind: preset,
                    },
                  });
                }}
                className="mt-1.5 w-full rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none disabled:opacity-60"
              >
                {TRANSITION_KIND_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {formatPresetLabel(preset)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}

        {activeTab === "sound-effect" ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-2.5">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Local SFX File
              </span>
              <span className="mt-1 block text-[11.5px] text-[var(--text-muted)]">
                Select whoosh or impact SFX (planned)
              </span>
            </div>
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Trigger Offset
              </span>
              <span className="font-mono-code mt-1 block text-[12px] text-[var(--text-muted)]">
                0.0s
              </span>
            </div>
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="font-medium text-[var(--text-secondary)]">SFX Gain</span>
                <span className="font-mono-code text-[var(--text-secondary)]">
                  {Math.round(properties.sfx_gain * 100)}%
                </span>
              </div>
              {isPersisted ? (
                <SliderBar
                  ariaLabel={`Video Rank ${rankNumber} SFX gain`}
                  min={0}
                  max={200}
                  step={5}
                  value={Math.round(properties.sfx_gain * 100)}
                  onChange={(val) =>
                    onPropertiesChange({
                      ...properties,
                      sfx_gain: Number((val / 100).toFixed(2)),
                    })
                  }
                  onCommit={(val) =>
                    updateAndCommitProps({
                      ...properties,
                      sfx_gain: Number((val / 100).toFixed(2)),
                    })
                  }
                />
              ) : (
                <SliderBar percent={80} ariaLabel="Sound effect volume (placeholder)" />
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
