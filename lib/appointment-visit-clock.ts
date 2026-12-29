import { appointmentDateKey } from "./appointment-date";
import { exactPaymentCustomer } from "./appointment-payment-match";

type Contact = { email?: string | null; phone?: string | null };
export type VisitOrder = Contact & {
  id: string;
  customer?: { id: string } | null;
  displayFinancialStatus: string;
  cancelledAt?: string | null;
  processedAt: string;
  totalPriceSet: { shopMoney: { amount: string } };
  transactions: { kind: string; status: string; processedAt: string }[];
};

export type VisitEnd = { arrivedAt: string; paidAt: string };

export function visitEnd(orders: VisitOrder[], contact: Contact, arrivedAt: string, now: number): VisitEnd | null {
  const start = Date.parse(arrivedAt);
  if (!Number.isFinite(start) || start > now) return null;
  const day = appointmentDateKey(new Date(start));
  const candidates = orders.flatMap(order => {
    if (order.cancelledAt || order.displayFinancialStatus !== "PAID" || !exactPaymentCustomer(contact, order)) return [];
    // Split payments close at the last successful capture. An authorization is not a payment.
    const captures = order.transactions.filter(t => t.status === "SUCCESS" && ["SALE","CAPTURE"].includes(t.kind));
    const zero = /^0(?:\.0+)?$/.test(order.totalPriceSet.shopMoney.amount);
    const at = captures.length ? Math.max(...captures.map(t => Date.parse(t.processedAt)))
      : zero ? Date.parse(order.processedAt) : NaN;
    if (!Number.isFinite(at) || Math.floor(at / 1000) < Math.floor(start / 1000) ||
        at > now || appointmentDateKey(new Date(at)) !== day) return [];
    return [{at: Math.max(start, at), customer: order.customer?.id}];
  });
  if (!candidates.length || new Set(candidates.map(c => c.customer)).size > 1) return null;
  return {arrivedAt, paidAt: new Date(Math.min(...candidates.map(c => c.at))).toISOString()};
}
