import { Banner, Box, Text } from "@shopify/polaris";

/**
 * Banners for a discount list page, from loadDiscountList's pageData.
 *
 * - loadError: the list is missing discounts because a request failed or ran
 *   out of time. Pages show the table instead of their "No discounts yet"
 *   empty state while this is set.
 * - loadNotice: the list loaded but was capped.
 */
export default function DiscountListBanners({ loadError, loadNotice }) {
  return (
    <>
      {loadError && (
        <Box paddingBlockEnd="400">
          <Banner tone="critical" title="Couldn't load all discounts">
            <Text as="p" variant="bodyMd">{loadError}</Text>
          </Banner>
        </Box>
      )}
      {loadNotice && (
        <Box paddingBlockEnd="400">
          <Banner tone="warning" title="Some discounts may not be listed">
            <Text as="p" variant="bodyMd">{loadNotice}</Text>
          </Banner>
        </Box>
      )}
    </>
  );
}
