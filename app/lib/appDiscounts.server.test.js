// Run with `npm test`. Uses a fake admin.graphql and a virtual clock:
// sleeping advances Date.now() instantly, and every wait is recorded.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { loadDiscountList, LOAD_ERROR } from "./appDiscounts.server.js";

let now;
let slept;
const real = { now: Date.now, setTimeout: globalThis.setTimeout, error: console.error };
before(() => {
  Date.now = () => now;
  globalThis.setTimeout = (fn, ms) => {
    slept.push(ms);
    now += ms;
    fn();
    return 0;
  };
  console.error = () => {}; // expected failures log
});
after(() => {
  Date.now = real.now;
  globalThis.setTimeout = real.setTimeout;
  console.error = real.error;
});
beforeEach(() => {
  now = 1_000_000;
  slept = [];
});

const FUNCTIONS = {
  data: {
    shop: { ianaTimezone: "America/Denver" },
    shopifyFunctions: {
      nodes: [
        { id: "F1", title: "POS Only Discount", apiType: "discount" },
        { id: "F1b", title: "POS Only Discount", apiType: "discount" },
        { id: "X", title: "POS Only Discount", apiType: "cart_transform" },
        { id: "F2", title: "Other", apiType: "discount" },
      ],
    },
  },
};
const match = { matchFunction: (f) => f.title === "POS Only Discount" };

const node = (n, fn = "F1") => ({
  id: `gid://shopify/DiscountAutomaticNode/${n}`,
  discount: {
    title: `D${n}`,
    status: "ACTIVE",
    startsAt: new Date(Date.UTC(2026, 0, 1 + (n % 365))).toISOString(),
    appDiscountType: { functionId: fn },
  },
});
// Cost info as Shopify reports it; a page costs `requested` points.
const cost = (available, requested = 250, restoreRate = 50) => ({
  cost: { requestedQueryCost: requested, throttleStatus: { maximumAvailable: 1000, currentlyAvailable: available, restoreRate } },
});
const page = (nodes, nextCursor, extensions) =>
  new Response(
    JSON.stringify({
      data: { discountNodes: { pageInfo: { hasNextPage: !!nextCursor, endCursor: nextCursor }, nodes } },
      extensions,
    })
  );
// What the Shopify library throws for a THROTTLED GraphQL response.
const throttledError = (available) => () => {
  const e = new Error("Throttled");
  e.body = {
    errors: { graphQLErrors: [{ message: "Throttled", extensions: { code: "THROTTLED" } }] },
    extensions: cost(available),
  };
  throw e;
};
// What it throws for HTTP 429.
const http429 = (seconds) => () => {
  const e = new Error("Shopify is throttling requests");
  e.response = { retryAfter: seconds };
  throw e;
};

/** Fake admin: `pages` answers each discount-page request in turn. */
function fakeAdmin(pages, functions = () => new Response(JSON.stringify(FUNCTIONS))) {
  const requests = [];
  return {
    requests,
    graphql: async (query, opts) => {
      if (query.includes("shopifyFunctions")) return functions();
      assert.match(query, /query: "type:app"/);
      assert.equal(opts.variables.first, 50);
      requests.push(opts.variables);
      const next = pages.shift();
      assert.ok(next, "unexpected extra page request");
      return next();
    },
  };
}

test("reads every page and returns rows for only this page's discount functions", async () => {
  const admin = fakeAdmin([() => page([node(1), node(2, "F2")], "c1", cost(750)), () => page([node(3, "F1b")], null, cost(500))]);
  const r = await loadDiscountList(admin, match);
  // F2 is another function's discount; newest start first.
  assert.deepEqual(
    r.discounts.map((d) => [d.title, d.discountType, d.code]),
    [["D3", "automatic", null], ["D1", "automatic", null]]
  );
  assert.equal(admin.requests[1].after, "c1");
  assert.deepEqual(r.pageData, {
    functionId: "F1b",
    functionsLoaded: true,
    timezone: "America/Denver",
    loadError: null,
    loadNotice: null,
  });
  assert.deepEqual(slept, [], "no waiting while the bucket has room");
});

test("waits for points before the next page when the bucket is low", async () => {
  // 50 available, 250 needed, 50/s back: 4 s, plus 100 ms margin.
  const admin = fakeAdmin([() => page([node(1)], "c1", cost(50)), () => page([node(2)], null)]);
  const r = await loadDiscountList(admin, match);
  assert.deepEqual(slept, [4100]);
  assert.equal(r.pageData.loadError, null);
  assert.equal(r.discounts.length, 2);
});

test("THROTTLED: waits as long as Shopify's throttle status says, then retries", async () => {
  const admin = fakeAdmin([throttledError(0), () => page([node(1)], null)]);
  const r = await loadDiscountList(admin, match);
  assert.deepEqual(slept, [5100]);
  assert.equal(r.discounts.length, 1);
  assert.equal(r.pageData.loadError, null);
});

test("HTTP 429: waits for Retry-After, then retries", async () => {
  const admin = fakeAdmin([http429(2), () => page([node(1)], null)]);
  const r = await loadDiscountList(admin, match);
  assert.deepEqual(slept, [2000]);
  assert.equal(r.pageData.loadError, null);
});

test("gives up after 3 throttled retries and keeps what loaded", async () => {
  const admin = fakeAdmin([() => page([node(1)], "c1"), ...Array(4).fill(http429(1))]);
  const r = await loadDiscountList(admin, match);
  assert.deepEqual(slept, [1000, 1000, 1000]);
  assert.equal(r.discounts.length, 1);
  assert.equal(r.pageData.loadError, LOAD_ERROR);
});

test("stops inside the 15 s budget and says the list is partial", async () => {
  // Every page leaves the bucket empty and it refills at 25/s: 10 s per page.
  const admin = fakeAdmin([
    () => page([node(1)], "c1", cost(0, 250, 25)),
    () => page([node(2)], "c2", cost(0, 250, 25)),
    () => page([node(3)], null),
  ]);
  const start = now;
  const r = await loadDiscountList(admin, match);
  assert.ok(now - start <= 15_000, `took ${now - start} ms`);
  assert.equal(admin.requests.length, 2);
  assert.equal(r.discounts.length, 2);
  assert.match(r.pageData.loadError, /only the 2 most recently created/);
});

test("a wait that would pass the budget isn't started", async () => {
  const admin = fakeAdmin([http429(20)]);
  const r = await loadDiscountList(admin, match);
  assert.deepEqual(slept, []);
  assert.match(r.pageData.loadError, /no discounts loaded/);
});

test("stops at 5,000 discounts with a notice, not an error", async () => {
  const full = Array.from({ length: 50 }, (_, i) => node(i));
  const admin = fakeAdmin(Array.from({ length: 100 }, (_, i) => () => page(full, `c${i}`)));
  const r = await loadDiscountList(admin, match);
  assert.equal(r.discounts.length, 5000);
  assert.equal(admin.requests.length, 100);
  assert.equal(r.pageData.loadError, null);
  assert.match(r.pageData.loadNotice, /more than 5,000/);
});

test("a non-throttle failure keeps the partial list and isn't retried", async () => {
  const admin = fakeAdmin([
    () => page([node(1)], "c1"),
    () => new Response(JSON.stringify({ errors: [{ message: "Access denied" }] })),
  ]);
  const r = await loadDiscountList(admin, match);
  assert.equal(r.discounts.length, 1);
  assert.equal(r.pageData.loadError, LOAD_ERROR);
  assert.deepEqual(slept, []);
});

test("a thrown error partway keeps the partial list", async () => {
  const admin = fakeAdmin([
    () => page([node(1)], "c1"),
    () => {
      throw new Error("boom");
    },
  ]);
  const r = await loadDiscountList(admin, match);
  assert.equal(r.discounts.length, 1);
  assert.equal(r.pageData.loadError, LOAD_ERROR);
  assert.equal(r.pageData.functionsLoaded, true);
});

test("functions query failing: error banner, no 'not deployed', UTC", async () => {
  const admin = fakeAdmin([() => page([node(1)], null)], () => {
    throw new Error("down");
  });
  const r = await loadDiscountList(admin, match);
  assert.equal(r.pageData.functionsLoaded, false);
  assert.equal(r.pageData.functionId, null);
  assert.equal(r.pageData.loadError, LOAD_ERROR);
  assert.equal(r.pageData.timezone, "UTC");
});

test("function missing and list failing: both show", async () => {
  const noFunctions = () =>
    new Response(JSON.stringify({ data: { shop: { ianaTimezone: "UTC" }, shopifyFunctions: { nodes: [] } } }));
  const admin = fakeAdmin([() => new Response(JSON.stringify({ errors: [{ message: "boom" }] }))], noFunctions);
  const r = await loadDiscountList(admin, match);
  assert.equal(r.pageData.functionsLoaded, true);
  assert.equal(r.pageData.functionId, null);
  assert.equal(r.pageData.loadError, LOAD_ERROR);
});

test("a re-auth Response from either query is passed through", async () => {
  const redirect = () => {
    throw new Response(null, { status: 302 });
  };
  await assert.rejects(loadDiscountList(fakeAdmin([redirect]), match), (e) => e instanceof Response);
  await assert.rejects(loadDiscountList(fakeAdmin([() => page([], null)], redirect), match), (e) => e instanceof Response);
});

test("toRow replaces the row shape", async () => {
  const admin = fakeAdmin([() => page([node(1), node(2), node(3, "F2")], null)]);
  const r = await loadDiscountList(admin, { ...match, toRow: (n) => ({ id: n.id, startsAt: n.discount.startsAt, extra: true }) });
  assert.deepEqual(r.discounts.map((d) => [d.id.split("/").pop(), d.extra]), [["2", true], ["1", true]]);
});
