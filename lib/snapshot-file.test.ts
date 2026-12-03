// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { readSnapshotFile } from "./import";

describe("reading a chosen file", () => {
  it("reads through FileReader when the blob has no text()", async () => {
    const file = new File(['{"app":"growthpilot"}'], "snapshot.json", { type: "application/json" });
    // Older Safari and this jsdom both lack Blob.text(); without the fallback the await throws before any
    // of the import's validation runs.
    Object.defineProperty(file, "text", { value: undefined });
    await expect(readSnapshotFile(file)).resolves.toBe('{"app":"growthpilot"}');
  });

  it("rejects with a reason instead of throwing where nothing can read the input", async () => {
    await expect(readSnapshotFile(null as unknown as File)).rejects.toBeInstanceOf(Error);
  });
});
