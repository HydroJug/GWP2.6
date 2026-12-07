/**
 * Buy X, Buy Y, Get Z free.
 *
 * Collection-based slots use inAnyCollection input query variables
 * populated from a metafield at runtime.
 * Product-based slots are matched by product ID stored in the config.
 *
 * A unit counts toward at most one slot. When a product matches several
 * slots (e.g. both X and Z), the buy rule must still be met by the units
 * left after the gift, so a unit is only made free if X and Y can still
 * be filled from the rest of the cart — however the lines overlap.
 */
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

  function matchesSlot(line, slotType, slotId, slotFlag) {
    const product = line.merchandise?.product;
    if (!product) return false;
    if (slotType === 'product') return product.id === slotId;
    return product[slotFlag] === true;
  }

  const buySlots = [
    [(line) => matchesSlot(line, config.xType, config.xId, 'isX'), minQuantityX],
    [(line) => matchesSlot(line, config.yType, config.yId, 'isY'), minQuantityY],
  ];

  const remaining = new Map();
  for (const line of lines) {
    remaining.set(line.id, line.quantity);
  }

  // Whether X and Y can both be filled from the remaining units. By Hall's
  // theorem this holds when every group of slots needs no more units than
  // the lines that fit any slot in the group hold.
  function buySlotsFillable() {
    for (const mask of [1, 2, 3]) {
      const inGroup = buySlots.filter((_, i) => mask & (1 << i));
      const needed = inGroup.reduce((sum, [, qty]) => sum + qty, 0);
      if (needed <= 0) continue;
      const available = lines.reduce(
        (sum, line) => (inGroup.some(([fits]) => fits(line)) ? sum + remaining.get(line.id) : sum),
        0
      );
      if (needed > available) return false;
    }
    return true;
  }

  if (!buySlotsFillable()) return { operations: [] };

  // Cheapest gift-eligible units first; keep a unit free only if the buy
  // slots can still be filled without it.
  const zLines = lines
    .filter((line) => matchesSlot(line, config.zType, config.zId, 'isZ'))
    .sort((a, b) => {
      const priceA = parseFloat(a.cost?.amountPerQuantity?.amount ?? '0');
      const priceB = parseFloat(b.cost?.amountPerQuantity?.amount ?? '0');
      return priceA - priceB;
    });

  let freeLeft = maxFreeQty;
  const freeQty = new Map();
  for (const line of zLines) {
    while (freeLeft > 0 && remaining.get(line.id) > 0) {
      remaining.set(line.id, remaining.get(line.id) - 1);
      if (!buySlotsFillable()) {
        remaining.set(line.id, remaining.get(line.id) + 1);
        break;
      }
      freeQty.set(line.id, (freeQty.get(line.id) ?? 0) + 1);
      freeLeft -= 1;
    }
  }

  const candidates = [...freeQty].map(([id, qty]) => ({
    message: title || "Free gift!",
    targets: [{ cartLine: { id, quantity: qty } }],
    value: { percentage: { value: 100 } },
  }));

  if (!candidates.length) return { operations: [] };

  console.log("[BuyXYGetZ] Discounting", maxFreeQty - freeLeft, "Z item(s)");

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
