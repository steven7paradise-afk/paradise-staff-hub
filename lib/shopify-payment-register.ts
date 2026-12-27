import { CLIENT_CONTROL_FIELD_IDS, isClientControlFormName } from "@/lib/client-control-form";
import { prisma } from "@/lib/prisma";
import { classifyShopifyPaymentMethod } from "@/lib/shopify";

export type ShopifyPaymentRegisterRow = {
  id: string;
  responseId: string;
  createdAt: Date;
  locationName: string | null;
  method: string;
  verified: boolean;
  amount: number;
  order: string;
  clientName: string;
  gateway: string;
  status: string;
  reference: string;
  declaredAmount: number;
  declaredMethod: string;
  bookingId: string;
};

export type ShopifyDailyRevenue = {
  total: number;
  card: number;
  cash: number;
  cashGross: number;
  cashRefunds: number;
  cashmatic: number;
  unclassified: number;
  transactions: number;
  refundTransactions: number;
  available: boolean;
  payments: Array<{
    id: string;
    orderId: string;
    orderName: string;
    clientName: string;
    amount: number;
    method: "CARTA" | "CASHMATIC" | "CONTANTI" | "DA_VERIFICARE";
    provider: string;
    gateway: string;
    processedAt: string;
    shopifyLocationId?: string | null;
  }>;
  refunds: Array<{
    id: string;
    orderId: string;
    orderName: string;
    amount: number;
    method: "CARTA" | "CASHMATIC" | "CONTANTI" | "DA_VERIFICARE";
    provider: string;
    gateway: string;
    processedAt: string;
    shopifyLocationId?: string | null;
  }>;
};

export type ShopifyRevenuePayment = ShopifyDailyRevenue["payments"][number];

export function netShopifyCash(gross: number, refunds: number) {
  return Math.round((gross - refunds + Number.EPSILON) * 100) / 100;
}

/**
 * Returns stable lookup keys for an order reference. Staff forms sometimes
 * store only the number and sometimes a label, URL or multiple references.
 */
export function shopifyOrderMatchKeys(value: unknown) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (!raw) return [];

  const keys = new Set<string>([raw.replace(/^#/, "")]);
  for (const match of raw.matchAll(/#?(\d{4,})/g)) {
    keys.add(match[1]);
  }
  return [...keys].filter(Boolean);
}

export async function getShopifyOrderClientNames(orderIds: string[]) {
  const shop = process.env.SHOPIFY_SHOP_DOMAIN;
  const token = process.env.SHOPIFY_ACCESS_TOKEN;
  const numericIds = [...new Set(orderIds.map((orderId) => orderId.match(/(\d+)$/)?.[1]).filter((id): id is string => Boolean(id)))];
  const names = new Map<string, string>();
  if (!shop || !token || numericIds.length === 0) return names;

  try {
    const response = await fetch(
      `https://${shop}/admin/api/2024-04/orders.json?ids=${encodeURIComponent(numericIds.join(","))}&status=any&limit=250&fields=id,name,customer`,
      {
        headers: {
          "X-Shopify-Access-Token": token,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(15000),
        next: { revalidate: 300 },
      },
    );
    if (!response.ok) return names;
    const data = await response.json();
    for (const order of Array.isArray(data?.orders) ? data.orders : []) {
      const firstName = String(order?.customer?.first_name || "").trim();
      const lastName = String(order?.customer?.last_name || "").trim();
      const clientName = [firstName, lastName].filter(Boolean).join(" ");
      if (!clientName) continue;
      names.set(String(order.id), clientName);
      names.set(String(order.name || "").replace(/^#/, "").trim().toLowerCase(), clientName);
    }
  } catch (error) {
    console.error("Unable to load Shopify customer names:", error);
  }
  return names;
}

function moneyValue(value: unknown) {
  const amount = Number(String(value ?? "0").replace(",", "."));
  return Number.isFinite(amount) ? amount : 0;
}

function paymentDate(value: unknown, fallback: Date) {
  const parsed = value ? new Date(String(value)) : null;
  return parsed && Number.isFinite(parsed.getTime()) ? parsed : fallback;
}

function romeOffset(dateKey: string) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Rome",
    timeZoneName: "longOffset",
  });
  const value = formatter.formatToParts(new Date(`${dateKey}T12:00:00Z`))
    .find((part) => part.type === "timeZoneName")?.value || "GMT+01:00";
  return value.replace("GMT", "");
}

function paymentProvider(gateway: unknown, method: string) {
  const value = String(gateway ?? "").trim().toLowerCase();
  if (value.includes("scalapay")) return "SCALAPAY";
  if (value.includes("klarna")) return "KLARNA";
  if (value.includes("satispay")) return "SATISPAY";
  if (value.includes("paypal")) return "PAYPAL";
  if (value.includes("shopify payments") || value.includes("shopify_payments")) return "SHOPIFY_PAYMENTS";
  if (method === "CONTANTI") return "CONTANTI";
  if (method === "CASHMATIC") return "CONTANTI";
  if (method === "CARTA") return "CARTA";
  return "ALTRO";
}

/**
 * Reads the successful Shopify transactions for one Rome calendar day.
 * This source is independent from client-control forms, so a paid POS order
 * is counted even before staff complete the operational control.
 */
export async function getShopifyRevenueRange(startDateKey: string, endDateKey: string, byLocation = false): Promise<ShopifyDailyRevenue> {
  const empty: ShopifyDailyRevenue = {
    total: 0,
    card: 0,
    cash: 0,
    cashGross: 0,
    cashRefunds: 0,
    cashmatic: 0,
    unclassified: 0,
    transactions: 0,
    refundTransactions: 0,
    available: false,
    payments: [],
    refunds: [],
  };
  const shop = process.env.SHOPIFY_SHOP_DOMAIN;
  const token = process.env.SHOPIFY_ACCESS_TOKEN;
  if (!shop || !token || !/^\d{4}-\d{2}-\d{2}$/.test(startDateKey) || !/^\d{4}-\d{2}-\d{2}$/.test(endDateKey)) return empty;

  const start = new Date(`${startDateKey}T00:00:00${romeOffset(startDateKey)}`);
  const end = new Date(`${endDateKey}T00:00:00${romeOffset(endDateKey)}`);
  const headers = { "X-Shopify-Access-Token": token, "Content-Type": "application/json" };
  const query = `query RevenueOrders($cursor: String, $search: String!) {
    orders(first: 250, after: $cursor, query: $search, sortKey: PROCESSED_AT) {
      nodes {
        id
        name
        ${byLocation ? "retailLocation { id }" : ""}
        transactions {
          ${byLocation ? "location { id }" : ""}
          id
          status
          kind
          processedAt
          gateway
          amountSet { shopMoney { amount currencyCode } }
        }
      }
      pageInfo { hasNextPage endCursor }
    }
  }`;

  // One budget for the entire paginated export, including response bodies.
  const exportDeadline = AbortSignal.timeout(20_000);
  try {
    const transactionGroups = new Map<string, { order: { id: string; name: string; retailLocation?: { id: string } | null }; transactions: any[] }>();
    // processed_at finds sales made during the day; updated_at also finds
    // refunds made today for an order originally created on an earlier day.
    for (const searchField of ["processed_at", "updated_at"]) {
      let cursor: string | null = null;
      for (let page = 0; page < 20; page += 1) {
        exportDeadline.throwIfAborted();
        const response: Response = await fetch(`https://${shop}/admin/api/2024-04/graphql.json`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            query,
            variables: {
              cursor,
              search: `${searchField}:>='${start.toISOString()}' ${searchField}:<'${end.toISOString()}'`,
            },
          }),
          signal: AbortSignal.any([exportDeadline, AbortSignal.timeout(15_000)]),
          next: { revalidate: 300 },
        });
        if (!response.ok) throw new Error(`Shopify GraphQL ${response.status}`);
        const data = await response.json();
        exportDeadline.throwIfAborted();
        if (data?.errors?.length || !Array.isArray(data?.data?.orders?.nodes) || data.extensions?.search?.some((item: { warnings?: unknown[] }) => item.warnings?.length)) {
          throw new Error(`Shopify GraphQL orders: ${data.errors?.[0]?.message || "unknown error"}`);
        }
        const connection = data?.data?.orders;
        for (const order of Array.isArray(connection?.nodes) ? connection.nodes : []) {
          transactionGroups.set(String(order.id), {
            order,
            transactions: Array.isArray(order?.transactions) ? order.transactions : [],
          });
        }
        if (!connection?.pageInfo?.hasNextPage || !connection.pageInfo.endCursor) break;
        if (page === 19) throw new Error("Shopify revenue export exceeded page limit");
        cursor = connection.pageInfo.endCursor;
      }
    }

    const seen = new Set<string>();
    const totals = { ...empty, available: true };
    for (const group of transactionGroups.values()) {
      for (const transaction of group.transactions) {
      const id = String(transaction?.id || "");
      const processedAt = paymentDate(transaction?.processedAt, new Date(0));
      if (!id || seen.has(id) || processedAt < start || processedAt >= end) continue;
      if (String(transaction?.status).toLowerCase() !== "success") continue;
      const amount = moneyValue(transaction?.amountSet?.shopMoney?.amount);
      if (amount <= 0) continue;
      const kind = String(transaction?.kind).toLowerCase();
      if (!["sale", "capture", "refund"].includes(kind)) continue;
      seen.add(id);
      const method = classifyShopifyPaymentMethod([String(transaction?.gateway || "")]);
      if (kind === "refund") {
        totals.refundTransactions += 1;
        if (method === "CONTANTI" || method === "CASHMATIC") {
          totals.cashRefunds += amount;
          totals.refunds.push({
            id,
            orderId: String(group.order.id),
            orderName: String(group.order.name || group.order.id),
            amount,
            method,
            provider: paymentProvider(transaction?.gateway, method),
            gateway: String(transaction?.gateway || ""),
            shopifyLocationId: transaction.location?.id ?? group.order.retailLocation?.id ?? null,
            processedAt: processedAt.toISOString(),
          });
        }
        continue;
      }
      totals.total += amount;
      totals.transactions += 1;
      if (method === "CARTA") totals.card += amount;
      else if (method === "CONTANTI") totals.cashGross += amount;
      else if (method === "CASHMATIC") totals.cashGross += amount;
      else totals.unclassified += amount;
      totals.payments.push({
        id,
        orderId: String(group.order.id),
        orderName: String(group.order.name || group.order.id),
        // Customer personal data requires a separate Shopify scope. The page
        // enriches this label from Controllo Cliente when that record exists.
        clientName: "Cliente Shopify",
        amount,
        method,
        provider: paymentProvider(transaction?.gateway, method),
        gateway: String(transaction?.gateway || ""),
        shopifyLocationId: transaction.location?.id ?? group.order.retailLocation?.id ?? null,
        processedAt: processedAt.toISOString(),
      });
      }
    }
    totals.cash = netShopifyCash(totals.cashGross, totals.cashRefunds);
    totals.payments.sort((a, b) => new Date(b.processedAt).getTime() - new Date(a.processedAt).getTime());
    return totals;
  } catch (error) {
    console.error("Unable to load Shopify daily revenue:", error);
    return empty;
  }
}

export async function getShopifyDailyRevenue(dateKey: string): Promise<ShopifyDailyRevenue> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    return {
      total: 0, card: 0, cash: 0, cashGross: 0, cashRefunds: 0, cashmatic: 0,
      unclassified: 0, transactions: 0, refundTransactions: 0, available: false, payments: [], refunds: [],
    };
  }
  const end = new Date(`${dateKey}T12:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  const endKey = end.toISOString().slice(0, 10);
  return getShopifyRevenueRange(dateKey, endKey);
}

export async function getShopifyPaymentRegister(options: {
  start: Date;
  end: Date;
  locationId?: string | null;
}) {
  const forms = await prisma.serviceForm.findMany({
    where: { active: true },
    select: { id: true, name: true, category: true },
  });
  const formIds = forms
    .filter((form) => isClientControlFormName(form.name, form.category))
    .map((form) => form.id);

  if (!formIds.length) return [];

  const responses = await prisma.serviceFormResponse.findMany({
    where: {
      form_id: { in: formIds },
      created_at: { gte: options.start, lt: options.end },
      ...(options.locationId ? { user_location_id: options.locationId } : {}),
    },
    select: {
      id: true,
      created_at: true,
      user_location_name: true,
      answers: true,
    },
    orderBy: { created_at: "desc" },
  });

  return responses
    .flatMap((response): ShopifyPaymentRegisterRow[] => {
      const answers = response.answers as Record<string, unknown>;
      const storedMethod = String(answers[CLIENT_CONTROL_FIELD_IDS.paymentMethod] || "DA_VERIFICARE").toUpperCase();
      const gateway = String(answers[CLIENT_CONTROL_FIELD_IDS.paymentGateway] || "");
      // Cashmatic is cash for reporting, filtering and reconciliation.
      // This also normalizes historical responses already stored as CASHMATIC.
      const method = storedMethod === "CASHMATIC" ? "CONTANTI" : storedMethod;
      const legacyDeclaredMethod = gateway.match(/Dichiarato manualmente:\s*([^·,]+)/i)?.[1]?.trim() || "";
      const baseRow = {
        id: response.id,
        responseId: response.id,
        // A payment belongs to the day in which Shopify processed the
        // transaction, not to the day in which staff submitted the form.
        createdAt: paymentDate(answers[CLIENT_CONTROL_FIELD_IDS.paymentProcessedAt], response.created_at),
        locationName: response.user_location_name,
        method,
        verified: answers[CLIENT_CONTROL_FIELD_IDS.paymentVerified] === true,
        amount: moneyValue(answers[CLIENT_CONTROL_FIELD_IDS.paid]),
        order: String(answers.second_shopify_order || answers[CLIENT_CONTROL_FIELD_IDS.shopifyOrder] || ""),
        clientName: String(answers[CLIENT_CONTROL_FIELD_IDS.clientName] || "Cliente"),
        gateway,
        status: String(answers[CLIENT_CONTROL_FIELD_IDS.paymentStatus] || ""),
        reference: String(answers[CLIENT_CONTROL_FIELD_IDS.paymentReference] || ""),
        declaredAmount: moneyValue(answers.client_control_declared_paid ?? answers[CLIENT_CONTROL_FIELD_IDS.paid]),
        declaredMethod: String(answers.client_control_declared_payment_method || legacyDeclaredMethod || storedMethod || ""),
        bookingId: String(answers.booking_id || "").trim(),
      };
      const breakdown = Array.isArray(answers.client_control_payment_breakdown)
        ? answers.client_control_payment_breakdown.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
        : [];
      // Once Shopify has returned its transaction breakdown, that is the
      // authoritative source for amount, method and processed date. This also
      // prevents a declared form total from being counted a second time.
      if (breakdown.length > 0) {
        return breakdown.map((item, index) => ({
          ...baseRow,
          id: `${response.id}:${index}`,
          createdAt: paymentDate(item.processedAt, baseRow.createdAt),
          method: String(item.method || "DA_VERIFICARE").toUpperCase(),
          amount: moneyValue(item.amount),
          gateway: String(item.gateway || ""),
          reference: String(item.reference || ""),
        }));
      }
      return [baseRow];
    })
    .filter((payment) => Boolean(payment.order) || payment.verified || payment.method !== "DA_VERIFICARE");
}
