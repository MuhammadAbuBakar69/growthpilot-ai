import type { SiteFacts } from "./profile";

/**
 * Facts parsed from HTML the user supplied. Anything here is `measured`; the parser never guesses.
 */

/**
 * Entities are characters, not six characters.
 *
 * The parser only unescaped `&nbsp;`, so every other entity stayed in the text it measured. A title of
 * `Bella&#8217;s Kitchen &amp; Bakery` counted 44 characters instead of 34, which is enough to push a
 * good 60-character title past the 65-character limit and report it as missing, and the same raw
 * sequences were handed back to the owner as the evidence for that verdict.
 *
 * Decoding happens after tags are removed and never before: an escaped `&lt;h1&gt;` in a paragraph is
 * text the page wrote about markup, and turning it into a tag first would invent a heading that is not
 * there. An entity the table does not know is left exactly as written, and an impossible code point is
 * left alone rather than throwing.
 */
const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  mdash: "\u2014", ndash: "\u2013", hellip: "\u2026", middot: "\u00b7", bull: "\u2022",
  lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201c", rdquo: "\u201d",
  laquo: "\u00ab", raquo: "\u00bb", copy: "\u00a9", reg: "\u00ae", trade: "\u2122",
  deg: "\u00b0", times: "\u00d7", half: "\u00bd", rupee: "\u20b9",
  pound: "\u00a3", euro: "\u20ac", yen: "\u00a5", cent: "\u00a2",
};

const ENTITY = /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,31}));/g;

const fromCodePoint = (value: number): string | null => {
  if (!Number.isInteger(value) || value <= 0 || value > 0x10ffff) return null;
  if (value >= 0xd800 && value <= 0xdfff) return null;
  return String.fromCodePoint(value);
};

const decodeEntities = (text: string): string =>
  text.replace(ENTITY, (whole, dec: string | undefined, hex: string | undefined, name: string | undefined) => {
    if (dec) return fromCodePoint(Number.parseInt(dec, 10)) ?? whole;
    if (hex) return fromCodePoint(Number.parseInt(hex, 16)) ?? whole;
    const known = NAMED_ENTITIES[(name ?? "").toLowerCase()];
    return known ?? whole;
  });

const stripTags = (html: string): string =>
  decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();

const firstMatch = (html: string, re: RegExp): string | null => {
  const m = html.match(re);
  return m ? m[1].trim() : null;
};

const SOCIAL = ["instagram", "facebook", "linkedin", "tiktok", "youtube", "x.com", "twitter", "wa.me", "pinterest"];
const CTA_WORDS = /\b(book|call|contact|enquir|inquir|quote|order|buy|sign ?up|get started|whatsapp|message us|request)\b/gi;

/**
 * What a price looks like.
 *
 * The first version accepted a bare `from \d` and a bare `starting (at|from)`, so "We are open from 9
 * to 5" and "plumbers on call from 8 to 8" both set mentionsPrice: the offer dimension was scored on
 * opening hours, and the finding offered the hours as its own evidence. A price is now an amount with a
 * currency attached, an amount with a rate unit, an explicit price list, or a bare figure too large to
 * be a clock time.
 */
const CURRENCY = "pkr|rs\\.?|inr|₹|\\$|usd|aed|sar|eur|€|£|gbp";
const RATE_UNIT = "piece|item|kg|sq ?ft|unit|session|visit|word|page";
const PRICE_SRC = [
  // currency before the amount: "Rs 1,500", "$99", "PKR 2,000". The lookbehind keeps "cars 500" out.
  `(?<![A-Za-z])(?:${CURRENCY})\\s?\\d[\\d,.]*`,
  // amount before the currency: "40 USD", "500 rs"
  `\\b\\d[\\d,.]*\\s?(?:${CURRENCY})\\b`,
  // amount with a commerce rate unit: "1,200 per session", "40/unit". Time units are deliberately
  // absent: "open 9 to 5 per day" is a schedule, and "5 per hour" is a frequency.
  `\\b\\d[\\d,.]*\\s*(?:/|per\\s+)(?:${RATE_UNIT})\\b`,
  // an explicit price list needs no figure
  `\\bprice list\\b`,
  // a bare figure after "from" only when it cannot be a clock time or a year: "from 1500", not "from 9"
  `\\b(?:from|starting (?:at|from)|starts? (?:at|from)|begins? (?:at|from)|priced (?:at|from))\\s+(?!19\\d\\d|20\\d\\d)\\d{3,}[\\d,.]*`,
].join("|");

const KEYWORDS = {
  testimonial: /testimonial|what (?:our|my) (?:clients|customers|buyers) say|reviews?|rated \d|★|\bstars\b|google reviews|trustpilot/i,
  proof: /case stud|before (?:and|&) after|portfolio|our work|gallery|completed projects|clients? includ/i,
  price: new RegExp(PRICE_SRC, "i"),
  guarantee: /guarantee|warranty|money ?back|refund|returns? policy|free (?:delivery|shipping|installation)|satisfaction promise/i,
  analytics: /googletagmanager|gtag\(|google-analytics|plausible|umami|matomo|clarity\.ms|hotjar|fbq\(|posthog/i,
};

/**
 * Evidence, not vocabulary.
 *
 * `KEYWORDS.testimonial` matches the word "reviews" anywhere, so "we have no reviews yet" used to be
 * counted as proof that reviews exist. A testimonial claim is only supported by something a reader could
 * check: a quoted block, a person named with a role, or a rating figure.
 */
const ROLE_SRC =
  "owner|co-?founder|founder|ceo|cto|manager|director|head of|buyer|client|customer|principal|teacher|doctor|chef|purchas\\w*|operations";

/**
 * A role word on its own is not an attribution. The old test accepted any quote containing "customer"
 * or "client", so a blockquote reading "We treat every customer like family." counted as an attributed
 * testimonial: the quote's own body satisfied the check, and because any attributed quote is strong, the
 * audit reported proof and the cross-check confirmed the owner's claim on marketing copy with no person
 * behind it. A role now has to sit next to a name, in either order.
 */
const ROLE_WORDS = new RegExp(`\\b(?:${ROLE_SRC})\\b`, "gi");
const NAME_THEN_SEPARATOR = /[A-Z][\p{L}'’.-]+(?:\s+[A-Z][\p{L}'’.-]+)?\s*(?:,|[-–—])\s*$/u;
const SEPARATOR_THEN_NAME = /^\s*(?:,|:|[-–—])\s*[A-Z][\p{L}'’.-]+/u;

/**
 * A role attributes a quote only when a name sits on the other side of a separator: "Ayesha Khan, owner"
 * or "Owner: Ayesha Khan". The role is matched case-insensitively, the name is not, so the two halves
 * cannot share a flag.
 */
const attributedByRole = (quote: string): boolean => {
  ROLE_WORDS.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ROLE_WORDS.exec(quote)) !== null) {
    const tail = quote.slice(m.index + m[0].length);
    const head = quote.slice(0, m.index);
    if (SEPARATOR_THEN_NAME.test(tail) || NAME_THEN_SEPARATOR.test(head)) return true;
    if (m.index === ROLE_WORDS.lastIndex) ROLE_WORDS.lastIndex += 1;
  }
  return false;
};

/**
 * A rating figure is evidence. A request for one is not: "Leave us 5 stars on Google" is a call to
 * action, and it used to read as a five-star rating, which made the audit report testimonials as found
 * and the cross-check confirm the owner's claim on the strength of a review nobody had left yet.
 */
const RATING_FIGURE = /\b\d(?:[.,]\d)?\s*(?:\/\s*5|out of\s*5|stars?)\b|\brated\s+\d(?:[.,]\d)?/i;
const RATING_REQUEST_BEFORE = /\b(?:leave|give|drop|get|win|earn|collect)\s+(?:us\s+)?(?:a\s+)?$/i;

const ratingFigureFrom = (text: string): string | null => {
  const re = new RegExp(RATING_FIGURE.source, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const before = text.slice(Math.max(0, m.index - 24), m.index);
    if (!RATING_REQUEST_BEFORE.test(before)) return m[0];
    if (m.index === re.lastIndex) re.lastIndex += 1;
  }
  return null;
};

/**
 * A dash only attributes a quote when it is used as a separator: at the start of a line, or after a space
 * or closing punctuation, then a name. The previous test was `/[—–-]\s*\S/`, which matched the hyphen
 * inside "state-of-the-art", so hyphenated marketing copy passed as an attributed testimonial and the
 * audit confirmed a strong owner claim on the strength of it.
 */
const ATTRIBUTION_MARK = /(?:^|[\s.!?"'’”()])[—–]\s*[A-Z]|(?:^|[\s.!?"'’”()])-\s+[A-Z]/;

const attributedQuotesFrom = (html: string): string[] =>
  [...html.matchAll(/<blockquote\b[\s\S]*?<\/blockquote>/gi)]
    .map((m) => stripTags(m[0]))
    .filter((quote) => quote.length > 0)
    .filter((quote) => ATTRIBUTION_MARK.test(quote) || attributedByRole(quote))
    .slice(0, 3);

/**
 * A promise, not the word for one.
 *
 * The guarantee rule was bare vocabulary, so "We do not offer refunds" set the signal: the trust
 * dimension was credited for a promise the page explicitly refuses, the finding offered the refusal as
 * its own evidence, and the cross-check confirmed the owner's claim on the strength of it. Same family
 * as the price and testimonial rules: a match has to be evidence, not a keyword.
 *
 * A sentence now counts only when it is neither a denial nor a question. Negation is read where it
 * actually sits, before the word ("no refunds", "we cannot guarantee") or after it ("is not available",
 * "are not accepted"), and "not just" / "not only" are excluded because they are emphasis, not refusal.
 */
const NEGATION_BEFORE =
  /\b(?:no|not|never|without|cannot|can't|won't|don't|doesn't|didn't|isn't|aren't|wasn't|weren't|haven't|hasn't|unable)\b(?:\s+(?!just\b|only\b)\w+){0,3}\s*$/i;
const NEGATION_AFTER =
  /^\s*(?:\w+\s+){0,2}(?:(?:is|are|was|were|will be)\s+not|not\s+(?:available|offered|included|covered|accepted|applicable|valid|allowed|possible))\b/i;
const NEGATED_FORM = /\bnon-?refundable\b|\bnot refundable\b/i;

const denies = (sentence: string, index: number, length: number): boolean => {
  if (NEGATED_FORM.test(sentence)) return true;
  return NEGATION_BEFORE.test(sentence.slice(0, index)) || NEGATION_AFTER.test(sentence.slice(index + length));
};

const promiseSamplesFrom = (text: string, limit = 2): string[] => {
  const out: string[] = [];
  for (const raw of text.split(/(?<=[.!?])\s+/)) {
    if (out.length >= limit) break;
    const sentence = raw.trim();
    if (!sentence || sentence.endsWith("?")) continue;
    const re = new RegExp(KEYWORDS.guarantee.source, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(sentence)) !== null) {
      if (!denies(sentence, m.index, m[0].length)) {
        out.push(sentence.length > 180 ? `${sentence.slice(0, 177).trimEnd()}…` : sentence);
        break;
      }
      if (m.index === re.lastIndex) re.lastIndex += 1;
    }
  }
  return out;
};

/**
 * Work proof was the last bare-vocabulary signal, so "We have no case studies yet" set it: the audit
 * reported a portfolio as found and offered the refusal itself as the evidence, which is the one thing
 * that cannot be proof of work. Same family as the price and guarantee rules, and the same answer: a
 * match counts only when its sentence is neither a denial nor a question.
 *
 * Refusals also arrive without a negation word ("Case studies: coming soon", "our portfolio is in
 * progress"), so those forms are read as an empty claim rather than a full one.
 */
const EMPTY_CLAIM_AFTER =
  /^\w*\s*(?::|[-–—])?\s*(?:(?:is|are|was|were|remains|stays|still)\s+)?(?:none\b|n\/a\b|nothing (?:yet|to show)\b|coming soon\b|to come\b|in progress\b|under construction\b|on its way\b)/i;

const proofSamplesFrom = (text: string, limit = 2): string[] => {
  const out: string[] = [];
  for (const raw of text.split(/(?<=[.!?])\s+/)) {
    if (out.length >= limit) break;
    const sentence = raw.trim();
    if (!sentence || sentence.endsWith("?")) continue;
    const re = new RegExp(KEYWORDS.proof.source, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(sentence)) !== null) {
      const tail = sentence.slice(m.index + m[0].length);
      if (!denies(sentence, m.index, m[0].length) && !EMPTY_CLAIM_AFTER.test(tail)) {
        out.push(sentence.length > 180 ? `${sentence.slice(0, 177).trimEnd()}…` : sentence);
        break;
      }
      if (m.index === re.lastIndex) re.lastIndex += 1;
    }
  }
  return out;
};

const snippets = (text: string, re: RegExp, limit = 3): string[] => {
  const out: string[] = [];
  const flags = re.flags.includes("g") ? re.flags : `${re.flags}g`;
  const global = new RegExp(re.source, flags);
  let m: RegExpExecArray | null;
  while ((m = global.exec(text)) !== null && out.length < limit) {
    const start = Math.max(0, m.index - 55);
    const end = Math.min(text.length, m.index + m[0].length + 55);
    out.push(`${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`);
    if (m.index === global.lastIndex) global.lastIndex += 1;
  }
  return out;
};

/**
 * Parse facts out of HTML the user supplied. Pure and sync: the same HTML always yields the same
 * facts, so any finding built on them can be reproduced and argued with. No network, no headless
 * browser - which is also why a JavaScript-rendered page can look thin here, and is labelled as such.
 */
export function extractSiteFacts(html: string, url: string | null = null): SiteFacts {
  const title = firstMatch(html, /<title[^>]*>([\s\S]*?)<\/title>/i);
  const metaDescription = firstMatch(
    html,
    /<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i,
  ) ?? firstMatch(html, /<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i);

  const h1 = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => stripTags(m[1])).filter(Boolean);
  const h2Count = [...html.matchAll(/<h2[^>]*>/gi)].length;
  const h3Count = [...html.matchAll(/<h3[^>]*>/gi)].length;
  const blockquotes = [...html.matchAll(/<blockquote\b/gi)].length;
  const images = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const imagesMissingAlt = images.filter((tag) => !/\balt\s*=\s*["'][^"']+["']/i.test(tag)).length;

  const links = [...html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
  const socialLinks = SOCIAL.filter((s) => links.some((l) => l.toLowerCase().includes(s)));
  const internalLinks = links.filter((l) => l.startsWith("/") || l.startsWith("#")).length;
  const externalLinks = links.filter((l) => /^https?:\/\//i.test(l)).length;
  const navItems = [...html.matchAll(/<nav[\s\S]*?<\/nav>/gi)]
    .flatMap((nav) => [...nav[0].matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].map((a) => stripTags(a[1])))
    .filter(Boolean)
    .slice(0, 8);

  const text = stripTags(html);
  const ctaMatches = (text.match(CTA_WORDS) ?? []).length;
  const analyticsRaw = firstMatch(html, /(googletagmanager|gtag\(|google-analytics|plausible|umami|matomo|clarity\.ms|hotjar|posthog|fbq\()/i);

  // An attribute has no tags to strip, but it does carry entities, and its length is what the audit
  // measures against the 120-155 character window.
  const description = metaDescription ? decodeEntities(metaDescription).replace(/\s+/g, " ").trim() : null;

  return {
    url,
    title: title ? stripTags(title) : null,
    titleLength: title ? stripTags(title).length : 0,
    metaDescription: description && description.length > 0 ? description : null,
    h1,
    h2Count,
    h3Count,
    wordCount: text ? text.split(/\s+/).length : 0,
    ctaMatches,
    ctaSamples: snippets(text, CTA_WORDS, 3),
    hasPhone: /href\s*=\s*["']tel:/i.test(html) || /\+\d[\d\s()-]{7,}/.test(text),
    hasEmail: /href\s*=\s*["']mailto:/i.test(html) || /[\w.+-]+@[\w-]+\.[\w.]+/.test(text),
    hasForm: /<form\b/i.test(html),
    imageCount: images.length,
    imagesMissingAlt,
    socialLinks,
    mentionsPrice: KEYWORDS.price.test(text),
    priceSamples: snippets(text, KEYWORDS.price, 2),
    viewportMeta: /<meta[^>]+name=["']viewport["']/i.test(html),
    lang: /<html[^>]+lang=["'][a-z-]+["']/i.test(html),
    structuredData: /application\/ld\+json/i.test(html),
    analytics: analyticsRaw,
    testimonialSamples: snippets(text, KEYWORDS.testimonial, 3),
    attributedQuotes: attributedQuotesFrom(html),
    ratingFigure: ratingFigureFrom(text),
    proofSamples: proofSamplesFrom(text, 2),
    guaranteeSamples: promiseSamplesFrom(text, 2),
    blockquotes,
    navItems,
    internalLinks,
    externalLinks,
    textSample: text.slice(0, 700),
    source: "supplied-html",
  };
}
