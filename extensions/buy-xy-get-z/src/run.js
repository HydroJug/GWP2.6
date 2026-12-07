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
 *
 * Shopify caps a Function run at a fixed instruction budget, and a JS
 * Function is slow per operation, so everything below is a handful of
 * linear passes over the cart: no searching, no sorting inside loops.
 */

const priceCents = (line) => Math.round(parseFloat(line.cost?.amountPerQuantity?.amount ?? '0') * 100);

/**
 * Whether the buy slots can all be met by the units' remaining counts.
 * slots: [{ key: "inX" | "inY", mode: "quantity" | "amount", need }]
 *   (need in units or cents)
 * units: [{ count, price, inX, inY }] sorted priciest first.
 *
 * Always right for quantity rules. With two amount rules over the same
 * items it tries a few real splits instead of an exact subset sum, so a
 * rare cart that could qualify reads as not qualifying (one gift fewer);
 * it never reads a cart as qualifying when it doesn't.
 */
export function slotsSatisfiable(slots, units) {
  const gives = (slot, u) => (slot.mode === 'amount' ? u.count * u.price : u.count);

  if (slots.length === 1) {
    const [slot] = slots;
    let total = 0;
    for (const u of units) if (u[slot.key]) total += gives(slot, u);
    return total >= slot.need;
  }

  // Units that fit only one slot go to it; only shared units need splitting.
  let [a, b] = slots;
  let needA = a.need;
  let needB = b.need;
  const shared = [];
  for (const u of units) {
    if (u.count <= 0) continue;
    const fitsA = u[a.key];
    const fitsB = u[b.key];
    if (fitsA && fitsB) shared.push(u);
    else if (fitsA) needA -= gives(a, u);
    else if (fitsB) needB -= gives(b, u);
  }
  const sum = (slot) => shared.reduce((acc, u) => acc + gives(slot, u), 0);
  if (needA <= 0 && needB <= 0) return true;
  if (needA <= 0) return sum(b) >= needB;
  if (needB <= 0) return sum(a) >= needA;

  if (a.mode === 'quantity' && b.mode === 'quantity') {
    return sum(a) >= needA + needB;
  }

  if (a.mode === 'amount' && b.mode === 'amount') {
    const total = sum(a);
    if (total < needA + needB) return false;
    // Give one slot units (priciest or cheapest first) until it's met, and
    // check the rest covers the other. Each is a real split.
    const fill = (need, ascending) => {
      let taken = 0;
      for (let i = 0; i < shared.length && taken < need; i++) {
        const u = shared[ascending ? shared.length - 1 - i : i];
        taken += Math.min(u.count, Math.ceil((need - taken) / u.price)) * u.price;
      }
      return taken;
    };
    for (const [need, otherNeed] of [[needA, needB], [needB, needA]]) {
      for (const ascending of [false, true]) {
        const taken = fill(need, ascending);
        if (taken >= need && total - taken >= otherNeed) return true;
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
  for (let i = shared.length - 1; i >= 0; i--) {
    const u = shared[i];
    const take = Math.min(u.count, qtyLeft);
    qtyLeft -= take;
    valueLeft += (u.count - take) * u.price;
  }
  return qtyLeft <= 0 && valueLeft >= needB;
}

/**
 * How many units of each gift line to make free: as many as the buy rule
 * still allows, then the cheapest. Works on the units' counts and leaves
 * them as they were. zUnits must be sorted cheapest first.
 *
 * With quantity rules only, one cheapest-first pass is optimal (the choices
 * form a matroid). With a purchase amount, a cheap gift can cost the buy
 * rule more than a pricier one, so when that pass falls short of the
 * maximum, two more orders are tried and the best result is kept.
 */
function chooseGifts(zUnits, maxFreeQty, fillable, buySlots) {
  function greedyPass(ordered) {
    const pick = new Map();
    let freeLeft = maxFreeQty;
    let cost = 0;
    for (const u of ordered) {
      if (freeLeft === 0) break;
      const have = u.count;
      // Taking more units only makes the buy rule harder, so binary-search
      // the most units of this line that still leave it satisfiable.
      let lo = 0;
      let hi = Math.min(have, freeLeft);
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        u.count = have - mid;
        if (fillable()) lo = mid;
        else hi = mid - 1;
      }
      u.count = have - lo;
      if (lo > 0) {
        pick.set(u, lo);
        freeLeft -= lo;
        cost += lo * u.price;
      }
    }
    for (const [u, qty] of pick) u.count += qty;
    return { pick, count: maxFreeQty - freeLeft, cost };
  }

  const cheapest = greedyPass(zUnits);
  if (cheapest.count === maxFreeQty || buySlots.every((slot) => slot.mode === 'quantity')) {
    return cheapest.pick;
  }

  const helpsBuy = (u) => buySlots.some((slot) => u[slot.key]);
  let best = cheapest;
  for (const ordered of [
    // Gifts that don't count toward any buy slot first, then cheapest.
    [...zUnits.filter((u) => !helpsBuy(u)), ...zUnits.filter(helpsBuy)],
    // Priciest first: a pricey gift can free up what cheap ones block.
    [...zUnits].reverse(),
  ]) {
    const pass = greedyPass(ordered);
    if (pass.count > best.count || (pass.count === best.count && pass.cost < best.cost)) best = pass;
  }
  return best.pick;
}

export function run(input) {
  const configValue = input.discount?.metafield?.value;
  if (!configValue) return { operations: [] };

  let config;
  try {
    config = JSON.parse(configValue);
  } catch (e) {
    console.log("[BuyXYGetZ] JSON parse error:", e.message);
    return { operations: [] };
  }

  const { title, minQuantityX = 1, minQuantityY = 1, maxFreeQty = 1 } = config;
  const rate = parseFloat(input.presentmentCurrencyRate ?? '1') || 1;

  // Reading Function input is expensive per property, so copy what's needed
  // into plain objects once and never touch the input again.
  function matchesSlot(product, slotType, slotId, slotFlag) {
    if (!product) return false;
    if (slotType === 'product') return product.id === slotId;
    return product[slotFlag] === true;
  }
  const units = input.cart.lines.map((line) => {
    const product = line.merchandise?.product;
    return {
      id: line.id,
      count: line.quantity,
      price: priceCents(line),
      inX: matchesSlot(product, config.xType, config.xId, 'isX'),
      inY: matchesSlot(product, config.yType, config.yId, 'isY'),
      inZ: matchesSlot(product, config.zType, config.zId, 'isZ'),
    };
  });
  units.sort((p, q) => q.price - p.price);

  function buySlot(key, mode, minQuantity, minAmount) {
    if (mode === 'amount') return { key, mode, need: Math.round(parseFloat(minAmount ?? 0) * rate * 100) };
    return { key, mode: 'quantity', need: minQuantity };
  }
  const buySlots = [buySlot('inX', config.xMode, minQuantityX, config.minAmountX)];
  if (config.yMode !== 'none') {
    buySlots.push(buySlot('inY', config.yMode, minQuantityY, config.minAmountY));
  }

  const fillable = () => slotsSatisfiable(buySlots, units);
  if (!fillable()) return { operations: [] };

  const zUnits = units.filter((u) => u.inZ).reverse(); // cheapest first
  const freeQty = chooseGifts(zUnits, maxFreeQty, fillable, buySlots);

  const candidates = [];
  for (const [u, qty] of freeQty) {
    if (qty <= 0) continue;
    candidates.push({
      message: title || "Free gift!",
      targets: [{ cartLine: { id: u.id, quantity: qty } }],
      value: { percentage: { value: 100 } },
    });
  }

  if (!candidates.length) return { operations: [] };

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
