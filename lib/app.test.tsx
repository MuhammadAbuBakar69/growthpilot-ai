// @vitest-environment jsdom
import { describe, expect, it, beforeEach, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Page from "@/app/page";

beforeEach(() => {
  localStorage.clear();
  // jsdom has no blob URLs; the export path needs one to simulate a download.
  if (typeof URL.createObjectURL !== "function") {
    URL.createObjectURL = () => "blob:test";
    URL.revokeObjectURL = () => {};
  }
});

describe("first run", () => {
  it("opens straight into setting up a business, with no sign-in anywhere", async () => {
    render(<Page />);
    expect(await screen.findByText(/Find what is limiting this business/i)).toBeTruthy();
    // The whole pitch: no account wall.
    expect(screen.queryByText(/sign in/i)).toBeNull();
    expect(screen.queryByText(/password/i)).toBeNull();
  });

  it("creates a business, scores it from answers, and shows findings and a plan", async () => {
    const user = userEvent.setup();
    render(<Page />);

    await user.type(await screen.findByPlaceholderText("Stitch Co"), "Stitch Co");
    await user.type(screen.getByPlaceholderText("https://stitch.co"), "https://stitch.example");
    await user.click(screen.getByRole("button", { name: /start analysis/i }));

    // Lands in Questions, which is the only honest place to start: no data, no score.
    expect(await screen.findByText(/Answer what you know/i)).toBeTruthy();

    // Answer the first question of the first three groups with the lowest option.
    const groups = document.querySelectorAll(".qbody");
    expect(groups.length).toBeGreaterThan(2);
    for (const group of Array.from(groups).slice(0, 3)) {
      const first = within(group as HTMLElement).getAllByRole("button")[0];
      await user.click(first);
    }
    await waitFor(() => {
      expect(document.querySelectorAll('.opt[aria-pressed="true"]').length).toBeGreaterThanOrEqual(3);
    });

    await user.click(screen.getByRole("button", { name: "Overview" }));
    const big = await waitFor(() => document.querySelector(".score-big"));
    expect(big?.textContent).toMatch(/\d/);
    expect(big?.textContent).not.toBe("—");

    // The score is a real number, and findings exist because answers were weak.
    await user.click(screen.getByRole("button", { name: "Findings" }));
    await waitFor(() => expect(document.querySelectorAll(".finding").length).toBeGreaterThan(0));

    await user.click(screen.getByRole("button", { name: "Plan" }));
    await waitFor(() => expect(document.querySelectorAll(".stage").length).toBe(3));
  });

  it("keeps the form and says so when the browser refuses to save the first business", async () => {
    const user = userEvent.setup();
    render(<Page />);

    await user.type(await screen.findByPlaceholderText("Stitch Co"), "Stitch Co");
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      const error = new Error("full");
      error.name = "QuotaExceededError";
      throw error;
    });

    try {
      await user.click(screen.getByRole("button", { name: /start analysis/i }));

      // The failure has to be visible, and the typed work has to survive it.
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toMatch(/storage space/i);
      expect((screen.getByPlaceholderText("Stitch Co") as HTMLInputElement).value).toBe("Stitch Co");
      expect(localStorage.getItem("growthpilot.businesses.v1")).toBeNull();

      // And it must stay on the form, not pretend to have opened a business.
      expect(screen.queryByText(/Answer what you know/i)).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it("reports a failed import on the first-run screen instead of writing it to a hidden banner", async () => {
    const user = userEvent.setup();
    render(<Page />);

    await screen.findByPlaceholderText("Stitch Co");
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, new File(["not a snapshot"], "notes.json", { type: "application/json" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/could not import/i);
  });

  it("contradicts a claim the pasted page does not support", async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.type(await screen.findByPlaceholderText("Stitch Co"), "Stitch Co");
    await user.click(screen.getByRole("button", { name: /start analysis/i }));

    // Claim strong testimonials, then supply a page with none.
    await user.click(await screen.findByRole("button", { name: "Questions" }));
    const group = Array.from(document.querySelectorAll(".qgroup")).find((g) =>
      /Trust/i.test(g.querySelector("summary")?.textContent ?? ""),
    ) as HTMLElement;
    const options = within(group).getAllByRole("button", { name: /^Yes, clearly$/ });
    await user.click(options[0]);
    await waitFor(() => expect(group.querySelectorAll('.opt[aria-pressed="true"]').length).toBe(1));

    await user.click(screen.getByRole("button", { name: "Site audit" }));
    const box = await screen.findByPlaceholderText(/paste your page source/i);
    await user.click(box);
    await user.paste("<html><head><title>Stitch Co</title></head><body><h1>Embroidery</h1><p>We embroider uniforms.</p></body></html>");
    await user.click(screen.getByRole("button", { name: /read the page/i }));

    // The contradiction panel is the product: claim vs measured page.
    expect(await screen.findByText(/Where your answers and your page disagree/i)).toBeTruthy();
    expect(screen.getAllByText(/You said testimonials exist/i).length).toBeGreaterThan(0);
  });

  it("keeps skipped questions as missing rather than scoring them zero", async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.type(await screen.findByPlaceholderText("Stitch Co"), "Solo Trader");
    await user.click(screen.getByRole("button", { name: /start analysis/i }));

    await user.click(await screen.findByRole("button", { name: "Overview" }));
    // No answers at all: the score panel must say nothing is scored, not show 0.
    expect(await screen.findByText(/Nothing scored yet/i)).toBeTruthy();
    expect(document.querySelector(".score-big")).toBeNull();
  });
});

describe("backup reminder", () => {
  it("tells the owner their work exists only in this browser, and stops after an export", async () => {
    const user = userEvent.setup();
    render(<Page />);

    await user.type(await screen.findByPlaceholderText("Stitch Co"), "Stitch Co");
    await user.click(screen.getByRole("button", { name: /start analysis/i }));

    // The reminder appears without being asked for: nobody should have to discover Export.
    expect(await screen.findByText(/only in this browser/i)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Export now" }));
    await waitFor(() => {
      expect(screen.queryByText(/only in this browser/i)).toBeNull();
    });
  });

  it("says when the last export happened instead of leaving it to memory", async () => {
    const user = userEvent.setup();
    render(<Page />);

    await user.type(await screen.findByPlaceholderText("Stitch Co"), "Stitch Co");
    await user.click(screen.getByRole("button", { name: /start analysis/i }));
    await user.click(await screen.findByRole("button", { name: "Export now" }));
    await user.click(screen.getByRole("button", { name: "Data" }));

    expect(await screen.findByText(/Exported today/)).toBeTruthy();
  });
});
