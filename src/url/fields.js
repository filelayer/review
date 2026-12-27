// Reading values out of a pasted URL, for inspect.js and analyze.js (06's review of PR 2, 27 December
// 2026). Two defects made this file:
//  - I1: values from the URL (x-id, the algorithm, sv, signed headers, a content type) were copied
//    into the text, Markdown and JSON reports as they came. "x-id=GetObject%0A    ends%3A FORGED"
//    printed a forged "ends:" line above the true one, %1b reached the terminal as an ANSI escape,
//    and a 10 MB x-id was echoed whole. Every value echoed now passes a whitelist of characters and
//    a short length cap, or is replaced by UNRECOGNISED.
//  - I3/I4: dates were trusted when Date accepted them. Month 13 rolled over into the next year, and
//    an Azure "se=1" or a time with no zone was read in the machine's time zone. A date is accepted
//    now only in the one format the provider writes, in UTC, and only if it reads back the same.
// Pure string work, no Node APIs: the same rules as sanitize.js.

export const UNRECOGNISED = '(unrecognised)';

/** `v` if it is short and made only of the characters `re` allows, UNRECOGNISED if not, null if absent. */
export function echo(v, re) {
  if (v === undefined || v === null || v === '') return null;
  return v.length <= 64 && re.test(v) ? v : UNRECOGNISED;
}

export const TOKEN = /^[A-Za-z0-9._-]+$/; // an operation name, an algorithm name
export const HEADER = /^[a-z0-9-]+$/; // one signed header name, lowercased
export const SERVICE_VERSION = /^\d{4}-\d{2}-\d{2}$/; // Azure sv
const MEDIA_TYPE = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/; // RFC 9110 type/subtype, lowercased

/** The media type of a content type, without parameters; null if absent. */
export const mediaType = (v) => echo((v ?? '').split(';')[0].trim().toLowerCase(), MEDIA_TYPE);

/** A signed-headers list (a;b;c), each name checked; a list longer than 64 names is not read. */
export function headerList(v) {
  const names = (v ?? '').toLowerCase().split(';').filter(Boolean);
  if (names.length > 64) return [UNRECOGNISED];
  return names.map((n) => echo(n, HEADER));
}

/** The URL's host, for a report: a DNS name or a bracketed IPv6 address, at most 253 characters. */
export const hostForReport = (h) => (h.length <= 253 && (/^[a-z0-9.-]+$/.test(h) || /^\[[0-9a-f:.]+\]$/.test(h)) ? h : UNRECOGNISED);

const utc = (y, mo, d, h = 0, mi = 0, s = 0, ms = 0) => {
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi, s, ms));
  // Date.UTC rolls month 13 into January and hour 24 into the next day; the parts must read back.
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d && t.getUTCHours() === h && t.getUTCMinutes() === mi && t.getUTCSeconds() === s ? t : null;
};

/** X-Amz-Date and X-Goog-Date: YYYYMMDDTHHMMSSZ, a real UTC time. */
export function parseAmzDate(s) {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s ?? '');
  return m ? utc(+m[1], +m[2], +m[3], +m[4], +m[5], +m[6]) : null;
}

/** Azure st and se: ISO 8601 in UTC (YYYY-MM-DD, or a time ending in Z), never the machine's zone. */
export function isoDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,7}))?)?Z)?$/.exec(s ?? '');
  if (!m) return null;
  return utc(+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0), m[7] ? +m[7].slice(0, 3).padEnd(3, '0') : 0);
}

/** A Date from epoch seconds, or null if the number is not a whole number Date can hold. */
export function fromEpoch(sec) {
  if (!Number.isInteger(sec) || sec <= 0) return null;
  const d = new Date(sec * 1000);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Signature Version 4 (S3, R2) and Google V4 signing both cap X-*-Expires at seven days. */
export const V4_MAX_SECONDS = 604800;
