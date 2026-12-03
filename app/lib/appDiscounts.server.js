/**
 * Loading for the app's discount list pages ("Manage discounts").
 *
 * Every list page calls loadDiscountList(): it reads the app's functions and
 * the store's time zone, and every app discount in the store, and returns the
 * page's own discounts as table rows.
 */
import { shopTimezoneFrom } from "../utils/shopTime.js";

const DEFAULT_NODE_FIELDS = `
  id
  discount {
    ... on DiscountAutomaticApp {
      title
      status
      startsAt
      endsAt
      appDiscountType { functionId }
    }
    ... on DiscountCodeApp {
      title
      status
      startsAt
      endsAt
      codes(first: 1) { edges { node { code } } }
      appDiscountType { functionId }
      usageLimit
      appliesOncePerCustomer
    }
  }
`;

// Each page of 50 costs roughly 250 query points, a quarter of a standard
// store's 1,000-point bucket.
const PAGE_SIZE = 50;
const MAX_DISCOUNTS = 5000;
// Stop well inside Vercel's function timeout and show what loaded.
const TIME_BUDGET_MS = 15_000;
const THROTTLE_RETRIES = 3;

export const LOAD_ERROR = "Couldn't load discounts from Shopify. Refresh the page to try again.";
const TIMEOUT_ERROR = (n) =>
  n === 0
    ? "Shopify was slow to respond, so no discounts loaded. Refresh the page to try again."
    : `Shopify was slow to respond, so only the ${n.toLocaleString("en-US")} most recently created app discounts were checked. Refresh the page to try again.`;
const CAP_NOTICE = `This store has more than ${MAX_DISCOUNTS.toLocaleString("en-US")} app discounts. Only the most recently created ${MAX_DISCOUNTS.toLocaleString("en-US")} were checked, so older ones aren't listed.`;

/**
 * @param admin  the Admin API client from authenticate.admin
 * @param matchFunction  (fn: { id, title, apiType }) => boolean, picks this
 *   page's function(s); only discount functions are offered. More than one
 *   matches only if two of the app's extensions share a title.
 * @param nodeFields  GraphQL selection for each discount node, if the page
 *   needs more than the default
 * @param toRow  (node) => row, if the page needs other columns than toRow's
 * @returns {{ discounts, pageData }}: `discounts` is this page's rows, newest
 *   start first; `pageData` is { functionId, functionsLoaded, timezone,
 *   loadError, loadNotice } for the page and DiscountListBanners
 */
export async function loadDiscountList(admin, { matchFunction, nodeFields = DEFAULT_NODE_FIELDS, toRow = defaultRow }) {
  const deadline = Date.now() + TIME_BUDGET_MS;
  const [fnData, list] = await Promise.all([
    loadFunctions(admin),
    fetchAppDiscounts(admin, nodeFields, deadline),
  ]);

  const functionsLoaded = Boolean(fnData.data?.shopifyFunctions);
  const fns = (fnData.data?.shopifyFunctions?.nodes ?? []).filter(
    (f) => f.apiType === "discount" && matchFunction(f)
  );
  const ids = new Set(fns.map((f) => f.id));
  const discounts = list.nodes
    .filter((n) => ids.has(n.discount?.appDiscountType?.functionId))
    .map(toRow)
    .sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt));
  return {
    discounts,
    pageData: {
      // For creating discounts. Function IDs don't change between deploys, so
      // there's normally one match; if there are more, Shopify doesn't
      // document the order, and this takes the last.
      functionId: fns.length ? fns[fns.length - 1].id : null,
      // When false, a missing functionId means "couldn't check", not "not deployed".
      functionsLoaded,
      timezone: shopTimezoneFrom(fnData),
      loadError: list.error ?? (functionsLoaded ? null : LOAD_ERROR),
      loadNotice: list.notice,
    },
  };
}

function defaultRow(n) {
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
}

async function loadFunctions(admin) {
  try {
    const res = await admin.graphql(
      `query { shop { ianaTimezone } shopifyFunctions(first: 25) { nodes { id title apiType } } }`
    );
    const body = await res.json();
    if (!body.data?.shopifyFunctions) console.error("[appDiscounts] functions query failed:", JSON.stringify(body.errors ?? body));
    return body;
  } catch (err) {
    // A thrown Response is the library asking to re-authenticate.
    if (err instanceof Response) throw err;
    console.error("[appDiscounts] functions query failed:", err.message);
    return {};
  }
}

/**
 * Every app discount in the store (Shopify's `type:app` filter), newest
 * created first. Filtering by type in the query matters: a store with many
 * ordinary discount codes would otherwise push app discounts off the pages.
 *
 * Returns { nodes, error, notice }. On error, `nodes` holds whatever loaded.
 */
async function fetchAppDiscounts(admin, nodeFields, deadline) {
  const query = `
    query AppDiscounts($first: Int!, $after: String) {
      discountNodes(first: $first, after: $after, query: "type:app", sortKey: CREATED_AT, reverse: true) {
        pageInfo { hasNextPage endCursor }
        nodes { ${nodeFields} }
      }
    }
  `;
  const nodes = [];
  let after = null;
  while (nodes.length < MAX_DISCOUNTS) {
    let page;
    try {
      page = await fetchPage(admin, query, { first: PAGE_SIZE, after }, deadline);
    } catch (err) {
      if (err instanceof Response) throw err;
      if (err instanceof OutOfTime) {
        console.error(`[appDiscounts] out of time after ${nodes.length} discounts`);
        return { nodes, error: TIMEOUT_ERROR(nodes.length), notice: null };
      }
      console.error("[appDiscounts] loading app discounts failed:", err.message);
      return { nodes, error: LOAD_ERROR, notice: null };
    }
    nodes.push(...page.conn.nodes);
    if (!page.conn.pageInfo.hasNextPage) return { nodes, error: null, notice: null };
    after = page.conn.pageInfo.endCursor;

    // Wait now if the bucket can't cover another page, rather than being
    // refused and retrying.
    const wait = waitForPoints(page.cost);
    if (wait > 0) {
      if (Date.now() + wait > deadline) {
        console.error(`[appDiscounts] out of time after ${nodes.length} discounts`);
        return { nodes, error: TIMEOUT_ERROR(nodes.length), notice: null };
      }
      await sleep(wait);
    }
  }
  console.error(`[appDiscounts] more than ${MAX_DISCOUNTS} app discounts; list truncated`);
  return { nodes, error: null, notice: CAP_NOTICE };
}

class OutOfTime extends Error {}

async function fetchPage(admin, query, variables, deadline) {
  for (let attempt = 0; ; attempt++) {
    if (Date.now() >= deadline) throw new OutOfTime();
    let body;
    let retryAfterMs = null;
    try {
      const res = await admin.graphql(query, { variables });
      body = await res.json();
    } catch (err) {
      if (err instanceof Response) throw err;
      // The library throws on GraphQL errors (GraphqlQueryError, the response
      // in err.body) and on HTTP 429 (HttpThrottlingError, with Retry-After).
      const retryAfter = err.response?.retryAfter;
      if (retryAfter) retryAfterMs = retryAfter * 1000;
      const errors = err.body?.errors?.graphQLErrors ?? [{ message: err.message }];
      body = { errors, extensions: err.body?.extensions };
    }

    const conn = body?.data?.discountNodes;
    if (conn) return { conn, cost: body.extensions?.cost };

    const errors = Array.isArray(body?.errors) ? body.errors : [body?.errors].filter(Boolean);
    const throttled =
      retryAfterMs != null ||
      errors.some((e) => e?.extensions?.code === "THROTTLED" || /throttl/i.test(e?.message ?? ""));
    if (!throttled || attempt >= THROTTLE_RETRIES) {
      throw new Error(errors.map((e) => e?.message ?? String(e)).join("; ") || "no data in response");
    }
    const wait = retryAfterMs ?? waitForPoints(body?.extensions?.cost, { refused: true }) ?? 1000 * (attempt + 1);
    if (Date.now() + wait > deadline) throw new OutOfTime();
    await sleep(wait);
  }
}

/**
 * How long until the bucket holds enough points for this query again, from
 * the cost Shopify reports with each response. `refused` means the query
 * wasn't run, so nothing was spent. Null if there's no cost information.
 */
function waitForPoints(cost, { refused = false } = {}) {
  const status = cost?.throttleStatus;
  const needed = cost?.requestedQueryCost;
  if (!status || !needed || !status.restoreRate) return refused ? null : 0;
  const short = needed - status.currentlyAvailable;
  if (short <= 0) return 0;
  return Math.ceil((short / status.restoreRate) * 1000) + 100;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
