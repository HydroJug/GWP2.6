import { describe, it, expect } from 'vitest';
import { run } from './run';

// "Buy two All Cups, get a Traveler (20oz) free": X and Y are both the cups
// collection, Z is the Traveler product, which is also in the collection.
const cupsConfig = {
  xType: 'collection', xId: 'cups', minQuantityX: 1,
  yType: 'collection', yId: 'cups', minQuantityY: 1,
  zType: 'product', zId: 'traveler20', maxFreeQty: 1,
};

function line(id, productId, quantity, { inCups = true, price = '39.99' } = {}) {
  return {
    id,
    quantity,
    cost: { amountPerQuantity: { amount: price } },
    merchandise: { product: { id: productId, isX: inCups, isY: inCups, isZ: false } },
  };
}

function input(lines, config = cupsConfig) {
  return { cart: { lines }, discount: { metafield: { value: JSON.stringify(config) } } };
}

function freeTargets(result) {
  return (result.operations[0]?.productDiscountsAdd.candidates ?? []).flatMap((c) => c.targets);
}

function freeCount(result) {
  return freeTargets(result).reduce((sum, t) => sum + t.cartLine.quantity, 0);
}

describe('buy XY get Z', () => {
  it('spends other cups on the buy slots when the gift is listed first', () => {
    const result = run(input([line('traveler', 'traveler20', 1), line('sport', 'sport', 2)]));
    expect(freeTargets(result)).toEqual([{ cartLine: { id: 'traveler', quantity: 1 } }]);
  });

  it('still gives the gift when it is listed last', () => {
    const result = run(input([line('sport', 'sport', 2), line('traveler', 'traveler20', 1)]));
    expect(freeTargets(result)).toEqual([{ cartLine: { id: 'traveler', quantity: 1 } }]);
  });

  it('uses gift-eligible items for the buy slots when nothing else qualifies', () => {
    const result = run(input([line('traveler', 'traveler20', 3)]));
    expect(freeTargets(result)).toEqual([{ cartLine: { id: 'traveler', quantity: 1 } }]);
  });

  it('gives no gift with only enough items for the buy slots', () => {
    expect(run(input([line('traveler', 'traveler20', 2)])).operations).toEqual([]);
    expect(run(input([line('traveler', 'traveler20', 1), line('sport', 'sport', 1)])).operations).toEqual([]);
  });

  it('ignores items outside the buy collection', () => {
    const result = run(input([
      line('traveler', 'traveler20', 1),
      line('sport', 'sport', 1),
      line('lid', 'lid', 3, { inCups: false, price: '9.99' }),
    ]));
    expect(result.operations).toEqual([]);
  });

  it('leaves the narrower buy slot its only line', () => {
    // X = cups, Y = the Sport product: X must take a Traveler so Y gets the Sport.
    const config = { ...cupsConfig, yType: 'product', yId: 'sport' };
    for (const lines of [
      [line('traveler', 'traveler20', 2), line('sport', 'sport', 1)],
      [line('sport', 'sport', 1), line('traveler', 'traveler20', 2)],
    ]) {
      expect(freeTargets(run(input(lines, config)))).toEqual([{ cartLine: { id: 'traveler', quantity: 1 } }]);
    }
  });

  it('can require a purchase amount with no second rule', () => {
    // Spend $45 on cups, get a $9.99 lid free.
    const config = {
      xType: 'collection', xId: 'cups', xMode: 'amount', minAmountX: 45,
      yMode: 'none',
      zType: 'product', zId: 'lid', maxFreeQty: 1,
    };
    const lid = line('lid', 'lid', 1, { inCups: false, price: '9.99' });
    expect(freeTargets(run(input([line('sport', 'sport', 1, { price: '44.99' }), lid], config)))).toEqual([]);
    expect(freeTargets(run(input([line('sport', 'sport', 1, { price: '45.00' }), lid], config))))
      .toEqual([{ cartLine: { id: 'lid', quantity: 1 } }]);
  });

  it('does not count the gift toward the purchase amount', () => {
    // The lid is a cup here too; $40 + $10 lid only reaches $45 with the lid.
    const config = {
      xType: 'collection', xId: 'cups', xMode: 'amount', minAmountX: 45,
      yMode: 'none',
      zType: 'product', zId: 'lid', maxFreeQty: 1,
    };
    const lines = [line('sport', 'sport', 1, { price: '40.00' }), line('lid', 'lid', 1, { price: '10.00' })];
    expect(run(input(lines, config)).operations).toEqual([]);
  });

  it('converts the purchase amount to the cart currency', () => {
    const config = {
      xType: 'collection', xId: 'cups', xMode: 'amount', minAmountX: 45,
      yMode: 'none',
      zType: 'product', zId: 'lid', maxFreeQty: 1,
    };
    // $45 shop currency at 1.5 = 67.50 in the cart's currency.
    const lid = line('lid', 'lid', 1, { inCups: false, price: '15.00' });
    const at = (price) => ({ ...input([line('sport', 'sport', 1, { price }), lid], config), presentmentCurrencyRate: '1.5' });
    expect(run(at('67.49')).operations).toEqual([]);
    expect(freeCount(run(at('67.50')))).toBe(1);
  });

  it('gives the most gifts any split of the cart allows', () => {
    // Every product is a different mix of slots; each config sets which
    // products X, Y and Z accept and how X and Y are measured. Compare
    // against trying every split.
    const products = ['a', 'b', 'c'];
    const prices = { a: '10.00', b: '25.00', c: '40.00' };
    const rules = [
      { mode: 'quantity', min: 1 },
      { mode: 'quantity', min: 2 },
      { mode: 'amount', min: 30 },
      { mode: 'amount', min: 60 },
    ];
    const configs = [];
    for (const xs of [['a'], ['a', 'b'], ['a', 'b', 'c']]) {
      for (const ys of [['b'], ['a', 'c'], ['a', 'b', 'c']]) {
        for (const zs of [['a'], ['c'], ['a', 'b']]) {
          for (const x of rules) {
            for (const y of [...rules, { mode: 'none' }]) {
              for (const maxFreeQty of [1, 2]) configs.push({ xs, ys, zs, x, y, maxFreeQty });
            }
          }
        }
      }
    }

    for (const c of configs) {
      const config = {
        xType: 'collection', yType: 'collection', zType: 'collection',
        xMode: c.x.mode, minQuantityX: c.x.min, minAmountX: c.x.min,
        yMode: c.y.mode, minQuantityY: c.y.min, minAmountY: c.y.min,
        maxFreeQty: c.maxFreeQty,
      };
      for (let qa = 0; qa <= 3; qa++) {
        for (let qb = 0; qb <= 2; qb++) {
          for (let qc = 0; qc <= 2; qc++) {
            const qtys = [qa, qb, qc];
            const lines = products
              .map((p, i) => ({
                id: p,
                quantity: qtys[i],
                cost: { amountPerQuantity: { amount: prices[p] } },
                merchandise: {
                  product: { id: p, isX: c.xs.includes(p), isY: c.ys.includes(p), isZ: c.zs.includes(p) },
                },
              }))
              .filter((l) => l.quantity > 0);
            expect(freeCount(run(input(lines, config))), JSON.stringify({ c, qtys })).toBe(bestSplit(lines, c));
          }
        }
      }
    }
  });
});

// Most gift units over every way to split each line's units between X, Y,
// Z and nothing, with X and Y met.
function bestSplit(lines, c) {
  const met = (rule, count, value) =>
    rule.mode === 'none' || (rule.mode === 'amount' ? value >= rule.min : count >= rule.min);
  let best = 0;
  function go(i, xCount, xValue, yCount, yValue, z) {
    if (i === lines.length) {
      if (met(c.x, xCount, xValue) && met(c.y, yCount, yValue)) best = Math.max(best, Math.min(z, c.maxFreeQty));
      return;
    }
    const { quantity, cost, merchandise: { product: p } } = lines[i];
    const price = parseFloat(cost.amountPerQuantity.amount);
    const useY = p.isY && c.y.mode !== 'none';
    for (let ux = 0; ux <= (p.isX ? quantity : 0); ux++) {
      for (let uy = 0; uy <= (useY ? quantity - ux : 0); uy++) {
        const free = p.isZ ? quantity - ux - uy : 0;
        go(i + 1, xCount + ux, xValue + ux * price, yCount + uy, yValue + uy * price, z + free);
      }
    }
  }
  go(0, 0, 0, 0, 0, 0);
  return best;
}
