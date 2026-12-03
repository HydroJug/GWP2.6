/**
 * Shared utilities for querying and displaying app discounts.
 */

/**
 * Keep only the discount nodes (from loadDiscountList) that belong to the given functionId(s).
 * Accepts a single ID string or an array of IDs to handle multiple function versions.
 */
export function filterDiscountsByFunction(nodes, functionIds) {
  if (!functionIds || !nodes) return [];
  const idSet = new Set(Array.isArray(functionIds) ? functionIds : [functionIds]);
  if (idSet.size === 0) return [];

  return nodes
    .filter((n) => {
      const d = n.discount;
      return d?.appDiscountType?.functionId && idSet.has(d.appDiscountType.functionId);
    })
    .map((n) => {
      const d = n.discount;
      const isCode = !!d.codes;
      return {
        id: n.id,
        title: d.title,
        discountType: isCode ? "code" : "automatic",
        code: isCode ? (d.codes?.edges?.[0]?.node?.code ?? null) : null,
        status: d.status,
        startsAt: d.startsAt,
        endsAt: d.endsAt,
      };
    })
    .sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt));
}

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
