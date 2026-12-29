import { prisma } from "./prisma";
import { mergeShopifyServiceReceipt } from "./shopify-service-receipt";

import { exactPaymentCustomer } from "./appointment-payment-match";
import type { CowlendarBooking } from "./cowlendar";
import { normalizeShopifyOrderReference } from "./shopify";

type Contact = { email?: string | null; phone?: string | null };
type Customer = Contact & { id?: number | string };
type Order = {
  id: number | string; name: string; created_at: string; financial_status: string;
  total_price?: string; cancelled_at?: string | null; customer?: Customer;
};
export type StationPayment = { id: string; name: string; customerId: string };
export const stationLinkKey = (id: string) => "station_payment:" + id;

export function eligiblePayment(order: Order, customerId: string, now: number) {
  return String(order.customer?.id) === customerId && !order.cancelled_at
    && order.financial_status === "paid" && Date.parse(order.created_at) <= now
    && /^\d+$/.test(String(order.id)) && !!order.name;
}

export async function latestStationPayment(booking: CowlendarBooking): Promise<StationPayment | null> {
  const shop = process.env.SHOPIFY_SHOP_DOMAIN;
  const token = process.env.SHOPIFY_ACCESS_TOKEN || "";
  if (!shop || !token) throw new Error("Shopify non configurato");
  const base = `https://${shop}/admin/api/2024-04/`;
  const signal = AbortSignal.timeout(9000);
  async function get(path: string) {
    const url = new URL(path, base);
    if (!url.href.startsWith(base)) throw new Error("URL Shopify non valido");
    const res = await fetch(url.href, { cache: "no-store", signal, redirect: "error", headers: { "X-Shopify-Access-Token": token } });
    if (!res.ok) throw new Error("Verifica Shopify non riuscita");
    return { data: await res.json(), next: res.headers.get("link")?.match(/<([^>]+)>;\s*rel="next"/i)?.[1] };
  }
  const contact = booking.customer || {};
  const reference = normalizeShopifyOrderReference(booking.order_id || booking.booking_str);
  let customer: Customer | undefined;
  if (reference) {
    const direct = /^\d{10,}$/.test(reference);
    const name = "#" + reference.replace(/^#/, "");
    const { data } = await get(direct ? `orders/${reference}.json?fields=id,customer`
      : `orders.json?status=any&name=${encodeURIComponent(name)}&fields=name,customer`);
    const anchors: Order[] = direct ? [data.order].filter(o => String(o?.id) === reference)
      : data.orders.filter((o: Order) => o.name === name);
    if (anchors.length !== 1) return null;
    customer = anchors[0].customer;
    if (customer && ((contact.email && customer.email) || (contact.phone && customer.phone))
        && !exactPaymentCustomer(contact, customer)) return null;
  }
  if (!customer?.id) {
    const email = contact.email?.trim();
    const phone = contact.phone?.replace(/[^+\d]/g, "");
    const query = email && /^[^"\s@]+@[^"\s@]+$/.test(email) ? 'email:"' + email + '"'
      : phone && /^\+?\d{8,}$/.test(phone) ? 'phone:"' + phone + '"' : "";
    if (!query) return null;
    const { data, next } = await get("customers/search.json?limit=250&fields=id,email,phone&query=" + encodeURIComponent(query));
    const matches = data.customers.filter((c: Customer) => exactPaymentCustomer(contact, c));
    if (next || matches.length !== 1) return null;
    customer = matches[0];
  }
  const customerId = String(customer?.id || "");
  if (!/^\d+$/.test(customerId)) return null;
  const now = Date.now();
  let path: string | undefined = `customers/${customerId}/orders.json?status=any&limit=250&fields=id,name,customer,created_at,financial_status,cancelled_at`;
  let latest: Order | undefined;
  while (path) {
    const page = await get(path);
    for (const order of page.data.orders as Order[]) {
      if (!eligiblePayment(order, customerId, now)) continue;
      if (!latest || Date.parse(order.created_at) > Date.parse(latest.created_at)
        || (Date.parse(order.created_at) === Date.parse(latest.created_at)
          && String(order.id).localeCompare(String(latest.id), "en", {numeric:true}) > 0)) latest = order;
    }
    path = page.next;
  }
  return latest ? { id: String(latest.id), name: latest.name, customerId } : null;
}

export async function syncStationPayment(id: string, booking: CowlendarBooking, author: string, text: string) {
  const payment = await latestStationPayment(booking);
  if (!payment) return null;
  const { customerId, name } = payment;
  const key = stationLinkKey(id);
  const url = `https://${process.env.SHOPIFY_SHOP_DOMAIN}/admin/api/2024-04/orders/${payment.id}.json`;
  const headers = { "X-Shopify-Access-Token": process.env.SHOPIFY_ACCESS_TOKEN!, "Content-Type": "application/json" };
  return prisma.$transaction(async tx => {
    // Serialize salon writers for a shared order and check for a newer local edit.
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${"station:" + payment.id}))`;
    const current = await tx.shopifyOrderComment.findUnique({where:{id}});
    if (current?.message !== text || current.order_name !== booking.id) return null;
    const signal = AbortSignal.timeout(7000);
    const options = { headers, signal, redirect: "error" as const, cache: "no-store" as const };
    const response = await fetch(url, options);
    if (!response.ok) return null;
    const {order} = await response.json();
    if (String(order?.id) !== payment.id || order.name !== name || !eligiblePayment(order, customerId, Date.now())) return null;
    const old = await tx.setting.findUnique({where:{key}});
    const link = old?.value as {id?:string; receipt?:string} | null;
    const receipt = `Salone · ${author} · ${booking.start_date.slice(0,10)}\n${text.trim()}`;
    const note = mergeShopifyServiceReceipt(order.note || "", receipt, link?.id === payment.id && link.receipt ? [link.receipt] : []);
    if (note !== (order.note || "").trim()) {
      const result = await fetch(url, {...options, method:"PUT",body:JSON.stringify({order:{id:order.id,note}})});
      if (!result.ok) return null;
      const updated = (await result.json()).order;
      if (String(updated?.id) !== payment.id || updated.note !== note) return null;
    }
    const value = {id:payment.id, name, receipt};
    await tx.setting.upsert({where:{key},create:{key,value},update:{value}});
    return name;
  }, {timeout:12000});
}

export async function stationPaymentLabels(notes: {id:string;message:string}[]) {
  const keys = notes.filter(n => n.id.startsWith("station-")).map(n => stationLinkKey(n.id));
  const result = new Map<string,string>();
  if (!keys.length) return result;
  const rows = await prisma.setting.findMany({where:{key:{in:keys}},select:{key:true,value:true}});
  for (const row of rows) {
    const link = row.value as {name?:string;receipt?:string};
    const note = notes.find(n => stationLinkKey(n.id) === row.key);
    if (note && link?.name && link.receipt?.slice(link.receipt.indexOf("\n")+1) === note.message.trim()) result.set(note.id,link.name);
  }
  return result;
}
