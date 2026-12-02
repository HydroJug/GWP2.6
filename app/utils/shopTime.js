/**
 * Discount start/end times are entered and shown in the store's time zone
 * (Settings → General in the Shopify admin), the same as Shopify's own
 * discount pages.
 *
 * The date/time picker works in "YYYY-MM-DDTHH:mm" strings with no zone.
 * Don't turn those into dates with `new Date(str)`: that reads them in the
 * time zone of whatever machine runs the code, which on Vercel is UTC.
 *
 * Shared by loaders/actions (server) and pages (browser); uses only Intl.
 */

const FALLBACK_ZONE = "UTC";

/** The store's IANA time zone, e.g. "America/Denver". */
export async function getShopTimezone(admin) {
  try {
    const res = await admin.graphql(`query ShopTimezone { shop { ianaTimezone } }`);
    const data = await res.json();
    return data.data?.shop?.ianaTimezone || FALLBACK_ZONE;
  } catch (err) {
    console.error("[shopTime] couldn't read the store time zone, using UTC:", err.message);
    return FALLBACK_ZONE;
  }
}

const formatters = new Map();
function partsIn(date, timeZone) {
  let fmt = formatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, fmt);
  }
  const p = Object.fromEntries(fmt.formatToParts(date).map(({ type, value }) => [type, value]));
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}

// How far `timeZone` is ahead of UTC at `date`, in ms.
function offsetAt(date, timeZone) {
  const p = partsIn(date, timeZone);
  const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

const pad = (n) => String(n).padStart(2, "0");

/** A stored ISO time as "YYYY-MM-DDTHH:mm" in the store's zone ("" if none). */
export function toShopLocal(iso, timeZone) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const p = partsIn(date, timeZone || FALLBACK_ZONE);
  return `${p.y}-${pad(p.mo)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}`;
}

/**
 * "YYYY-MM-DDTHH:mm" in the store's zone to an ISO (UTC) string, or null if
 * it doesn't parse. A time skipped by a daylight-saving jump moves forward
 * an hour; a repeated one uses the first.
 */
export function fromShopLocal(local, timeZone) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local ?? "");
  if (!m) return null;
  const zone = timeZone || FALLBACK_ZONE;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  // Try the offset an hour either side of the guess and keep the first that
  // lands back on the same wall time.
  const candidates = [wall - 3600e3, wall, wall + 3600e3].map((t) => wall - offsetAt(new Date(t), zone));
  const exact = [...new Set(candidates)].sort((a, b) => a - b).find((t) => toShopLocal(new Date(t).toISOString(), zone) === local.slice(0, 16));
  return new Date(exact ?? wall - offsetAt(new Date(wall), zone)).toISOString();
}

/** The current time as "YYYY-MM-DDTHH:mm" in the store's zone. */
export function nowInShop(timeZone) {
  return toShopLocal(new Date().toISOString(), timeZone);
}

/** Short label for the zone, e.g. "MST" or "GMT-7", for help text. */
export function zoneLabel(timeZone, at = new Date()) {
  try {
    const p = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" }).formatToParts(at);
    return p.find((x) => x.type === "timeZoneName")?.value ?? timeZone;
  } catch {
    return timeZone;
  }
}
