import { appointmentDayBoundaryIso } from "./appointment-date";
import type { VisitOrder } from "./appointment-visit-clock";

const query = `query VisitReceipts($cursor:String,$search:String!) {
  orders(first:50, after:$cursor, query:$search, sortKey:UPDATED_AT) {
    nodes {
      id email phone customer { id email phone } cancelledAt processedAt displayFinancialStatus
      totalPriceSet { shopMoney { amount } }
      transactions { kind status processedAt }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

async function load(day: string) {
  const shop = process.env.SHOPIFY_SHOP_DOMAIN;
  const token = process.env.SHOPIFY_ACCESS_TOKEN;
  if (!shop || !token) throw new Error("Shopify non configurato");
  const signal = AbortSignal.timeout(12000);
  const orders: VisitOrder[] = [];
  let cursor: string | null = null;
  const search = "financial_status:paid updated_at:>='" + appointmentDayBoundaryIso(day) + "'";
  for (let page=0; page<30; page++) {
    const response: Response = await fetch(`https://${shop}/admin/api/2024-04/graphql.json`, {
      method:"POST", cache:"no-store", signal,
      headers:{"X-Shopify-Access-Token":token,"Content-Type":"application/json"},
      body:JSON.stringify({query,variables:{cursor,search}}),
    });
    if (!response.ok) throw new Error("Shopify non raggiungibile");
    const result = await response.json();
    const list = result.data?.orders;
    if (result.errors?.length || !Array.isArray(list?.nodes) || !list.pageInfo) throw new Error("Verifica incompleta");
    for (const o of list.nodes) orders.push({...o,email:o.email || o.customer?.email,phone:o.phone || o.customer?.phone});
    if (!list.pageInfo.hasNextPage) return orders;
    cursor = list.pageInfo.endCursor;
    if (!cursor) break;
  }
  throw new Error("Elenco pagamenti incompleto");
}

// Share one short-lived lookup across all visible appointments and workstations.
let cached: { day:string; revision:string; until:number; pending:Promise<VisitOrder[]> } | undefined;
export function visitOrders(day:string, revision:string) {
  if (cached && cached.day === day && cached.revision === revision && Date.now() < cached.until) return cached.pending;
  const pending = load(day);
  cached = {day,revision,until:Date.now()+15000,pending};
  pending.catch(() => { if (cached?.pending === pending) cached = undefined; });
  return pending;
}
