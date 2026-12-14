export const families = [
  "Tessiture",
  "Clip",
  "Microcheratina",
  "Biadesivo",
  "Riccio",
] as const;
export type HairRow = {
  id: string;
  name: string;
  category: string;
  weight: string;
  image: string;
  codes: string[];
  size: number;
  salon: number | null;
  showroom: number | null;
};
type Level = { quantities: { quantity: number }[] } | null;
export type HairVariant = {
  barcode: string | null;
  selectedOptions: { name: string; value: string }[];
  product: {
    id: string;
    title: string;
    tags: string[];
    featuredMedia?: { preview?: { image?: { url: string } } };
  };
  inventoryItem: { salon: Level; show: Level };
};
function amount(level: Level) {
  return level?.quantities[0]?.quantity ?? null;
}
function add(a: number | null, b: number | null) {
  return a === null && b === null ? null : (a ?? 0) + (b ?? 0);
}
export function catalog(variants: HairVariant[]) {
  const rows = new Map<string, HairRow>();
  for (const v of variants) {
    const p = v.product,
      tags = p.tags.map((t) =>
        t
          .toLowerCase()
          .trim()
          .replace(/^metodo[-_\s]+/, ""),
      );
    if (tags.includes("servizio")) continue;
    const category = tags.some((t) => /^(microtessitur|tessitur)/.test(t))
      ? "Tessiture"
      : tags.some((t) => t.startsWith("microcheratina"))
        ? "Microcheratina"
        : tags.some((t) => t.startsWith("biadesivo"))
          ? "Biadesivo"
          : tags.some((t) => t.startsWith("curly"))
            ? "Riccio"
            : tags.some((t) => t.startsWith("clip"))
              ? "Clip"
              : "";
    const recovered = tags.some((t) => t.includes("recuperat"));
    const small = tags.includes("25gr") || tags.includes("recuperato-25gr");
    const weight =
      category === "Clip"
        ? recovered
          ? "Recuperato"
          : "190 g"
        : (recovered ? "Recuperato · " : "") + (small ? "25 g" : "50 g");
    const opts = v.selectedOptions;
    const values = [
      opts.find((o) => /ghezza/i.test(o.name))?.value,
      ...opts.map((o) => o.value),
      ...tags.filter((t) => /^lunghezza-/.test(t)),
    ];
    const size = values
      .map((x) => Number(x?.match(/\b(40|50|55|65|75)\s*cm/i)?.[1]))
      .find(
        (n) =>
          n &&
          (n !== 50 ||
            (category === "Microcheratina" && small) ||
            (category === "Tessiture" && recovered && !small)),
      );
    if (!category || !size || (!v.inventoryItem.salon && !v.inventoryItem.show))
      continue;
    const id = p.id + "-" + size;
    const url = p.featuredMedia?.preview?.image?.url || "";
    const row: HairRow = rows.get(id) ?? {
      id,
      name: p.title,
      category,
      weight,
      size,
      image: url.startsWith("https://cdn.shopify.com/") ? url : "",
      codes: [],
      salon: null,
      showroom: null,
    };
    row.salon = add(row.salon, amount(v.inventoryItem.salon));
    row.showroom = add(row.showroom, amount(v.inventoryItem.show));
    if (v.barcode && !row.codes.includes(v.barcode)) row.codes.push(v.barcode);
    rows.set(id, row);
  }
  return [...rows.values()]
    .map((r) => ({
      ...r,
      salon: r.salon === null ? null : Math.max(0, r.salon),
      showroom: r.showroom === null ? null : Math.max(0, r.showroom),
    }))
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, "it", { numeric: true }) ||
        a.size - b.size,
    );
}
function clean(s: string) {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/(\d)\s*cm\b/g, "$1")
    .replace(/(\d)\s*gr?\b/g, "$1g")
    .replace(/(\d),(\d)/g, "$1.$2")
    .trim();
}
export function matches(row: HairRow, q: string) {
  const text = clean(
    [row.name, row.category, row.weight, row.size, ...row.codes].join(" "),
  );
  return clean(q)
    .split(/\s+/)
    .every((t) =>
      /^\d+(?:\.[a-z0-9]+)?$/.test(t)
        ? text.split(/[\s/]+/).includes(t) || row.codes.includes(t)
        : text.includes(t),
    );
}
