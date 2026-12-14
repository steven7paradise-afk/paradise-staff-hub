import { catalog, type HairVariant } from "./hair-stock";
const query = `query Hair($cursor:String,$q:String!){
 productVariants(first:240,after:$cursor,query:$q){
  pageInfo{hasNextPage endCursor}
  nodes{barcode selectedOptions{name value}
   product{id title tags featuredMedia{preview{image{url(transform:{maxWidth:160,maxHeight:160,crop:CENTER})}}}}
   inventoryItem{
    salon:inventoryLevel(locationId:"gid://shopify/Location/108371673434"){quantities(names:["available"]){quantity}}
    show:inventoryLevel(locationId:"gid://shopify/Location/108205932890"){quantities(names:["available"]){quantity}}
   }
  }
 }
}`;
const q = [
  "microtessitura",
  "metodo-microtessitura",
  "tessitura",
  "clip",
  "metodo-clip",
  "clip-in-paradise",
  "clip recuperato",
  "microcheratina",
  "metodo-microcheratina",
  "biadesivo",
  "metodo-biadesivo",
  "curly",
  "metodo-curly",
]
  .map((tag) => 'tag:"' + tag + '"')
  .join(" OR ");
async function readStock() {
  const shop = process.env.SHOPIFY_SHOP_DOMAIN,
    token = process.env.SHOPIFY_ACCESS_TOKEN;
  if (!shop || !token || !/^[-a-z0-9]+\.myshopify\.com$/i.test(shop))
    throw Error("Shopify non configurato");
  const all: HairVariant[] = [];
  const signal = AbortSignal.timeout(16000);
  let cursor: string | null = null;
  for (let page = 0; page < 20; page++) {
    const res: Response = await fetch(
      "https://" + shop + "/admin/api/2026-07/graphql.json",
      {
        method: "POST",
        headers: {
          "X-Shopify-Access-Token": token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query, variables: { cursor, q } }),
        cache: "no-store",
        signal,
      },
    );
    if (!res.ok) throw Error("Stock non disponibile");
    const j: {
      errors?: unknown[];
      data?: {
        productVariants: {
          nodes: HairVariant[];
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
        };
      };
    } = await res.json();
    if (j.errors?.length || !j.data?.productVariants)
      throw Error("Lettura incompleta");
    const { nodes, pageInfo } = j.data.productVariants;
    all.push(...nodes);
    if (!pageInfo.hasNextPage) {
      const rows = catalog(all);
      if (!rows.length) throw Error("Catalogo vuoto");
      return { rows, at: Date.now() };
    }
    if (!pageInfo.endCursor || pageInfo.endCursor === cursor) break;
    cursor = pageInfo.endCursor;
  }
  throw Error("Catalogo incompleto");
}
type Stock = Awaited<ReturnType<typeof readStock>>;
let cached: Stock | undefined;
let pending: Promise<Stock> | undefined;
export async function hairStock() {
  if (cached && Date.now() - cached.at < 30000) return cached;
  pending ??= readStock()
    .then((data) => (cached = data))
    .finally(() => {
      pending = undefined;
    });
  return pending;
}
