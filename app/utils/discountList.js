/**
 * Display helpers for the discount list pages (server and browser).
 * Loading is in app/lib/appDiscounts.server.js.
 */

export function statusBadgeTone(status) {
  return (
    { ACTIVE: "success", SCHEDULED: "info", EXPIRED: "critical", PAUSED: "warning" }[status] ??
    "subdued"
  );
}

// Pass the store's time zone (getShopTimezone): without one, the server
// renders in UTC and an evening start can show as the next day.
export function formatDate(dateString, timeZone) {
  if (!dateString) return "—";
  return new Date(dateString).toLocaleDateString("en-US", {
    timeZone: timeZone || undefined,
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
