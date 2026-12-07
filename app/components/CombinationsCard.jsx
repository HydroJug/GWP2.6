import { BlockStack, Card, Checkbox, Text } from "@shopify/polaris";

/** The "Combinations" card: which other discounts this one can stack with. */
export default function CombinationsCard({ value, onChange, children }) {
  const set = (key) => (checked) => onChange({ ...value, [key]: checked });
  return (
    <Card>
      <BlockStack gap="400">
        <BlockStack gap="100">
          <Text as="h2" variant="headingMd">Combinations</Text>
          <Text as="p" variant="bodyMd" tone="subdued">
            Choose which other discounts this one can stack with at checkout. The other
            discount must also allow combining with this one.
          </Text>
        </BlockStack>
        <BlockStack gap="200">
          <Checkbox label="Product discounts" checked={value.productDiscounts} onChange={set("productDiscounts")} />
          <Checkbox label="Order discounts" checked={value.orderDiscounts} onChange={set("orderDiscounts")} />
          <Checkbox label="Shipping discounts" checked={value.shippingDiscounts} onChange={set("shippingDiscounts")} />
        </BlockStack>
        {children}
      </BlockStack>
    </Card>
  );
}
