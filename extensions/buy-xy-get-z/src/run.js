/**
 * Buy X, Buy Y, Get Z free.
 *
 * Collection-based slots use inAnyCollection input query variables
 * populated from a metafield at runtime.
 * Product-based slots are matched by product ID stored in the config.
 *
 * Each buy slot needs either a minimum quantity of items or a minimum
 * purchase amount (in the shop currency, converted to the cart's). Y can be
 * turned off ("none") for a single buy rule.
 *
 * A unit counts toward at most one slot, and gift units never count toward
 * the buy rule. When a product matches several slots (e.g. both X and Z), a
 * unit is only made free if X and Y can still be met by the rest of the
 * cart — however the lines overlap.
 */

// Past this many distinct subset sums, two amount slots that share lines
// fall back to a greedy split.
const MAX_SUBSET_SUMS = 5000;

const priceCents = (line) => Math.round(parseFloat(line.cost?.amountPerQuantity?.amount ?? '0') * 100);

/**
 * Whether two buy slots can both be met by the given units.
 * slots: [{ fits(line), mode: "quantity" | "amount", need }] (need in units or cents)
 * units: [{ line, count, price }] — remaining units per line.
 */
export function slotsSatisfiable(slots, units) {
  const gives = (slot, count, price) => (slot.mode === 'amount' ? count * price : count);

  if (slots.length === 1) {
    const [slot] = slots;
    const total = units.reduce((sum, u) => (slot.fits(u.line) ? sum + gives(slot, u.count, u.price) : sum), 0);
    return total >= slot.need;
  }

  // Units that fit only one slot go to it; only shared units need splitting.
  let [a, b] = slots;
  let needA = a.need;
  let needB = b.need;
  const shared = [];
  for (const u of units) {
    if (u.count <= 0) continue;
    const fitsA = a.fits(u.line);
    const fitsB = b.fits(u.line);
    if (fitsA && fitsB) shared.push(u);
    else if (fitsA) needA -= gives(a, u.count, u.price);
    else if (fitsB) needB -= gives(b, u.count, u.price);
  }
  if (needA <= 0 && needB <= 0) return true;
  if (needA <= 0) return shared.reduce((sum, u) => sum + gives(b, u.count, u.price), 0) >= needB;
  if (needB <= 0) return shared.reduce((sum, u) => sum + gives(a, u.count, u.price), 0) >= needA;

  if (a.mode === 'quantity' && b.mode === 'quantity') {
    return shared.reduce((sum, u) => sum + u.count, 0) >= needA + needB;
  }

  if (a.mode === 'amount' && b.mode === 'amount') {
    // Some split of the shared units must give A at least needA and leave B
    // at least needB: a subset sum within [needA, total - needB].
    const total = shared.reduce((sum, u) => sum + u.count * u.price, 0);
    const lo = needA;
    const hi = total - needB;
    if (hi < lo) return false;
    let sums = new Set([0]);
    for (const u of shared) {
      const next = new Set(sums);
      for (const base of sums) {
        for (let k = 1; k <= u.count; k++) {
          const v = base + k * u.price;
          if (v > hi) break;
          if (v >= lo) return true;
          next.add(v);
        }
      }
      sums = next;
      if (sums.size > MAX_SUBSET_SUMS) {
        // Greedy: give A the most expensive units until it's met.
        const prices = shared.flatMap((x) => Array(x.count).fill(x.price)).sort((p, q) => q - p);
        let toA = 0;
        for (const p of prices) {
          if (toA >= lo) break;
          toA += p;
        }
        return toA >= lo && toA <= hi;
      }
    }
    return false;
  }

  // One quantity slot, one amount slot: the quantity slot takes the cheapest
  // shared units, leaving the most value for the amount slot.
  if (a.mode === 'amount') {
    [a, b] = [b, a];
    [needA, needB] = [needB, needA];
  }
  let qtyLeft = needA;
  let valueLeft = 0;
  for (const u of [...shared].sort((p, q) => p.price - q.price)) {
    const take = Math.min(u.count, qtyLeft);
    qtyLeft -= take;
    valueLeft += (u.count - take) * u.price;
  }
  return qtyLeft <= 0 && valueLeft >= needB;
}

// Past this many search steps, gift choice falls back to cheapest first.
const MAX_GIFT_SEARCH_STEPS = 20000;

/**
 * How many units of each gift line to make free: as many as the buy rule
 * still allows, then the cheapest. `remaining` holds units per line and is
 * left as it was. zLines must be sorted cheapest first.
 */
function chooseGifts(zLines, maxFreeQty, remaining, fillable, buySlots) {
  // Cheapest units first, keeping each only if the buy rule still holds.
  // With quantity rules only this is optimal (the choices form a matroid).
  const greedy = new Map();
  let freeLeft = maxFreeQty;
  for (const line of zLines) {
    while (freeLeft > 0 && remaining.get(line.id) > 0) {
      remaining.set(line.id, remaining.get(line.id) - 1);
      if (!fillable()) {
        remaining.set(line.id, remaining.get(line.id) + 1);
        break;
      }
      greedy.set(line.id, (greedy.get(line.id) ?? 0) + 1);
      freeLeft -= 1;
    }
  }
  for (const [id, qty] of greedy) remaining.set(id, remaining.get(id) + qty);
  if (buySlots.every((slot) => slot.mode === 'quantity')) return greedy;

  // With a purchase amount, a cheap gift can cost the buy rule more than a
  // pricier one, so search. Taking more units only makes the rule harder,
  // so a choice that already breaks it is not extended.
  let best = { count: [...greedy.values()].reduce((a, b) => a + b, 0), cost: Infinity, pick: greedy };
  let steps = 0;
  const pick = new Map();
  function search(i, count, cost, budget) {
    if (++steps > MAX_GIFT_SEARCH_STEPS) return;
    if (count > best.count || (count === best.count && cost < best.cost)) {
      best = { count, cost, pick: new Map(pick) };
    }
    if (i === zLines.length || budget === 0) return;
    const line = zLines[i];
    const price = priceCents(line);
    const max = Math.min(remaining.get(line.id), budget);
    for (let k = max; k >= 0; k--) {
      remaining.set(line.id, remaining.get(line.id) - k);
      if (k === 0 || fillable()) {
        pick.set(line.id, k);
        search(i + 1, count + k, cost + k * price, budget - k);
      }
      remaining.set(line.id, remaining.get(line.id) + k);
      if (steps > MAX_GIFT_SEARCH_STEPS) break;
    }
    pick.delete(line.id);
  }
  search(0, 0, 0, maxFreeQty);
  return best.pick;
}

export function run(input) {
  const configValue = input.discount?.metafield?.value;
  if (!configValue) {
    console.log("[BuyXYGetZ] config: NULL");
    return { operations: [] };
  }

  let config;
  try {
    config = JSON.parse(configValue);
  } catch (e) {
    console.log("[BuyXYGetZ] JSON parse error:", e.message);
    return { operations: [] };
  }

  const { title, minQuantityX = 1, minQuantityY = 1, maxFreeQty = 1 } = config;
  const lines = input.cart.lines;
  const rate = parseFloat(input.presentmentCurrencyRate ?? '1') || 1;

  function matchesSlot(line, slotType, slotId, slotFlag) {
    const product = line.merchandise?.product;
    if (!product) return false;
    if (slotType === 'product') return product.id === slotId;
    return product[slotFlag] === true;
  }

  function buySlot(mode, minQuantity, minAmount, fits) {
    if (mode === 'amount') return { fits, mode, need: Math.round(parseFloat(minAmount ?? 0) * rate * 100) };
    return { fits, mode: 'quantity', need: minQuantity };
  }

  const buySlots = [buySlot(config.xMode, minQuantityX, config.minAmountX, (line) => matchesSlot(line, config.xType, config.xId, 'isX'))];
  if (config.yMode !== 'none') {
    buySlots.push(buySlot(config.yMode, minQuantityY, config.minAmountY, (line) => matchesSlot(line, config.yType, config.yId, 'isY')));
  }

  const remaining = new Map();
  for (const line of lines) {
    remaining.set(line.id, line.quantity);
  }

  const buySlotsFillable = () =>
    slotsSatisfiable(
      buySlots,
      lines.map((line) => ({ line, count: remaining.get(line.id), price: priceCents(line) }))
    );

  if (!buySlotsFillable()) return { operations: [] };

  const zLines = lines
    .filter((line) => matchesSlot(line, config.zType, config.zId, 'isZ'))
    .sort((a, b) => priceCents(a) - priceCents(b));

  const freeQty = chooseGifts(zLines, maxFreeQty, remaining, buySlotsFillable, buySlots);
  const freeCount = [...freeQty.values()].reduce((sum, qty) => sum + qty, 0);

  const candidates = [...freeQty].filter(([, qty]) => qty > 0).map(([id, qty]) => ({
    message: title || "Free gift!",
    targets: [{ cartLine: { id, quantity: qty } }],
    value: { percentage: { value: 100 } },
  }));

  if (!candidates.length) return { operations: [] };

  console.log("[BuyXYGetZ] Discounting", freeCount, "Z item(s)");

  return {
    operations: [
      {
        productDiscountsAdd: {
          candidates,
          selectionStrategy: "ALL",
        },
      },
    ],
  };
}
