import { json } from "@remix-run/node";
import { shopTimezoneFrom } from "../utils/shopTime";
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
  DISCOUNT_LIST_QUERY,
  filterDiscountsByFunction,
  statusBadgeTone,
  formatDate,
} from "../utils/discountList";
import { useDiscountAnalytics, AnalyticsCells, analyticsHeadings } from "../components/DiscountAnalytics";
import DiscountStatusToggle from "../components/DiscountStatusToggle";

export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);

  const [fnRes, listRes] = await Promise.all([
    admin.graphql(`query { shop { ianaTimezone } shopifyFunctions(first: 25) { nodes { id title apiType } } }`),
    admin.graphql(DISCOUNT_LIST_QUERY),
  ]);

  const fnData = await fnRes.json();
  const timezone = shopTimezoneFrom(fnData);
  const fn = fnData.data?.shopifyFunctions?.nodes?.find(
    (f) => f.apiType === "discount" && f.title === "Buy More Save More"
  );
  const functionId = fn?.id ?? null;

  const listData = await listRes.json();
  const discounts = filterDiscountsByFunction(listData.data, functionId);

  return json({ functionId, discounts, timezone });
};

export default function BuyMoreSaveMoreList() {
  const { functionId, discounts, timezone } = useLoaderData();
  const navigate = useNavigate();
  const goToCreate = useCallback(() => navigate("/app/buy-more-save-more/new"), [navigate]);
  const analytics = useDiscountAnalytics(discounts);

  const rowMarkup = discounts.map((d, i) => (
    <IndexTable.Row
      id={d.id}
      key={d.id}
      position={i}
      onClick={() => navigate(`/app/buy-more-save-more/${encodeURIComponent(d.id)}`)}
    >
      <IndexTable.Cell>
        <Text fontWeight="semibold" as="span">{d.title}</Text>
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Badge tone={d.discountType === "automatic" ? "info" : "default"}>
          {d.discountType === "automatic" ? "Automatic" : "Code"}
        </Badge>
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Text as="span" tone="subdued">{d.code ?? "—"}</Text>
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
          discountType={d.discountType}
          status={d.status}
          inRow
        />
      </IndexTable.Cell>
    </IndexTable.Row>
  ));

  return (
    <Page
      backAction={{ content: "Home", url: "/app" }}
      title="Buy More, Save More"
      subtitle="Tiered quantity price breaks — the more customers buy, the more they save."
      primaryAction={{
        content: "Create discount",
        onAction: goToCreate,
      }}
    >
      <TitleBar title="Buy More, Save More" />

      {!functionId && (
        <Box paddingBlockEnd="400">
          <Banner tone="warning">
            <Text variant="bodyMd">
              The Buy More Save More function is not deployed yet. Run{" "}
              <code>shopify app deploy</code>, then refresh.
            </Text>
          </Banner>
        </Box>
      )}

      <Layout>
        <Layout.Section>
          <Card padding="0">
            {discounts.length === 0 ? (
              <EmptyState
                heading="No tiered discounts yet"
                action={{ content: "Create discount", onAction: goToCreate }}
                image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
              >
                <p>Create a tiered discount where customers get a better price the more they buy.</p>
              </EmptyState>
            ) : (
              <IndexTable
                resourceName={{ singular: "discount", plural: "discounts" }}
                itemCount={discounts.length}
                selectable={false}
                headings={[
                  { title: "Title" },
                  { title: "Type" },
                  { title: "Code" },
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
