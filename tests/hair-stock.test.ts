import test from "node:test";
import assert from "node:assert/strict";
import { catalog, matches, type HairVariant } from "../lib/hair-stock";
import { isPcCassaProxyAllowedPath } from "../lib/pc-cassa-access";
const level = (quantity: number) => ({ quantities: [{ quantity }] });
const v: HairVariant = {
  barcode: "PRD00123",
  selectedOptions: [{ name: "Lunghezza", value: "65 cm" }],
  product: {
    id: "gid://shopify/Product/17",
    title: "1.1 - NERO - MICROTESSITURA PARADISE",
    tags: ["metodo-microtessitura"],
  },
  inventoryItem: { salon: level(8), show: level(36) },
};
test("La ricerca combina colore, nome, lunghezza e barcode", () => {
  const [row] = catalog([v]);
  for (const q of ["1,1 nero 65 cm", "1.1", "prd00123", "Tessiture 65cm"])
    assert.ok(matches(row, q));
  for (const q of ["1", "55 cm", "nero 75"]) assert.ok(!matches(row, q));
});
test("Somma varianti della stessa misura per sede e distingue mancante da esaurito", () => {
  const rows = catalog([
    v,
    { ...v, inventoryItem: { salon: level(-1), show: level(2) } },
    {
      ...v,
      selectedOptions: [{ name: "Misura", value: "75cm" }],
      inventoryItem: { salon: null, show: level(-3) },
    },
  ]);
  assert.deepEqual(
    rows.map((x) => [x.size, x.salon, x.showroom]),
    [
      [65, 7, 38],
      [75, null, 0],
    ],
  );
});
test("Esclude servizi e non apre altri percorsi sul PC", () => {
  assert.equal(
    catalog([{ ...v, product: { ...v.product, tags: ["clip", "servizio"] } }])
      .length,
    0,
  );
  assert.ok(isPcCassaProxyAllowedPath("/appointments/repubblica/magazzino"));
  assert.ok(
    !isPcCassaProxyAllowedPath("/appointments/repubblica/magazzino/settings"),
  );
  assert.ok(!isPcCassaProxyAllowedPath("/appointments/duomo/magazzino"));
});
