import { Banner, Box, Text } from "@shopify/polaris";

/**
 * Banners for a discount list page. Pass loadDiscountList's pageData and the
 * function's display name, e.g.
 *   <DiscountListBanners functionName="Bundle Builder" {...pageData} />
 *
 * - not deployed: the functions loaded and this page's function isn't there.
 *   Hidden when the functions lookup failed, since then we don't know.
 * - loadError: the list is missing discounts because a request failed or ran
 *   out of time. Pages show the table instead of their "No discounts yet"
 *   empty state while this is set.
 * - loadNotice: the list loaded but was capped.
 */
export default function DiscountListBanners({ functionName, functionId, functionsLoaded, loadError, loadNotice }) {
  return (
    <>
      {!functionId && functionsLoaded && (
        <Box paddingBlockEnd="400">
          <Banner tone="warning">
            <Text as="p" variant="bodyMd">
              The {functionName} function is not deployed yet. Run <code>shopify app deploy</code>, then refresh.
            </Text>
          </Banner>
        </Box>
      )}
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
