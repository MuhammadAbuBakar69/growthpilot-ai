import { describe, expect, it } from "vitest";
import { auditSite, crossCheck, proofOfTestimonials } from "./audit";
import { emptyProfile, extractSiteFacts, type Profile } from "./engine";

const profile = (html: string | null, answers: Record<string, number>): Profile => ({
  ...emptyProfile(),
  id: "t",
  answers,
  site: html === null ? null : extractSiteFacts(html),
});

const WEAK = `<html lang="en"><head><title>Stitch</title></head><body>
<h1>Embroidery</h1><h1>Uniforms</h1><img src="a.jpg"><p>We embroider.</p></body></html>`;

const STRONG = `<html lang="en"><head>
<title>Custom uniform embroidery in Karachi | Stitch Co</title>
<meta name="description" content="Small-batch embroidery for hotels and uniform suppliers.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>gtag('config','G-1')</script>
<script type="application/ld+json">{}</script>
</head><body>
<nav><a href="/work">Work</a><a href="/pricing">Pricing</a><a href="/contact">Contact</a></nav>
<h1>Embroidery for hotel uniforms</h1>
<h2>What clients say</h2>
<blockquote>"Delivered 400 uniforms in nine days." — Ayesha, Pearl Continental</blockquote>
<h2>Our work</h2>
<p>Our portfolio covers 60 hotels. Reviews on Google rate us 4.9 stars.
Prices from 25 PKR per piece. Guarantee: remake within 7 days.</p>
<h2>Contact</h2>
<a href="tel:+923001234567">+92 300 1234567</a>
<a href="mailto:hello@stitch.co">Email us</a>
<a href="https://instagram.com/stitchco">Instagram</a>
<form action="/q"><input name="a"></form>
<p>We have been embroidering uniforms for hotels, restaurants and hospitals in Karachi since 2014,
working in small batches so that a reorder six months later looks exactly like the first delivery.</p>
</body></html>`;

describe("site audit", () => {
  it("marks a thin page as missing the things that sell", () => {
    const signals = auditSite(extractSiteFacts(WEAK));
    const byId = new Map(signals.map((s) => [s.id, s]));
    expect(byId.get("h1")?.status).toBe("unclear");
    expect(byId.get("testimonials")?.status).toBe("missing");
    expect(byId.get("price")?.status).toBe("missing");
    expect(byId.get("viewport")?.status).toBe("missing");
    expect(byId.get("analytics")?.status).toBe("missing");
    expect(byId.get("alt")?.status).toBe("missing");
  });

  it("does not credit alt text to a page with no images", () => {
    const html = `<html lang="en"><head><title>Stitch</title></head><body>
<h1>Embroidery</h1><h2>Work</h2><h2>Pricing</h2><p>We embroider uniforms for hotels in Karachi.</p>
</body></html>`;
    const signals = auditSite(extractSiteFacts(html));
    const alt = signals.find((s) => s.id === "alt");
    // Nothing to describe is not the same as everything described.
    expect(alt?.status).toBe("unclear");
    expect(alt?.detail).toMatch(/nothing to describe/i);
  });

  it("credits alt text only when every image on the page carries it", () => {
    const described = `<html lang="en"><body><h1>Embroidery</h1>
<img src="a.jpg" alt="Hotel uniform sleeve"><img src="b.jpg" alt="Embroidery detail"></body></html>`;
    const partial = `<html lang="en"><body><h1>Embroidery</h1>
<img src="a.jpg" alt="Hotel uniform sleeve"><img src="b.jpg"></body></html>`;
    expect(auditSite(extractSiteFacts(described)).find((s) => s.id === "alt")?.status).toBe("found");
    expect(auditSite(extractSiteFacts(partial)).find((s) => s.id === "alt")?.status).toBe("missing");
  });

  it("finds what a complete page actually proves, with the snippet as evidence", () => {
    const signals = auditSite(extractSiteFacts(STRONG));
    const byId = new Map(signals.map((s) => [s.id, s]));
    expect(byId.get("h1")?.status).toBe("found");
    expect(byId.get("testimonials")?.status).toBe("found");
    // Evidence is now the quote itself, not the keyword that used to stand in for it.
    expect(byId.get("testimonials")?.evidence).toMatch(/Delivered 400 uniforms/);
    expect(byId.get("price")?.status).toBe("found");
    expect(byId.get("guarantee")?.status).toBe("found");
    expect(byId.get("viewport")?.status).toBe("found");
    expect(byId.get("analytics")?.status).toBe("found");
    expect(byId.get("structured")?.status).toBe("found");
    expect(byId.get("contact")?.detail).toContain("phone");
    expect(signals.every((s) => s.consequence.length > 20 && s.fix.length > 10)).toBe(true);
  });

  it("does not confirm a guarantee claim on a page that refuses one", () => {
    const refusal = `<html><body><p>We do not offer refunds, and no exchanges after 14 days.</p></body></html>`;
    const check = crossCheck(profile(refusal, { tru_policy: 3 }));
    expect(check?.confirmed.some((c) => c.id === "guarantee")).toBe(false);
    expect(check?.contradictions.some((c) => c.id === "guarantee")).toBe(true);
    const signals = auditSite(extractSiteFacts(refusal));
    expect(new Map(signals.map((s) => [s.id, s])).get("guarantee")?.status).toBe("missing");
  });

  it("returns null without a page, and never invents a contradiction", () => {
    expect(crossCheck(profile(null, { tru_testimonial: 3 }))).toBeNull();
    const checks = crossCheck(profile(WEAK, {}));
    expect(checks?.contradictions).toEqual([]);
    expect(checks?.checked).toBe(0);
  });

  it("flags a strong claim the page does not support", () => {
    const checks = crossCheck(profile(WEAK, { tru_testimonial: 3, off_price: 3, mea_analytics: 2 }));
    const ids = checks?.contradictions.map((c) => c.id) ?? [];
    expect(ids).toContain("testimonials");
    expect(ids).toContain("price");
    expect(ids).toContain("analytics");
    // A weak claim is not a contradiction: the owner already agrees with the page.
    const weak = crossCheck(profile(WEAK, { tru_testimonial: 0 }));
    expect(weak?.contradictions).toEqual([]);
  });

  it("confirms claims the page does support instead of contradicting them", () => {
    const checks = crossCheck(profile(STRONG, { tru_testimonial: 3, off_price: 3, mea_analytics: 3, con_contact: 3 }));
    expect(checks?.contradictions.length).toBe(0);
    expect(checks?.confirmed.map((c) => c.id).sort()).toEqual(["analytics", "contact", "price", "testimonials"]);
  });
});

describe("proof that is only a keyword", () => {
  const page = (body: string) =>
    `<html lang="en"><head><title>Embroidery for hotel uniforms in Karachi</title></head><body>
     <h2>What clients say</h2>${body}
     <p>We embroider uniforms for hotels in Karachi and have done so since 2014, in small batches.</p>
     </body></html>`;

  it("does not count the word reviews as a testimonial", () => {
    const facts = extractSiteFacts(page("<p>We have no reviews yet, but our clients are happy.</p>"));
    const byId = new Map(auditSite(facts).map((s) => [s.id, s]));
    // The old behaviour marked this "found": the exact false positive the product warns about.
    expect(byId.get("testimonials")?.status).toBe("unclear");
  });

  it("does not count a request for reviews as proof of reviews", () => {
    const facts = extractSiteFacts(page("<p>Leave us a review on Google.</p>"));
    expect(new Map(auditSite(facts).map((s) => [s.id, s])).get("testimonials")?.status).toBe("unclear");
  });

  it("accepts a rating figure with no quote", () => {
    const facts = extractSiteFacts(page("<p>Rated 4.9 out of 5 by 60 hotels.</p>"));
    const signal = new Map(auditSite(facts).map((s) => [s.id, s])).get("testimonials");
    expect(signal?.status).toBe("found");
    expect(signal?.evidence).toMatch(/4.9/);
  });

  it("accepts a quoted block with a name attached", () => {
    const facts = extractSiteFacts(page('<blockquote>"Nine days for 400 uniforms." — Ayesha, Pearl Continental</blockquote>'));
    expect(new Map(auditSite(facts).map((s) => [s.id, s])).get("testimonials")?.status).toBe("found");
  });

  it("does not read a hyphen inside a word as an attribution", () => {
    // "State-of-the-art" contains a hyphen, and a hyphen is not a person. The old test only used a
    // sentence with no punctuation at all, so the whole class of hyphenated marketing copy slipped
    // through as attributed evidence.
    const facts = extractSiteFacts(page('<blockquote>"State-of-the-art kitchens, delivered on time."</blockquote>'));
    expect(facts.attributedQuotes).toEqual([]);
    expect(new Map(auditSite(facts).map((s) => [s.id, s])).get("testimonials")?.status).toBe("unclear");
  });

  it("still accepts a dash used as a separator, spaced or not", () => {
    const quotes = [
      '<blockquote>"Nine days for 400 uniforms." — Ayesha</blockquote>',
      '<blockquote>"Nine days for 400 uniforms." —Ayesha</blockquote>',
      '<blockquote>"Nine days for 400 uniforms." - Ayesha</blockquote>',
      '<blockquote>Nine days for 400 uniforms.<br>— Ayesha, Pearl Continental</blockquote>',
    ];
    for (const quote of quotes) {
      expect(extractSiteFacts(page(quote)).attributedQuotes).toHaveLength(1);
    }
  });

  it("rejects a blockquote with no attribution at all", () => {
    const facts = extractSiteFacts(page("<blockquote>Quality is our motto.</blockquote>"));
    expect(new Map(auditSite(facts).map((s) => [s.id, s])).get("testimonials")?.status).toBe("unclear");
  });

  it("stops confirming a strong owner claim on a keyword alone", () => {
    const checks = crossCheck(profile(page("<p>We have no reviews yet.</p>"), { tru_testimonial: 3 }));
    expect(checks?.contradictions.map((c) => c.id)).toContain("testimonials");
    expect(checks?.contradictions[0].page).toMatch(/no attributed quote/i);
  });

  it("does not treat the quote's own words as an attribution", () => {
    // "customer" inside the sentence used to satisfy the role test, so marketing copy attributed itself
    // and the audit reported proof on a quote with no person behind it.
    const facts = extractSiteFacts(page("<blockquote>We treat every customer like family.</blockquote>"));
    expect(facts.attributedQuotes).toEqual([]);
    expect(proofOfTestimonials(facts).level).toBe("weak");
    expect(new Map(auditSite(facts).map((s) => [s.id, s])).get("testimonials")?.status).toBe("unclear");
  });

  it("accepts a role when a name sits next to it, either way round", () => {
    const quotes = [
      "<blockquote>\"Nine days for 400 uniforms.\" Ayesha Khan, owner</blockquote>",
      "<blockquote>\"Nine days for 400 uniforms.\" Owner: Ayesha Khan</blockquote>",
    ];
    for (const quote of quotes) {
      expect(extractSiteFacts(page(quote)).attributedQuotes).toHaveLength(1);
    }
  });

  it("does not read a dash in ordinary prose as a signature", () => {
    const facts = extractSiteFacts(page("<blockquote>We are family-owned — and we answer the phone.</blockquote>"));
    expect(facts.attributedQuotes).toEqual([]);
  });

  it("does not read a request for a rating as a rating", () => {
    const facts = extractSiteFacts(page("<p>Leave us 5 stars on Google and get 10% off your next visit.</p>"));
    expect(facts.ratingFigure).toBeNull();
    expect(proofOfTestimonials(facts).level).not.toBe("strong");
  });

  it("still reads a real rating figure as proof", () => {
    const facts = extractSiteFacts(page("<p>Rated 4.8 stars by 200 hotel customers.</p>"));
    expect(facts.ratingFigure).toBe("Rated 4.8");
    expect(proofOfTestimonials(facts).level).toBe("strong");
  });
});

/**
 * The audit is the thing the owner reads, so a parser that stopped matching is only half a fix: the
 * signal has to change status and stop offering the refusal as evidence.
 */
describe("work proof signal", () => {
  const signal = (html: string) => auditSite(extractSiteFacts(html)).find((s) => s.id === "work-proof")!;

  it("reports a refusal as missing, with no evidence to show", () => {
    const refusal = signal(`<html><body><p>We have no case studies yet.</p></body></html>`);
    expect(refusal.status).toBe("missing");
    expect(refusal.evidence).toBeNull();
  });

  it("reports real work as found, quoting the sentence that proves it", () => {
    const found = signal(`<html><body><p>See our portfolio of twelve kitchens.</p></body></html>`);
    expect(found.status).toBe("found");
    expect(found.evidence).toBe("See our portfolio of twelve kitchens.");
  });
});
