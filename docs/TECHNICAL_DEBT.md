# Technical debt

Ranked by cost of delay. "Interest" is what it costs to keep deferring.

## Architectural (blocks capability, not correctness)

**TD-1 No server execution surface.** Everything runs in the browser, so three whole categories of the
brief cannot exist here: crawling another origin, holding provider API keys, and orchestrating long
multi-agent work. Interest: every AI feature and the entire website-intelligence pipeline stays blocked
until a hosting decision is made. Cheapest exit: a single small API service (see D1 option B), not a
return to the previous stack.

**TD-2 Tenancy absent.** One browser equals one owner. No organisation, membership, role, invitation or
audit trail. Interest: sharing, team seats and paid plans are all impossible, and any future database
migration has to invent these tables from scratch. Deliberate: adding tenancy before knowing whether the
product sells to individuals or teams would guess at the wrong boundary.

**TD-3 Scoring model versioning. RESOLVED.** `SCORING_VERSION` lives in `lib/engine.ts`, every write
stamps it, and the overview states plainly when a saved score predates the current weights instead of
presenting an old number as current. Remaining gap: nothing forces the constant to be bumped when weights
change, which is a review discipline rather than code.

## Correctness risks

**TD-4 Silent storage failure (GP-004). RESOLVED.** Writes raise a typed `StorageWriteError` carrying
`quota`, `unavailable` or `unknown`; the page shows a persistent "Not saved" strip that does not dismiss
itself and points at Export. See `lib/storage.ts` and the fallback tests in `lib/storage.test.ts`.

**TD-5 Keyword-as-evidence in proof checks (GP-008). RESOLVED.** Proof of testimonials now requires an
attributed quote or a rating figure; a keyword-only mention is downgraded to "unclear" and no longer
confirms a strong owner claim. See `proofOfTestimonials` in `lib/audit.ts`, six tests in
`lib/audit.test.ts`.

**TD-10 No backup reminder (GP-009). RESOLVED.** `lib/backup.ts` decides when the owner should be told
that the export is the only copy, and the page shows it next to the export action with a one-click Export.
It stays silent unless something is genuinely at stake: never exported, five or more changes since, or a
backup older than a fortnight with changes behind it. Dismissal is recorded as a dismissal, never as an
export, so the reminder cannot be used to fake a backup that does not exist; it returns after another five
changes. A failed download is reported and does not clear the reminder. 18 tests in `lib/backup.test.ts`
plus two jsdom flow tests in `lib/app.test.tsx`.

**TD-6 Import overwrite (GP-005). RESOLVED.** Merge policy in `lib/import.ts`: a new id is added, an
existing id is never overwritten, identical substance is skipped, and a genuine difference is kept
alongside the local record under a new id named "(imported)". Six tests in `lib/import.test.ts`.

**TD-12 Gain arithmetic ignored renormalisation (GP-015). RESOLVED.** `leverage` and `findings` multiplied
a dimension's raw weight by its distance from 100 and presented the result as points of overall score. The
overall score is renormalised over the dimensions that were answered, so on a partly answered profile the
two did not agree: with conversion as the only measured dimension at 0/100, the panel promised "+20" while
closing that gap moves the score by 100. Both now use the dimension's share of the answered model, and a
test asserts that the promised gain equals the movement `scoreProfile` actually produces. Five tests in
`lib/engine.test.ts`.

**TD-15 A repeated id inside one file overwrote itself (GP-017). RESOLVED.** The import policy compared
each incoming record against the store, never against the records already accepted from the same file, so
a snapshot carrying one id twice (two exports pasted together, or a file edited by hand) wrote both under
that key: the second replaced the first, and the summary still reported two additions. A repeat inside the
file now follows the same rule as a local collision, compared against the first record seen for that id:
identical substance is skipped, a genuine difference is kept under a fresh id marked "(imported)", and the
summary says "the file repeated its id" rather than folding it into the local-collision count. Two tests
in `lib/import.test.ts`, one of which asserts the two writes never share a key.

**TD-17 Deleting touched one store and lied about the other (GP-019). RESOLVED.** `deleteProfile` removed
the record from IndexedDB only, so a mirror copy written during an IndexedDB outage survived; the next read
that fell back to localStorage showed the business the owner had just deleted, which reads as a
resurrection and makes the app look like it ignores the delete button. Its catch-all also treated every
failure as "IndexedDB is unavailable", so a transaction that genuinely failed was answered by writing the
mirror and reporting success while the record stayed in the store the app actually reads, and a refused
mirror write surfaced as an unhandled rejection with no message at all. The mirror is now cleared first,
so a refused write aborts before anything is removed, a real transaction failure rejects instead of being
mistaken for an outage, and the page reports the business as still on the device. Four tests in
`lib/storage-delete.test.ts`, two of which fail against the previous version.

**TD-13 Finding spread divided by every rule, not every open one. RESOLVED.** `findings` counted the
rules *defined* for a dimension rather than the ones that fired, while the comment and the contract say
open findings. A dimension whose other rules did not apply to this business was diluted anyway: on a
partly answered profile, `pos-missing` reported 3.3 instead of 5, and because the list is ordered by
`unlocks`, findings were ranked by a number that did not describe them. The count now comes from the fired
set. The regression test derives the expected value from `scoreProfile` and the returned findings, so it
states the contract rather than copying a constant.

**TD-16 A generated copy id could collide with an id the file carried (GP-018). RESOLVED.** The merge
policy reserved the store's ids before naming a copy, but not the ids inside the file being imported. A
file that already contained `imported-1` (the name this app gives copies, so a re-imported export can
carry it) therefore received a fresh copy under that same id, and the later write replaced the earlier one
while the summary reported both. Every id in the file is now reserved before any copy is named, so a
generated key can only take an id nothing else in the merge uses. The copy name is also marked once:
importing an already imported copy used to stack the suffix into `Studio (imported) (imported)
(imported)`. Three tests in `lib/import.test.ts`, one of which asserts no two writes in a merge share a
key.

**TD-16 The "identical" check had drifted from the profile (GP-018). RESOLVED.** `sameSubstance` compared a
hand-written list of fields, and `channels` was not on it, so a file whose only difference was the channels
the owner had selected was reported "already identical" and dropped: the import kept nothing and said there
was nothing to keep. Answers were compared as raw JSON, so two identical records whose answer keys were
inserted in a different order looked different and the import created a pointless copy. Substance is now
every field except bookkeeping, compared through a stable serialisation with object keys sorted at every
depth and `channels` treated as the set it is, so a field added to the profile later is included by default
rather than silently ignored. Four tests in `lib/import.test.ts`; two of them fail against the previous
comparison.

**TD-18 A hyphen inside a word counted as an attribution (GP-020). RESOLVED.** The rule that a
testimonial needs something a reader can check matched `/[—–-]\s*\S/`, so any hyphen followed by a letter
qualified: a blockquote reading "State-of-the-art kitchens, delivered on time." passed as an attributed
quote, and because `proofOfTestimonials` treats any attributed quote as strong, the audit reported found
and the cross-check confirmed an owner's testimonial claim on the strength of marketing copy with no name
attached. The mark now has to be used as a separator, at the start of a line or after a space or closing
punctuation, and a plain hyphen also needs a space after it. Spaced and unspaced em dashes, a spaced
hyphen, and a name on its own line all still count. Two tests in `lib/audit.test.ts`, the first of which
fails against the previous pattern.

**TD-19 The first business could be lost without a word (GP-021). RESOLVED.** The setup form closed itself
before awaiting the write, and `create()` had no failure path, so a refused write (quota exhausted, storage
blocked) rejected into nowhere: the form disappeared, every typed field was discarded and the owner was
returned to an empty first-run screen with no explanation. The form now stays up until the write resolves,
shows the reason in place with `role="alert"`, disables the submit while saving, and the page closes the
form only on success. The same screen had a second silent path: a failed import reported to the workspace
banner, which is not rendered while the first-run form is up, so "Could not import" was invisible; both now
go through one reporting path that targets whatever is actually on screen. Reading the chosen file also had
no fallback, and `Blob.text()` is missing in older Safari (and in jsdom), so the await threw before any
validation ran and rejected unhandled: `readSnapshotFile` falls back to FileReader and rejects with a
reason. Four tests, two of them flow tests in `lib/app.test.tsx` that fail against the previous version.

**TD-21 A partly readable store lost its survivors on the next save (GP-023). RESOLVED.** Preserving an
unreadable file removed the store key after archiving the bytes, which was right when nothing could be
read and wrong when most of it could: `readFallbackState` returned the surviving records to the caller but
left the store empty, so the next save read an empty store and wrote over them. In a browser without
IndexedDB, one corrupt record in an array of three meant the other two survived a single read and then
disappeared on the next edit, with their bytes sitting in a recovery key nothing reads back. The
survivors are now written back to the store as part of the repair, the archive keeps the original bytes
for salvage, and if the repair itself is refused the file is left untouched so the refusal surfaces on
the save instead of being disguised as success. The archive key is also content-addressed now, so
re-reading the same bad file cannot pile up copies of it. Two tests in `lib/storage.test.ts`, the first
of which fails against the previous version.

**TD-20 An IPv4 address hidden in an IPv6 literal passed the SSRF guard (GP-022). RESOLVED.** The guard
recognised a mapped address only when it was written with dots (`::ffff:127.0.0.1`), while the URL parser
keeps the hex spelling exactly as typed. `http://[::ffff:7f00:1]/` therefore reached loopback, and
`::ffff:a9fe:a9fe` reached the cloud metadata service, without any rule firing: the prefix tests did not
match, the mapped rule did not match, and the host was not a dotted quad. The same held for the deprecated
compatible form (`::7f00:1`) and for NAT64 (`64:ff9b::7f00:1`). Addresses are now expanded into their eight
16-bit groups and judged as numbers, so ULA, link-local, loopback and every embedded-IPv4 form answer to the
same rules regardless of spelling; `fd00:ec2::254` is also matched as a metadata host now that the
bracketed entry in that list is stored bare. Seven tests in `lib/security/url.test.ts`, one of which fails
against the previous version.

**TD-22 Proof that proved nothing (GP-024). RESOLVED.** Two rules in the parser turned vocabulary into
evidence. `attributedQuotesFrom` accepted any blockquote containing a role word, so a quote reading "We
treat every customer like family." attributed itself: the sentence's own body satisfied the check, and
because any attributed quote is strong, the audit reported testimonials as found and `crossCheck`
confirmed the owner's claim on marketing copy with no person behind it. `ratingFigure` matched
`\d stars` anywhere, so "Leave us 5 stars on Google and get 10% off" read as a five-star rating and
produced the same strong verdict. A role now has to sit next to a name across a separator ("Ayesha Khan,
owner", "Owner: Ayesha Khan"), a dash only signs a quote when a capitalised word follows it (so a prose
em dash is not a signature), and a rating figure preceded by a request verb (leave, give, drop, get, win,
earn, collect) is skipped in favour of the next real figure. Five tests in `lib/audit.test.ts`, three of
which fail against the previous parser.

**TD-23 A time range reads as a price. RESOLVED.** `KEYWORDS.price` accepted a bare `from \d` and a
bare `starting (?:at|from)`, so "We are open from 9 to 5, Monday to Saturday" and "plumbers on call
from 8 to 8" both set `mentionsPrice`. The offer dimension was scored on a claim the page never made,
the signal was `found` with the opening hours as its evidence, and `crossCheck` confirmed the owner's
price claim on the strength of a schedule. The rule now describes what a price is: an amount with a
currency on either side (`Rs 1,500`, `40 USD`), an amount with a commerce rate unit (`1,200 per
session`, `40/page`), an explicit `price list`, or a bare figure after `from`/`starting at`/`priced at`
that is too large to be a clock time and is not a year. Time units are deliberately absent from the
rate branch, because "open 9 to 5 per day" is a schedule and "5 per hour" is a frequency. The
lookbehind on the currency form keeps "cars 500" from reading as rupees. Eight tests in
`lib/site-facts.test.ts`, the first two of which fail against the previous rule.

**TD-24 A refusal reads as a portfolio (GP-025). RESOLVED.** `proofSamples` came from `snippets`, which
returned any window of text containing a proof keyword, so "We have no case studies yet" set work proof:
the audit reported the portfolio signal as `found`, offered the refusal itself as the evidence, and the
owner was told their proof was in place on the strength of a sentence saying it was not. The same rule
also accepted "Our portfolio is not ready" and "Case studies: coming soon". Proof samples are now read
sentence by sentence, skipping questions and denials (the `denies` test already used by the guarantee
rule) and the empty-claim forms a negation word does not cover (`: none`, `coming soon`, `in progress`,
`under construction`). Four tests in `lib/site-facts.test.ts` and one in `lib/audit.test.ts` fail against
the previous parser.

**TD-25 A page with no images passed the alt-text check (GP-026). RESOLVED.** The rule read
`imagesMissingAlt === 0` as "everything is described", which is also true when there is nothing to
describe, so a page with no images was reported as `found` with the detail "No images found" and counted
in the content tally. That is a pass awarded for work nobody asked for, and it landed hardest on the pages
that need the most help: images added by JavaScript, or a hero built from a background, leave the parser
looking at an image-free document. No images is now `unclear` with the detail "No images in the markup,
so there is nothing to describe", which neither earns credit nor accuses the owner. Two tests in
`lib/audit.test.ts`, the first of which fails against the previous rule.

## Maintainability
**TD-14 Unreadable saved data read as an empty store (GP-016). RESOLVED.** `readFallback` swallowed a
parse error and returned `[]`, so a corrupt store looked exactly like a fresh install: the app showed the
blank setup screen and the next save wrote only that one record over the file, destroying every other
business without a word. The raw bytes are now copied to a `growthpilot.businesses.v1.unreadable.<time>`
recovery key before anything replaces them, valid records in a partly readable file are kept, and if the
copy cannot be written the save is refused with a typed error rather than proceeding. The page states how
many files were preserved. Five tests in `lib/storage.test.ts`, one of which asserts the original bytes
survive a save.


**TD-11 Unanswered dimensions scored as zero gap (GP-014). RESOLVED.** `leverage` and the roadmap
treated an unmeasured dimension as a full-gap opportunity. With no answers at all it ranked every
dimension and put "website conversion +20" first purely because that weight is largest, so the 30-day plan
opened with "quick fixes in website conversion" for a business nobody had asked about. `Leverage.gain` is
now `number | null` with an `unmeasured` flag: unmeasured dimensions rank after measured gaps and are
named as unranked, the overview panel offers the questions instead of a list, and the roadmap focus says
there are no answers yet rather than inventing a priority. Five tests in `lib/engine.test.ts`.

**TD-7 Engine file concentration (GP-010). RESOLVED.** The 727-line file is now six modules by concern:
`lib/questions.ts` (dimensions, weights, question bank), `lib/profile.ts` (profile shape, `emptyProfile`,
`SCORING_VERSION`), `lib/scoring.ts` (dimension and overall scores, bands, leverage), `lib/findings.ts`
(the rules), `lib/roadmap.ts` (the plan) and `lib/site-facts.ts` (the parser). `lib/engine.ts` is a
façade that re-exports all of them, so no consumer changed. `lib/engine-facade.test.ts` states the
contract the split has to keep: every public name is re-exported and is the same binding, the question
bank does not reach into scoring or findings, and the parser does not judge what it parses. Pure moves,
so behaviour is unchanged and the existing 109 tests still pass. It had grown from 632 to 727 lines while
this entry waited.

**TD-26 HTML entities were measured as text (GP-026). RESOLVED.** `stripTags` unescaped `&nbsp;` and
nothing else, so every other entity stayed in the text the parser measured and in the evidence it handed
back. A 64-character title containing one `&` counted 68 and fell outside the 15-65 window, so the audit
reported a correct title as missing and printed `Bella&#8217;s Kitchen &amp; Bakery` as its reason; a meta
description's length, which the same window applies to, was inflated in the same way, and every quote,
heading and price sample could reach the owner with source entities in it. Entities are now decoded after
tags are removed and never before, since an escaped `&lt;h1&gt;` in a paragraph is text the page wrote
about markup and decoding it first would invent a heading that is not there. Unknown entities and
impossible code points are left exactly as written rather than guessed at. Six tests in
`lib/site-facts.test.ts`, five of which fail against the previous parser.

**TD-8 No error boundary (GP-007). RESOLVED.** `components/Boundary.tsx` wraps the overview, findings,
plan and questions panels, so a failing section states what happened in place and the rest of the
workspace, including Export, stays usable.

**TD-9 Snapshot without migration (GP-011). RESOLVED.** `SNAPSHOT_VERSION` is written on export and read
on import. Files from older formats are upcast through explicit steps (v1 gains `scoringVersion: 1`, so a
stale score is labelled rather than mistaken for current), and a file from a newer build is refused with a
reason instead of being partially imported. Tests in `lib/storage.test.ts`.

## Deliberately not debt

- No Tailwind: 267 lines of hand written CSS with named tokens is smaller than the config it would
  replace, and it keeps the static export free of a build plugin.
- No state library: one page, three pieces of state, all local. A store would add indirection without
  removing any.
- No component library: eleven components, none reused elsewhere.

## Order of work

1. TD-1, TD-2: only after D1 (hosting) is decided. Doing these first inverts the risk.
2. GP-012, an opt-in local error log, is the last item that needs no decision and no infrastructure: it
   records failures in the browser where they already happen, and gains an endpoint for free once TD-1
   exists. Design question first: what is stored, and how is it cleared.
3. TD-3's remaining gap, bumping the constant when weights change, needs no code: add it to the review
   checklist for any change to `DIMENSIONS` or the question weights.

Resolved so far: TD-3 (code half), TD-4, TD-5, TD-6, TD-7, TD-8, TD-9, TD-10, TD-11, TD-12, TD-13,
TD-14, TD-15, TD-16, TD-17, TD-18, TD-19, TD-20, TD-21, TD-22, TD-23, TD-24, TD-25, TD-26.
