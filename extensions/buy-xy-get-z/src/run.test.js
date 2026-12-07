import { describe, it, expect } from 'vitest';
import { run } from './run';

// "Buy two All Cups, get a Traveler (20oz) free": X and Y are both the cups
// collection, Z is the Traveler product, which is also in the collection.
const config = {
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

function input(lines) {
  return { cart: { lines }, discount: { metafield: { value: JSON.stringify(config) } } };
}

function freeTargets(result) {
  return (result.operations[0]?.productDiscountsAdd.candidates ?? []).flatMap((c) => c.targets);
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
});
