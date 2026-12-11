import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_NOTICE_AUTO_DISMISS_MS,
  FeedbackBanner,
} from "../../../src/components/ui/FeedbackBanner";
import { IpcError } from "../../../src/lib/ipc/client";

describe("FeedbackBanner notification auto-dismissal and persistence", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("auto-dismisses transient success notices after the configured duration", () => {
    const onDismissNotice = vi.fn();
    render(
      <FeedbackBanner
        error={null}
        notice='Opened "Test 01".'
        onDismissNotice={onDismissNotice}
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent('Opened "Test 01".');

    act(() => {
      vi.advanceTimersByTime(DEFAULT_NOTICE_AUTO_DISMISS_MS - 100);
    });
    expect(onDismissNotice).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(onDismissNotice).toHaveBeenCalledTimes(1);
  });

  it("pauses auto-dismiss while the user hovers or focuses the notice and resumes cleanly afterward", () => {
    const onDismissNotice = vi.fn();
    render(
      <FeedbackBanner
        error={null}
        notice='Saved "clip.mp4" to "Test 01".'
        onDismissNotice={onDismissNotice}
        noticeDurationMs={3000}
      />,
    );

    const status = screen.getByRole("status");

    // Hover pauses dismissal even past full duration
    fireEvent.mouseEnter(status);
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onDismissNotice).not.toHaveBeenCalled();

    // Mouse leave resumes single timer
    fireEvent.mouseLeave(status);
    act(() => {
      vi.advanceTimersByTime(2900);
    });
    expect(onDismissNotice).not.toHaveBeenCalled();

    // Focus inside notice pauses again
    const closeBtn = screen.getByRole("button", { name: "Dismiss notice" });
    fireEvent.focus(closeBtn);
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onDismissNotice).not.toHaveBeenCalled();

    // Blur resumes and fires once
    fireEvent.blur(closeBtn);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(onDismissNotice).toHaveBeenCalledTimes(1);
  });

  it("never auto-dismisses error alerts and keeps error separate when notice auto-dismisses", () => {
    const onDismissError = vi.fn();
    const onDismissNotice = vi.fn();
    const err = new IpcError("DB_QUERY_FAILED", "Failed to save media asset.", false);

    render(
      <FeedbackBanner
        error={err}
        notice='Opened "Test 01".'
        onDismissError={onDismissError}
        onDismissNotice={onDismissNotice}
        noticeDurationMs={2000}
      />,
    );

    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    expect(onDismissNotice).toHaveBeenCalledTimes(1);
    expect(onDismissError).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Failed to save media asset.");

    fireEvent.click(screen.getByRole("button", { name: "Dismiss error" }));
    expect(onDismissError).toHaveBeenCalledTimes(1);
  });
});
