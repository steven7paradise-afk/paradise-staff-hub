import { isSidebarIconName } from "./sidebar-icons";

const retiredPages = ["/recruitment", "/consulenza-online", "/barcode-labels", "/programmazione-responsabile-di-turno", "/responsabile-di-turno"];

export function isActiveStaffPage(route: string) {
  const path = route.split(/[?#]/)[0];
  return !retiredPages.some(page => path === page || path.startsWith(page + "/"));
}

export type SidebarArea = "LAVORO" | "PERSONALE";

export type SidebarFolder = {
  id: string;
  title: string;
  routes: string[];
  labels?: Record<string, string>;
  icons?: Record<string, string>;
  area?: SidebarArea;
};

export function inferSidebarArea(folder: { title?: unknown; area?: unknown }): SidebarArea {
  if (folder.area === "PERSONALE") return "PERSONALE";
  if (folder.area === "LAVORO") return "LAVORO";
  const title = typeof folder.title === "string" ? folder.title.toLowerCase() : "";
  return title.includes("il mio lavoro") || title.includes("personale") || title.includes("profilo")
    ? "PERSONALE"
    : "LAVORO";
}

export function includeOrderConversionsInSidebar<T extends { routes: string[] }>(folders: T[]): T[] {
  if (folders.some((folder) => folder.routes.includes("/conversioni"))) return folders;
  return folders.map((folder) => {
    const index = folder.routes.indexOf("/orders");
    return index < 0 ? folder : {
      ...folder,
      routes: [...folder.routes.slice(0, index + 1), "/conversioni", ...folder.routes.slice(index + 1)],
    };
  });
}

export function normalizeSidebarFolders(value: unknown): SidebarFolder[] {
  if (!Array.isArray(value)) return [];
  const folders = value
    .filter((folder): folder is Record<string, unknown> => Boolean(folder) && typeof folder === "object")
    .map((folder, index) => ({
      id: typeof folder.id === "string" ? folder.id : `folder-${index}`,
      title: typeof folder.title === "string" ? folder.title : "Menu",
      routes: Array.isArray(folder.routes) ? folder.routes.filter((route): route is string => typeof route === "string" && isActiveStaffPage(route)) : [],
      labels: folder.labels && typeof folder.labels === "object" && !Array.isArray(folder.labels)
        ? Object.fromEntries(Object.entries(folder.labels).filter(([, label]) => typeof label === "string")) as Record<string, string>
        : {},
      icons: folder.icons && typeof folder.icons === "object" && !Array.isArray(folder.icons)
        ? Object.fromEntries(Object.entries(folder.icons).filter(([, icon]) => isSidebarIconName(icon))) as Record<string, string>
        : {},
      area: inferSidebarArea(folder),
    }));
  // Keep the existing Staff position when a saved layout lists both pages.
  let hasStaff = folders.some(folder => folder.routes.includes("/staff"));
  for (const folder of folders) {
    folder.routes = folder.routes.flatMap(route => {
      if (route !== "/employees") return [route];
      if (hasStaff) return [];
      hasStaff = true;
      return ["/staff"];
    });
  }
  return includeOrderConversionsInSidebar(folders);
}

export function resolveSidebarLayout(
  value: unknown,
  role: string,
  mansione?: string | null,
): SidebarFolder[] | null {
  if (Array.isArray(value)) return normalizeSidebarFolders(value);
  if (!value || typeof value !== "object") return null;

  const raw = value as { default?: unknown; targets?: unknown };
  const targets = raw.targets && typeof raw.targets === "object" && !Array.isArray(raw.targets)
    ? raw.targets as Record<string, unknown>
    : {};
  const cleanMansione = mansione?.trim().toLowerCase();
  const hasMansioneLayout = Boolean(cleanMansione)
    && Object.prototype.hasOwnProperty.call(targets, cleanMansione as string);
  const targetLayout = hasMansioneLayout
    ? targets[cleanMansione as string]
    : targets[role];

  return normalizeSidebarFolders(targetLayout ?? raw.default);
}

export function organizeWorkPages(folders: SidebarFolder[]): SidebarFolder[] {
  if (folders.some(f => f.id === "pc-cassa" || f.id === "ex-dipendente")) return folders;
  let result = folders;
  for (const [route, title, id, match] of [
    ["/client-control", "Assistenza Cliente", "assistenza-cliente", /^assistenza client[ei]$/i],
    ["/cash", "Amministrativo", "amministrativo", /^(amministrativo|amministrazione)$/i],
  ] as const) {
    const source = result.find(f => f.routes.includes(route));
    if (!source) continue;
    const target = result.find(f => f.area !== "PERSONALE" && match.test(f.title.trim()));
    const destination = target ?? { id: "staff-" + id, title, routes: [], area: "LAVORO" as const };
    result = (target ? result : [...result, destination]).map(f => {
      if (f === destination) return {
        ...f, routes: [...f.routes.filter(r => r !== route), route],
        labels: { ...f.labels, ...source.labels?.[route] && { [route]: source.labels[route] } },
        icons: { ...f.icons, ...source.icons?.[route] && { [route]: source.icons[route] } },
      };
      return f.routes.includes(route) ? { ...f, routes: f.routes.filter(r => r !== route) } : f;
    });
  }
  return result;
}
