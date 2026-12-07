/**
 * Discount combinations ("combines with") shared by the discount editors.
 * Form field names match the Combined and Bulk editors.
 */

export const ALL_COMBINATIONS = { productDiscounts: true, orderDiscounts: true, shippingDiscounts: true };
export const NO_COMBINATIONS = { productDiscounts: false, orderDiscounts: false, shippingDiscounts: false };

const FIELDS = {
  productDiscounts: "combinesWithProductDiscounts",
  orderDiscounts: "combinesWithOrderDiscounts",
  shippingDiscounts: "combinesWithShippingDiscounts",
};

/** The saved combinations of a loaded discount, or `fallback` if it has none. */
export function combinationsFromDiscount(discount, fallback) {
  const c = discount?.combinesWith;
  if (!c) return fallback;
  return {
    productDiscounts: !!c.productDiscounts,
    orderDiscounts: !!c.orderDiscounts,
    shippingDiscounts: !!c.shippingDiscounts,
  };
}

/** Form fields for the combinations, for a plain-object fetcher.submit. */
export function combinationFields(combinations) {
  const fields = {};
  for (const [key, field] of Object.entries(FIELDS)) fields[field] = String(!!combinations[key]);
  return fields;
}

export function appendCombinations(data, combinations) {
  for (const [field, value] of Object.entries(combinationFields(combinations))) data.append(field, value);
}

/**
 * The combinesWith input from submitted form data. Falls back when the form
 * has no combination fields (a page loaded before they existed).
 */
export function combinationsFromForm(formData, fallback) {
  if (formData.get(FIELDS.productDiscounts) === null) return fallback;
  const result = {};
  for (const [key, field] of Object.entries(FIELDS)) result[key] = formData.get(field) === "true";
  return result;
}
