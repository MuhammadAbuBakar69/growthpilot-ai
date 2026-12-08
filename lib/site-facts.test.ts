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
