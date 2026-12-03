"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Boundary from "@/components/Boundary";
import DataVault from "@/components/DataVault";
import Details from "@/components/Details";
import Findings from "@/components/Findings";
import Overview from "@/components/Overview";
import Questions from "@/components/Questions";
import Roadmap from "@/components/Roadmap";
import SiteAudit from "@/components/SiteAudit";
import Setup from "@/components/Setup";
import Website from "@/components/Website";
import { describeMerge, mergeImport, readSnapshotFile } from "@/lib/import";
import { scoreProfile, type Profile, type SiteFacts } from "@/lib/engine";
import {
  backupPrompt,
  backupSummary,
  emptyBackupState,
  dismissReminder,
  markExported,
  normaliseBackupState,
  recordChange,
  type BackupState,
} from "@/lib/backup";
import {
  deleteProfile,
  listProfiles,
  parseSnapshot,
  readBackupState,
  saveProfile,
  toSnapshot,
  unreadableBackups,
  writeBackupState,
} from "@/lib/storage";

type Tab = "overview" | "findings" | "roadmap" | "questions" | "site" | "data";

const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "findings", label: "Findings" },
  { id: "roadmap", label: "Plan" },
  { id: "questions", label: "Questions" },
  { id: "site", label: "Site audit" },
  { id: "data", label: "Data" },
];

export default function Page() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [note, setNote] = useState<{ tone: "ok" | "bad" | "warn"; text: string } | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  const [backup, setBackup] = useState<BackupState>(emptyBackupState);
  const [showNew, setShowNew] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [recovered, setRecovered] = useState(0);

  const refresh = useCallback(async () => {
    const list = await listProfiles();
    setProfiles(list);
    return list;
  }, []);

  useEffect(() => {
    setBackup(normaliseBackupState(readBackupState()));
    setRecovered(unreadableBackups().length);
  }, []);

  const noteChange = useCallback(() => {
    setBackup((prev) => {
      const next = recordChange(prev);
      writeBackupState(next);
      return next;
    });
  }, []);

  useEffect(() => {
    refresh().then((list) => setActiveId((current) => current ?? list[0]?.id ?? null));
  }, [refresh]);

  const active = useMemo(
    () => profiles.find((p) => p.id === activeId) ?? profiles[0] ?? null,
    [profiles, activeId],
  );

  /** A failed import on the first-run screen has no workspace banner to land in, so it lands in the form. */
  const reportFailure = useCallback(
    (text: string) => {
      if (active) setNote({ tone: "bad", text });
      else setSetupError(text);
    },
    [active],
  );

  const patch = useCallback(
    (changes: Partial<Profile>) => {
      if (!active) return;
      const next: Profile = { ...active, ...changes, updatedAt: new Date().toISOString() };
      setProfiles((prev) => prev.map((p) => (p.id === next.id ? next : p)));
      noteChange();
      void saveProfile(next).catch((error: unknown) => {
        setUnsaved(true);
        setNote({
          tone: "bad",
          text:
            error instanceof Error
              ? `${error.message} Export now to keep this work: the edits on screen are not saved.`
              : "This browser refused the save. Export now to keep this work.",
        });
      });
    },
    [active],
  );

  const answer = useCallback(
    (questionId: string, points: number) => {
      if (!active) return;
      const answers = { ...active.answers };
      if (points < 0) delete answers[questionId];
      else answers[questionId] = points;
      patch({ answers });
    },
    [active, patch],
  );

  const create = useCallback(
    async (profile: Profile) => {
      await saveProfile(profile);
      noteChange();
      await refresh();
      setActiveId(profile.id);
      setUnsaved(false);
      setTab("questions");
      setNote({ tone: "warn", text: "Answer what you can in Questions. Anything skipped stays missing and is never scored as a zero." });
    },
    [profiles, refresh],
  );

  const remove = useCallback(
    async (id: string) => {
      const target = profiles.find((p) => p.id === id);
      if (!target) return;
      if (typeof window !== "undefined" && !window.confirm(`Delete “${target.name}” from this device?`)) return;
      try {
        await deleteProfile(id);
      } catch (error) {
        setUnsaved(true);
        setNote({
          tone: "bad",
          text:
            error instanceof Error
              ? `${target.name} was not deleted: ${error.message}`
              : `${target.name} was not deleted. This browser refused the change.`,
        });
        return;
      }
      const list = await refresh();
      setActiveId(list[0]?.id ?? null);
      setNote({ tone: "ok", text: `Deleted ${target.name} from this device.` });
    },
    [profiles, refresh],
  );

  const exportAll = useCallback(() => {
    if (!profiles.length) return;
    const stamp = new Date().toISOString().slice(0, 10);
    let url: string | null = null;
    try {
      const blob = new Blob([JSON.stringify(toSnapshot(profiles), null, 2)], { type: "application/json" });
      url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `growthpilot-${stamp}.json`;
      a.click();
    } catch {
      // A download that never started is not a backup. Say so rather than clearing the reminder, which
      // would leave the owner believing a copy exists when none does.
      setNote({ tone: "bad", text: "This browser blocked the download. Your data is unchanged and still unsaved elsewhere." });
      return;
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
    const fresh = markExported();
    setBackup(fresh);
    writeBackupState(fresh);
    setNote({ tone: "ok", text: "Exported. Keep that file: it is the only copy that survives this browser." });
  }, [profiles]);

  const importFile = useCallback(
    async (file: File) => {
      setSetupError(null);
      let text: string;
      try {
        text = await readSnapshotFile(file);
      } catch (error) {
        reportFailure(
          `Could not read ${file.name}: ${error instanceof Error ? error.message : "unknown error"}`,
        );
        return;
      }
      const parsed = parseSnapshot(text);
      if (!parsed.ok) {
        reportFailure(`Could not import: ${parsed.error}`);
        return;
      }
      // Merge rather than write straight through: an incoming id that already exists locally is never
      // allowed to replace the copy someone has been editing.
      const result = mergeImport(profiles, parsed.businesses);
      for (const business of result.toWrite) {
        try {
          await saveProfile(business);
        } catch (error) {
          setUnsaved(true);
          reportFailure(`Import stopped: ${(error as Error).message}`);
          return;
        }
      }
      if (result.toWrite.length > 0) noteChange();
      const list = await refresh();
      setActiveId(result.toWrite[0]?.id ?? list[0]?.id ?? null);
      setTab("overview");
      setNote({ tone: result.duplicated || result.repeated ? "warn" : "ok", text: describeMerge(result) });
    },
    [noteChange, refresh, reportFailure],
  );

  const score = active ? scoreProfile(active) : null;
  const reminder = backupPrompt(backup, profiles.length);

  return (
    <>
      <header className="topbar">
        <div className="topbar-in">
          <div className="brand">
            <span className="brand-mark">G</span>
            <span>
              GrowthPilot
              <small>growth analysis, on your device</small>
            </span>
          </div>

          {active ? (
            <>
              <nav className="nav" aria-label="Sections">
                {TABS.map((t) => (
                  <button key={t.id} onClick={() => setTab(t.id)} aria-current={tab === t.id ? "page" : undefined}>
                    {t.label}
                  </button>
                ))}
              </nav>
              <div className="biz-switch">
                {profiles.length > 1 ? (
                  <select
                    aria-label="Switch business"
                    value={active.id}
                    onChange={(e) => setActiveId(e.target.value)}
                    style={{ width: "auto", maxWidth: 200 }}
                  >
                    {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                ) : null}
                <button className="btn btn-sm" onClick={() => setShowNew(true)}>New</button>
              </div>
            </>
          ) : null}
        </div>
      </header>

      <main className="wrap main">
        {showNew || !active ? (
          <Setup
            canCancel={Boolean(active)}
            error={setupError}
            onCancel={() => { setShowNew(false); setSetupError(null); }}
            onCreate={async (p) => {
              setSetupError(null);
              try {
                await create(p);
                setShowNew(false);
              } catch (error) {
                // create() throws when the write was refused. Closing the form first would throw away
                // every field the owner just filled in and show them an empty first-run screen.
                setSetupError(
                  `${error instanceof Error ? error.message : "The browser refused the write."} Nothing was saved: what you typed is still here. Free up space or allow storage for this site, then try again.`,
                );
              }
            }}
            onImport={importFile}
          />
        ) : (
          <div className="stack">
            {recovered > 0 ? (
              <div className="banner warn">
                <span>
                  {recovered === 1 ? "A saved file" : `${recovered} saved files`} on this device could not be
                  read. A copy was kept rather than overwritten, so nothing was lost. If you have an export,
                  importing it restores what you had.
                </span>
              </div>
            ) : null}
            {unsaved ? (
              <div className="banner bad">
                <strong>Not saved.</strong> This browser refused the last write. Export from Data before
                closing the tab.
              </div>
            ) : null}
            {reminder.level === "suggest" && !unsaved ? (
              <div className="banner warn">
                <span>{reminder.text}</span>
                <span className="right" />
                <button className="btn btn-sm" onClick={exportAll}>Export now</button>
                <button className="btn btn-sm btn-ghost" onClick={() => setBackup((prev) => { const next = dismissReminder(prev); writeBackupState(next); return next; })}>Dismiss</button>
              </div>
            ) : null}
            {note ? (
              <div className={`banner ${note.tone === "ok" ? "ok" : note.tone === "bad" ? "bad" : ""}`}>
                <span>{note.text}</span>
                <span className="right" />
                <button className="btn btn-sm btn-ghost" onClick={() => setNote(null)}>Dismiss</button>
              </div>
            ) : null}

            {!active.site ? (
              <div className="banner">
                <span>
                  No page has been read yet, so this analysis is only what you told us. Paste your page source
                  in <b>Site audit</b> to check those answers against the page itself.
                </span>
                <span className="right" />
                <button className="btn btn-sm" onClick={() => setTab("site")}>Open site audit</button>
              </div>
            ) : null}

            {tab === "overview" ? (
              <>
                <div className="cols">
                  <Boundary label="Overview">
                    <Overview profile={active} onAnswer={() => setTab("questions")} onOpenSite={() => setTab("site")} />
                  </Boundary>
                  <div className="stack">
                    <Boundary label="Findings">
                      <Findings profile={active} onQuestions={() => setTab("questions")} />
                    </Boundary>
                  </div>
                </div>
                <Details profile={active} onPatch={patch} />
              </>
            ) : null}

            {tab === "findings" ? <Findings profile={active} onQuestions={() => setTab("questions")} /> : null}
            {tab === "roadmap" ? <Boundary label="Plan"><Roadmap profile={active} onQuestions={() => setTab("questions")} /></Boundary> : null}
            {tab === "questions" ? <Boundary label="Questions"><Questions profile={active} onAnswer={answer} /></Boundary> : null}
            {tab === "site" ? (
              <div className="stack">
                <Website profile={active} onFacts={(facts: SiteFacts | null) => patch({ site: facts })} />
                <SiteAudit profile={active} onFixAnswers={() => setTab("questions")} />
              </div>
            ) : null}
            {tab === "data" ? (
              <DataVault
                profiles={profiles}
                activeId={active.id}
                onSelect={(id) => { setActiveId(id); setTab("overview"); }}
                onDelete={remove}
                onExport={exportAll}
                onImport={importFile}
                onNew={() => setShowNew(true)}
                backupLabel={backupSummary(backup)}
              />
            ) : null}

            <footer className="footer">
              <p>
                Growth score {score?.overall ?? "—"} from {score?.answered ?? 0} of {score?.asked ?? 0} answers.
                Every finding names its evidence: <span className="mono">measured</span> from HTML you supplied,{" "}
                <span className="mono">inferred</span> from your answers.
              </p>
              <p>
                No account, no cookies, no analytics, no uploads. Your business is stored in this browser only;
                export it from Data before clearing site data or switching devices.
              </p>
            </footer>
          </div>
        )}
      </main>
    </>
  );
}
