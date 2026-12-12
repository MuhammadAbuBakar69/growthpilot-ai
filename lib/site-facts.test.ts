import { describe, expect, it } from "vitest";
import { extractSiteFacts } from "./site-facts";

/**
 * Opening hours are the failure mode this file exists for. "Open from 9 to 5" used to set mentionsPrice,
 * which scored the offer dimension on a claim the page never made and showed the hours as the evidence.
 */
const facts = (body: string) => extractSiteFacts(`<html><body><p>${body}</p></body></html>`);

describe("price evidence", () => {
  it("does not read opening hours as a price", () => {
    expect(facts("We are open from 9 to 5, Monday to Saturday.").mentionsPrice).toBe(false);
    expect(facts("Plumbers on call from 8 to 8, seven days a week.").mentionsPrice).toBe(false);
    expect(facts("Our office is open from 10 to 4.").mentionsPrice).toBe(false);
  });

  it("does not read a start time as a price", () => {
    expect(facts("New classes starting at 7am every weekday.").mentionsPrice).toBe(false);
    expect(facts("Deliveries starting from Monday.").mentionsPrice).toBe(false);
  });

  it("still finds a price written with a currency", () => {
    const found = facts("Standard install from Rs 1,500, parts included.");
    expect(found.mentionsPrice).toBe(true);
    expect(found.priceSamples[0]).toContain("1,500");
    expect(facts("Flat fee of $99 per visit.").mentionsPrice).toBe(true);
    expect(facts("Bulk orders at 40 USD per unit.").mentionsPrice).toBe(true);
  });

  it("still finds a bare figure large enough to be a price", () => {
    expect(facts("Packages from 1500 for a single room.").mentionsPrice).toBe(true);
  });

  it("does not read a star request or a count as a price", () => {
    expect(facts("Leave us 5 stars on Google.").mentionsPrice).toBe(false);
    expect(facts("We have served 900 customers since 2019.").mentionsPrice).toBe(false);
  });

  it("keeps an explicit price list as evidence", () => {
    expect(facts("Ask for our price list.").mentionsPrice).toBe(true);
  });

  it("does not read a year, a vehicle count or a plain rate as a price", () => {
    expect(facts("We have been operating from 2019.").mentionsPrice).toBe(false);
    expect(facts("We service cars 500 at a time.").mentionsPrice).toBe(false);
    expect(facts("Staff answer within 5 minutes.").mentionsPrice).toBe(false);
  });

  it("reads a commerce rate unit as a price", () => {
    expect(facts("Sessions at 1,200 per session.").mentionsPrice).toBe(true);
    expect(facts("Printing at 40/page.").mentionsPrice).toBe(true);
  });
});

/**
 * A denial is the opposite of a promise. The guarantee rule matched bare vocabulary, so "We do not offer
 * refunds" set the signal: the trust dimension was credited for a promise the page explicitly refuses,
 * and the cross-check confirmed an owner's claim on the strength of it.
 */
describe("promise evidence", () => {
  it("does not read a refusal as a guarantee", () => {
    expect(facts("We do not offer refunds.").guaranteeSamples).toEqual([]);
    expect(facts("Refunds are not available on sale items.").guaranteeSamples).toEqual([]);
    expect(facts("No refunds or exchanges after 14 days.").guaranteeSamples).toEqual([]);
    expect(facts("We cannot guarantee delivery times in December.").guaranteeSamples).toEqual([]);
    expect(facts("Sale items are non-refundable.").guaranteeSamples).toEqual([]);
    expect(facts("Free delivery is not available outside Karachi.").guaranteeSamples).toEqual([]);
  });

  it("does not read a question as a promise", () => {
    expect(facts("Do you offer a guarantee?").guaranteeSamples).toEqual([]);
    expect(facts("What is your returns policy?").guaranteeSamples).toEqual([]);
  });

  it("still finds a promise that is actually made", () => {
    expect(facts("Every order carries a 30-day money-back guarantee.").guaranteeSamples.length).toBe(1);
    expect(facts("Free delivery on orders over Rs 5,000.").guaranteeSamples.length).toBe(1);
    expect(facts("Guarantee: remake within 7 days.").guaranteeSamples.length).toBe(1);
    expect(facts("We offer a full refund within 14 days, no questions asked.").guaranteeSamples.length).toBe(1);
  });

  it("does not mistake emphasis for denial", () => {
    expect(facts("We don't just deliver, we guarantee it.").guaranteeSamples.length).toBe(1);
    expect(facts("This is not only a warranty, it is a promise.").guaranteeSamples.length).toBe(1);
  });
});

/**
 * The last bare-vocabulary signal. "We have no case studies yet" set work proof, so the audit reported a
 * portfolio as found and showed the refusal as its own evidence.
 */
describe("work proof evidence", () => {
  it("does not read a refusal as a portfolio", () => {
    expect(facts("We have no case studies yet.").proofSamples).toEqual([]);
    expect(facts("We don't have a portfolio yet.").proofSamples).toEqual([]);
    expect(facts("We haven't published any case studies.").proofSamples).toEqual([]);
    expect(facts("Our portfolio is not ready.").proofSamples).toEqual([]);
    expect(facts("We are unable to share case studies at this stage.").proofSamples).toEqual([]);
  });

  it("does not read an empty promise as a full one", () => {
    expect(facts("Case studies: coming soon.").proofSamples).toEqual([]);
    expect(facts("Our portfolio is in progress.").proofSamples).toEqual([]);
    expect(facts("Gallery: none yet.").proofSamples).toEqual([]);
  });

  it("does not read a question as proof", () => {
    expect(facts("Do you want to see case studies?").proofSamples).toEqual([]);
    expect(facts("Which portfolio pieces matter most?").proofSamples).toEqual([]);
  });

  it("still finds proof that is actually on the page", () => {
    expect(facts("See our portfolio of twelve kitchens.").proofSamples.length).toBe(1);
    expect(facts("Our work has been featured in Dawn.").proofSamples.length).toBe(1);
    expect(facts("Before and after photos from three jobs in Clifton.").proofSamples.length).toBe(1);
    expect(facts("Completed projects in DHA and Bahria.").proofSamples.length).toBe(1);
  });

  it("still reads emphasis as a claim", () => {
    expect(facts("We don't just show our work, we publish every project.").proofSamples.length).toBe(1);
  });
});

/**
 * Entities are characters. The parser unescaped only `&nbsp;`, so every other sequence was measured as
 * its literal length and shown to the owner as evidence: a title of 64 real characters could count 78
 * and be reported as missing, with `Bella&#8217;s` printed back as the reason.
 */
describe("entity decoding", () => {
  const page = (head: string, body = "") =>
    extractSiteFacts(`<html><head>${head}</head><body>${body}</body></html>`);

  it("counts a title in characters, not in entity sequences", () => {
    const real = "Bella’s Kitchen & Bakery — cakes, breads and pastries in Karachi";
    const encoded = "Bella&#8217;s Kitchen &amp; Bakery &mdash; cakes, breads and pastries in Karachi";
    const found = page(`<title>${encoded}</title>`);
    expect(found.title).toBe(real);
    expect(found.titleLength).toBe(real.length);
  });

  it("keeps a title inside the window it actually fits in", () => {
    // 64 real characters, 68 encoded. The title is inside the 15-65 window the audit applies, and only
    // the encoded count pushed it out and had it reported as missing.
    const real = "Handmade cakes & breads, baked to order in Karachi and delivered";
    expect(real.length).toBeLessThanOrEqual(65);
    const encoded = real.replace("&", "&amp;");
    expect(encoded.length).toBeGreaterThan(65);
    const found = page(`<title>${encoded}</title>`);
    expect(found.titleLength).toBe(real.length);
  });

  it("returns decoded text as the evidence, not the source", () => {
    const found = page(
      `<meta name="description" content="Cakes &amp; breads, baked to order.">`,
      `<h1>Bella&#8217;s Kitchen</h1><p>We bake &amp; deliver across Karachi.</p>`,
    );
    expect(found.metaDescription).toBe("Cakes & breads, baked to order.");
    expect(found.h1).toEqual(["Bella’s Kitchen"]);
    expect(found.textSample).toContain("bake & deliver");
  });

  it("does not turn an escaped tag into an element", () => {
    const found = facts("Use one &lt;h1&gt; per page, not four.");
    expect(found.h1).toHaveLength(0);
    expect(found.textSample).toContain("one <h1> per page");
    expect(found.wordCount).toBe(7);
  });

  it("leaves an unknown entity and an impossible code point as written", () => {
    const found = facts("Ask about our &poundage; plan, &#0; and &#xD800; included.");
    expect(found.textSample).toContain("&poundage;");
    expect(found.textSample).toContain("&#0;");
    expect(found.textSample).toContain("&#xD800;");
  });

  it("decodes an attributed quote so the evidence reads as the customer wrote it", () => {
    const html = `<html><body><blockquote>They fixed our kitchen &amp; left it spotless. — Ayesha Khan, owner</blockquote></body></html>`;
    const found = extractSiteFacts(html);
    expect(found.attributedQuotes?.[0]).toContain("kitchen & left it spotless");
  });
});
