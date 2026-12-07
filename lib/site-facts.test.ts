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
