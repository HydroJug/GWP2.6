import { json } from "@remix-run/node";
import { useLoaderData, useNavigate } from "@remix-run/react";
import { useCallback } from "react";
import { authenticate } from "../shopify.server";
import {
  Page,
  Layout,
  Card,
  IndexTable,
  Text,
  Badge,
  EmptyState,
  Box,
  Banner,
} from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import {
  filterDiscountsByFunction,
  statusBadgeTone,
  formatDate,
} from "../utils/discountList";
import {
  useDiscountAnalytics,
  AnalyticsCells,
  analyticsHeadings,
} from "../components/DiscountAnalytics";
import DiscountStatusToggle from "../components/DiscountStatusToggle";
import DiscountListBanners from "../components/DiscountListBanners";
import { loadDiscountList } from "../lib/appDiscounts.server";

const FUNCTION_TITLE = "Discount by Line Item Property";

export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);

  const list = await loadDiscountList(admin, { matchFunction: (f) => f.title === FUNCTION_TITLE });

  const discounts = filterDiscountsByFunction(list.nodes, list.functionIds);

  return json({ ...list.pageData, discounts });
};

export default function LinePropertyDiscountList() {
  const { functionId, functionsLoaded, discounts, timezone, loadError, loadNotice } = useLoaderData();
  const navigate = useNavigate();
  const goToCreate = useCallback(
    () => navigate("/app/discount-by-line-property/new"),
    [navigate]
  );
  const analytics = useDiscountAnalytics(discounts);

  const rowMarkup = discounts.map((d, i) => (
    <IndexTable.Row
      id={d.id}
      key={d.id}
      position={i}
      onClick={() =>
        navigate(`/app/discount-by-line-property/${encodeURIComponent(d.id)}`)
      }
    >
      <IndexTable.Cell>
        <Text fontWeight="semibold" as="span">
          {d.title}
        </Text>
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Badge tone={statusBadgeTone(d.status)}>
          {d.status.charAt(0) + d.status.slice(1).toLowerCase()}
        </Badge>
      </IndexTable.Cell>
      <IndexTable.Cell>{formatDate(d.startsAt, timezone)}</IndexTable.Cell>
      <AnalyticsCells data={analytics[d.id]} />
      <IndexTable.Cell>
        <DiscountStatusToggle
          discountId={d.id}
          discountType={d.discountType || "automatic"}
          status={d.status}
          inRow
        />
      </IndexTable.Cell>
    </IndexTable.Row>
  ));

  return (
    <Page
      backAction={{ content: "Home", url: "/app" }}
      title="Discount by Line Item Property"
      subtitle="Discount cart lines that carry a specific line item property."
      primaryAction={{ content: "Create discount", onAction: goToCreate }}
    >
      <TitleBar title="Discount by Line Item Property" />

      {!functionId && functionsLoaded && (
        <Box paddingBlockEnd="400">
          <Banner tone="warning">
            <Text variant="bodyMd">
              The Discount by Line Item Property function is not deployed yet. Run{" "}
              <code>shopify app deploy</code>, then refresh.
            </Text>
          </Banner>
        </Box>
      )}

      <DiscountListBanners loadError={loadError} loadNotice={loadNotice} />

      <Layout>
        <Layout.Section>
          <Card padding="0">
            {discounts.length === 0 && !loadError ? (
              <EmptyState
                heading="No discounts yet"
                action={{ content: "Create discount", onAction: goToCreate }}
                image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
              >
                <p>
                  Create a discount that automatically applies to cart lines carrying a
                  specific line item property.
                </p>
              </EmptyState>
            ) : (
              <IndexTable
                resourceName={{ singular: "discount", plural: "discounts" }}
                itemCount={discounts.length}
                selectable={false}
                headings={[
                  { title: "Title" },
                  { title: "Status" },
                  { title: "Starts" },
                  ...analyticsHeadings,
                  { title: "Actions" },
                ]}
              >
                {rowMarkup}
              </IndexTable>
            )}
          </Card>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
