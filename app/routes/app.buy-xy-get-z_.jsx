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
  InlineStack,
  Box,
  Banner,
} from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import {
  filterDiscountsByFunction,
  statusBadgeTone,
  formatDate,
} from "../utils/discountList";
import { useDiscountAnalytics, AnalyticsCells, analyticsHeadings } from "../components/DiscountAnalytics";
import DiscountStatusToggle from "../components/DiscountStatusToggle";
import DiscountListBanners from "../components/DiscountListBanners";
import { loadDiscountList } from "../lib/appDiscounts.server";

export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);

  const list = await loadDiscountList(admin, { matchFunction: (f) => f.title === "Buy X, Buy Y, Get Z Free" || f.title === "Buy X Buy Y Get Z" });

  const discounts = filterDiscountsByFunction(list.nodes, list.functionIds);

  return json({ ...list.pageData, discounts });
};

export default function BuyXYGetZList() {
  const { functionId, functionsLoaded, discounts, timezone, loadError, loadNotice } = useLoaderData();
  const navigate = useNavigate();
  const goToCreate = useCallback(() => navigate("/app/buy-xy-get-z/new"), [navigate]);
  const analytics = useDiscountAnalytics(discounts);

  const rowMarkup = discounts.map((d, i) => (
    <IndexTable.Row
      id={d.id}
      key={d.id}
      position={i}
      onClick={() => navigate(`/app/buy-xy-get-z/${encodeURIComponent(d.id)}`)}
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
      title="Buy X, Buy Y, Get Z Free"
      subtitle="Require two products/collections in cart to unlock a free gift."
      primaryAction={{
        content: "Create discount",
        onAction: goToCreate,
      }}
    >
      <TitleBar title="Buy X, Buy Y, Get Z Free" />

      {!functionId && functionsLoaded && (
        <Box paddingBlockEnd="400">
          <Banner tone="warning">
            <Text variant="bodyMd">
              The Buy X Buy Y Get Z function is not deployed yet. Run{" "}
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
                action={{
                  content: "Create discount",
                  onAction: goToCreate,
                }}
                image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
              >
                <p>
                  Create a Buy X, Buy Y, Get Z Free discount to reward customers
                  who buy specific product combinations.
                </p>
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
