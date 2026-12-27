import type { ShopifyDailyRevenue } from "./shopify-payment-register";

export type CashGap = { date: string; locationId: string; cents: number };

const rome = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" });

// Only confirmed correspondences. Never allocate a store-wide total to one salon.
const shopifySites = new Map([
  ["gid://shopify/Location/108371673434", "Salone Repubblica"],
]);

function collectCash(
  revenue: Pick<ShopifyDailyRevenue, "available" | "payments" | "refunds">,
  locations: { id: string; name: string }[],
  closings: { date: Date; location_id: string }[],
  today: string,
) {
  const gaps = new Map<string, CashGap>();
  const closed = new Set(closings.map(c => c.location_id + ":" + c.date.toISOString().slice(0, 10)));
  const unmapped = new Set<string>();
  if (!revenue.available) return { rows: [], incomplete: true };

  for (const [entries, sign] of [[revenue.payments, 1], [revenue.refunds, -1]] as const) {
    for (const entry of entries) {
      if (entry.method !== "CONTANTI" && entry.method !== "CASHMATIC") continue;
      const date = rome.format(new Date(entry.processedAt));
      if (date >= today) continue;
      const site = shopifySites.get(entry.shopifyLocationId ?? "");
      const matches = locations.filter(location => location.name === site);
      if (matches.length !== 1) {
        unmapped.add(date);
        continue;
      }
      const locationId = matches[0].id;
      const key = locationId + ":" + date;
      if (closed.has(key)) continue;
      const row = gaps.get(key) ?? { date, locationId, cents: 0 };
      row.cents += sign * Math.round(entry.amount * 100);
      gaps.set(key, row);
    }
  }
  const rows = [...gaps.values()].filter(row => !unmapped.has(row.date))
    .sort((a,b) => a.date.localeCompare(b.date));
  return { rows, incomplete: unmapped.size > 0 };
}

export function missingCashClosings(...args: Parameters<typeof collectCash>) {
  const result = collectCash(...args);
  const rows = result.rows.filter(row => row.cents > 0);
  return { rows, totalCents: rows.reduce((sum, row) => sum + row.cents, 0), incomplete: result.incomplete };
}

export function shopifyCashForDay(
  revenue: Parameters<typeof collectCash>[0],
  locations: Parameters<typeof collectCash>[1],
  locationId: string,
  date: string,
) {
  const { rows } = collectCash(revenue, locations, [], "9999-12-31");
  return rows.find(row => row.date === date && row.locationId === locationId)?.cents ?? null;
}
