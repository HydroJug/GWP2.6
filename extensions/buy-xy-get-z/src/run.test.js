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

  it('gives the most gifts any split of the cart allows', () => {
    // Every product is a different mix of slots; each config sets which
    // products X, Y and Z accept. Compare against trying every split.
    const products = ['a', 'b', 'c'];
    const configs = [];
    for (const xs of [['a'], ['a', 'b'], ['a', 'b', 'c']]) {
      for (const ys of [['b'], ['a', 'c'], ['a', 'b', 'c']]) {
        for (const zs of [['a'], ['c'], ['a', 'b']]) {
          for (const [minQuantityX, minQuantityY, maxFreeQty] of [[1, 1, 1], [2, 1, 2], [1, 2, 3]]) {
            configs.push({ xs, ys, zs, minQuantityX, minQuantityY, maxFreeQty });
          }
        }
      }
    }

    for (const c of configs) {
      const config = {
        xType: 'collection', yType: 'collection', zType: 'collection',
        minQuantityX: c.minQuantityX, minQuantityY: c.minQuantityY, maxFreeQty: c.maxFreeQty,
      };
      for (let qa = 0; qa <= 3; qa++) {
        for (let qb = 0; qb <= 3; qb++) {
          for (let qc = 0; qc <= 3; qc++) {
            const qtys = [qa, qb, qc];
            const lines = products
              .map((p, i) => ({
                id: p,
                quantity: qtys[i],
                cost: { amountPerQuantity: { amount: '10' } },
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
// Z and nothing, with X and Y filled.
function bestSplit(lines, c) {
  let best = 0;
  function go(i, x, y, z) {
    if (i === lines.length) {
      if (x >= c.minQuantityX && y >= c.minQuantityY) best = Math.max(best, Math.min(z, c.maxFreeQty));
      return;
    }
    const { quantity, merchandise: { product: p } } = lines[i];
    for (let ux = 0; ux <= (p.isX ? quantity : 0); ux++) {
      for (let uy = 0; uy <= (p.isY ? quantity - ux : 0); uy++) {
        go(i + 1, x + ux, y + uy, z + (p.isZ ? quantity - ux - uy : 0));
      }
    }
  }
  go(0, 0, 0, 0);
  return best;
}
