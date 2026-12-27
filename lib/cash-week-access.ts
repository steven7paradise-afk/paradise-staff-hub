import { prisma } from "./prisma";

type Actor = { id: string; role: string; sede_id: string | null };
export const archiveGrantKey = (id: string) => "cash_week_archive_read_all:" + id;

// The page and API separately require an active account with /cash access.
export async function weeklyScope(user: Actor, readGrant = async (key: string) =>
  (await prisma.setting.findUnique({ where: { key }, select: { value: true } }))?.value) {
  if (["ZERO", "SUPER_ADMIN", "ADMIN"].includes(user.role)) {
    return { archiveLocation: null, writeLocation: null };
  }
  if (user.role !== "RESPONSABILE") return null;
  const home = user.sede_id || "none";
  const all = await readGrant(archiveGrantKey(user.id)) === true;
  return { archiveLocation: all ? null : home, writeLocation: home };
}

export function canUseWeekLocation(scope: NonNullable<Awaited<ReturnType<typeof weeklyScope>>>, id: string, readOnly: boolean) {
  const location = readOnly ? scope.archiveLocation : scope.writeLocation;
  return location === null || (location !== "none" && location === id);
}
