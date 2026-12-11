import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../../../src/app/App";

describe("SenZ Studio application shell and navigation", () => {
  it("renders the Home Creative Tools dashboard with category filtering", async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByRole("heading", { level: 1, name: "Creative Tools" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Video Ranking" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Image Tools (Coming Soon)" })).toBeInTheDocument();

    // Filter to Images category
    await user.click(screen.getByRole("tab", { name: "Images" }));
    expect(screen.getByRole("button", { name: "Open Image Tools (Coming Soon)" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Video Ranking" })).not.toBeInTheDocument();

    // Return to All category
    await user.click(screen.getByRole("tab", { name: "All" }));
    expect(screen.getByRole("button", { name: "Open Video Ranking" })).toBeInTheDocument();
  });

  it("navigates to Video Ranking and preserves honest disabled actions and tab switching", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Open Video Ranking" }));

    expect(screen.getByRole("heading", { level: 1, name: "Video Ranking" })).toBeInTheDocument();
    expect(screen.getByText("Video Ranking Title")).toBeInTheDocument();
    expect(screen.getByText("General Setting")).toBeInTheDocument();
    expect(screen.getByText("Playback Order")).toBeInTheDocument();
    expect(screen.getByText("Preview Empty")).toBeInTheDocument();

    // Verify unimplemented export/URL download actions remain honestly disabled, while project-less draft editing & Save as Draft are active
    expect(screen.getByRole("button", { name: "Add More Video" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Save as Draft" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Recently Created" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Generate Video Ranking" })).toBeDisabled();

    // Switch clip configuration tab from Size & Position to Video Title
    await user.click(screen.getByRole("tab", { name: "Video Title" }));
    expect(screen.getByText("Clip Title Overlay")).toBeInTheDocument();

    // URL input shows honest unsupported message for restricted platforms without pretending to download
    const urlInput = screen.getByLabelText("Video Link (Import from URL)");
    await user.type(urlInput, "https://www.youtube.com/watch?v=test123");
    expect(screen.getByRole("status")).toHaveTextContent(/not supported/i);
    expect(
      screen.getByRole("button", { name: /Import Video Rank 1 from URL/i }),
    ).toBeDisabled();
  });

  it("opens dedicated Coming Soon pages for unfinished tools and returns cleanly to Home", async () => {
    const user = userEvent.setup();
    render(<App />);

    const sidebar = screen.getByRole("navigation", { name: "Primary navigation" });
    await user.click(within(sidebar).getByRole("button", { name: "Auto Clipping" }));

    expect(screen.getByRole("heading", { level: 1, name: "Auto Clipping" })).toBeInTheDocument();
    expect(screen.getByText("Under Development")).toBeInTheDocument();
    expect(screen.getByText("Coming Soon")).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: "Back to Home" })[0]!);
    expect(screen.getByRole("heading", { level: 1, name: "Creative Tools" })).toBeInTheDocument();
  });
});
