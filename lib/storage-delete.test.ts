import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyProfile, type Profile } from "./engine";
import { StorageWriteError, deleteProfile, listProfiles } from "./storage";

/**
 * Deleting touches two stores, and the interesting cases are the ones where they disagree.
 * A business the owner deleted must not be readable afterwards, whatever store answers the next read,
 * and a delete that could not happen must say so instead of leaving the record in place.
 */
const store = new Map<string, string>();
const fakeLocalStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

const seedMirror = (ids: string[]) => {
  store.set(
    "growthpilot.businesses.v1",
    JSON.stringify(ids.map((id) => ({ ...emptyProfile(), id, name: `Business ${id}` }))),
  );
};
const mirrorIds = () =>
  (JSON.parse(store.get("growthpilot.businesses.v1") ?? "[]") as { id: string }[]).map((p) => p.id);

/** A minimal IndexedDB whose transactions can be made to fail on demand. */
const fakeIdb = (rows: string[], options: { failTransaction?: boolean } = {}) => {
  const data = new Map<string, Profile>(rows.map((id) => [id, { ...emptyProfile(), id, name: `Business ${id}` }]));
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => undefined,
    transaction: () => {
      if (options.failTransaction) throw new Error("transaction unavailable");
      const tx: Record<string, unknown> = { oncomplete: null, onerror: null, error: null };
      tx.objectStore = () => ({
        delete: (id: string) => {
          setTimeout(() => {
            data.delete(id);
            (tx.oncomplete as (() => void) | null)?.();
          }, 0);
        },
        put: (record: Profile) => void data.set(record.id, record),
        getAll: () => {
          const request: Record<string, unknown> = { result: [...data.values()], onsuccess: null };
          setTimeout(() => (request.onsuccess as (() => void) | null)?.(), 0);
          return request;
        },
      });
      return tx;
    },
  };
  return { open: () => ({ result: db, onsuccess: null, onerror: null, onupgradeneeded: null }) };
};

beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", fakeLocalStorage);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("deleting a business", () => {
  it("clears the mirror too, so a deleted business cannot come back through a fallback read", async () => {
    seedMirror(["keep", "gone"]);
    const idb = fakeIdb(["keep", "gone"]);
    vi.stubGlobal("indexedDB", { ...idb, open: () => {
      const request = idb.open();
      setTimeout(() => (request.onsuccess as (() => void) | null)?.(), 0);
      return request;
    } });

    await deleteProfile("gone");
    expect(mirrorIds()).toEqual(["keep"]);

    // IndexedDB now unavailable, so the next read comes from the mirror: the deleted record must not reappear.
    vi.stubGlobal("indexedDB", undefined);
    const rows = await listProfiles();
    expect(rows.map((r) => r.id)).toEqual(["keep"]);
  });

  it("refuses the delete when the mirror cannot be written, instead of removing half of it", async () => {
    seedMirror(["keep", "gone"]);
    vi.stubGlobal("localStorage", {
      ...fakeLocalStorage,
      setItem: () => {
        const error = new Error("full");
        error.name = "QuotaExceededError";
        throw error;
      },
    });
    vi.stubGlobal("indexedDB", undefined);

    await expect(deleteProfile("gone")).rejects.toBeInstanceOf(StorageWriteError);
  });

  it("reports a failed transaction rather than claiming the business is gone", async () => {
    const idb = fakeIdb(["gone"], { failTransaction: true });
    vi.stubGlobal("indexedDB", { ...idb, open: () => {
      const request = idb.open();
      setTimeout(() => (request.onsuccess as (() => void) | null)?.(), 0);
      return request;
    } });

    await expect(deleteProfile("gone")).rejects.toThrow();
  });

  it("deletes from the mirror when there is no IndexedDB at all", async () => {
    seedMirror(["keep", "gone"]);
    vi.stubGlobal("indexedDB", undefined);

    await deleteProfile("gone");
    expect(mirrorIds()).toEqual(["keep"]);
  });
});
