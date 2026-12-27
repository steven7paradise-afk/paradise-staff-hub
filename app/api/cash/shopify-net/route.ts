import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canAccessForUser } from "@/lib/roles";
import { shopifyCashForDay } from "@/lib/cash-gaps";
import { getShopifyRevenueRange } from "@/lib/shopify-payment-register";

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return new Response(null, {status: 401});
  const user = await prisma.user.findUnique({
    where: {id: session.user.id},
    select: {id:true, active:true, role:true, mansione:true, access_list:true, sede_id:true},
  });
  if (!user?.active || !["ZERO","SUPER_ADMIN","ADMIN"].includes(user.role)
      || !await canAccessForUser(prisma, "/cash", user)) return new Response(null, {status: 403});
  const params = new URL(request.url).searchParams;
  const date = params.get("date") ?? "";
  const locationId = params.get("locationId") ?? "";
  const day = new Date(date + "T00:00:00Z");
  const today = new Intl.DateTimeFormat("en-CA", {timeZone:"Europe/Rome"}).format(new Date());
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0,10) !== date || date > today)
    return new Response(null, {status: 400});
  const locations = await prisma.location.findMany({select:{id:true, name:true}});
  if (!locations.some(site => site.id === locationId)) return new Response(null, {status: 400});
  day.setUTCDate(day.getUTCDate()+1);
  const source = await getShopifyRevenueRange(date, day.toISOString().slice(0,10), true);
  const cents = shopifyCashForDay(source, locations, locationId, date);
  return Response.json({cents}, {headers:{"Cache-Control":"private, no-store"}});
}
