import { StaffHeader } from "./staff-header";
import { accessFor } from "@/lib/mcp/permissions";
import type { Prisma } from "@prisma/client";
import { getRenderSession } from "@/lib/auth";
import { canAccessSalonShiftModules, isSalonCollaborator } from "@/lib/salon-shift-access";
import { isRepubblicaReceptionist } from "@/lib/appointment-arrival-access";
import { brandingCss, getBrandingTheme } from "@/lib/branding";
import { prisma } from "@/lib/prisma";
import { MANSIONI_PERMISSIONS_SETTING_KEY, ROLE_PERMISSIONS_SETTING_KEY, mergePermissionSets, normalizeMansionePermissions, normalizeRolePermissions, roleLabels, routePermissions, visibleForRole, type PermissionSet, type Role } from "@/lib/roles";
import { normalizeServicePage, servicePages } from "@/lib/service-pages";
import { ASSISTANCE_TABLES_ACCESS_KEY, canUseAssistanceTables, normalizeAssistanceTablesAccess } from "@/lib/assistance-tables";
import { canViewPlanning, normalizePlanningAccess, PLANNING_ACCESS_KEY } from "@/lib/planning-access";
import { hasTaskAccess } from "@/lib/task-access";
import { resolveDrivePhotoUrl } from "@/lib/photo-url";
import { cn } from "@/lib/utils";
import { LogoutButton } from "@/components/logout-button";
import { SidebarFrame } from "@/components/sidebar-frame";
import { ThemeRestorer, TopControls } from "@/components/top-controls";
import { NotificationWatcher } from "@/components/notification-watcher";
import { MobileMenuDrawer } from "@/components/mobile-menu-drawer";
import { DesktopSidebarNav } from "@/components/desktop-sidebar-nav";
import { DynamicIcon } from "@/components/dynamic-icon";
import { AdminAssistant } from "@/components/admin-assistant";
import { RemoteControlBridge } from "@/components/remote-control-bridge";
import { AppointmentIdleSessionGuard } from "@/components/use-appointment-idle-session";
import { AppointmentReceptionSessionGuard } from "@/components/appointment-reception-session-guard";
import { appointmentPcReceptionCookieName } from "@/lib/appointment-pc-reception-session";
import { findAppointmentPcReceptionOperator } from "@/lib/appointment-pc-reception-operator";
import pkg from "@/package.json";
import { redirect } from "next/navigation";
import { FORMER_EMPLOYEE_STATUS, formerEmployeeAccessDates } from "@/lib/former-employee";
import { resolveSidebarLayout, type SidebarFolder } from "@/lib/sidebar-layout";
import { cookies } from "next/headers";
import { appointmentSalonUrl, type AppointmentSalonSlug } from "@/lib/appointment-salon-url";
import { appointmentSalonForPC, appointmentsPcCookieName, checkPCAuthorization } from "@/lib/appointments-pc-auth";

function getContrastYIQ(hexcolor: string) {
  const hex = hexcolor.replace("#", "");
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);
  if (isNaN(r) || isNaN(g) || isNaN(b)) return "dark";
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 128 ? "dark" : "light";
}

const nav = [
  { href: "/reviews", label: "Recensioni", iconName: "Star", roles: ["ZERO", "SUPER_ADMIN"], section: "Planning & Saloni" },
  // Section: Generale
  { href: "/dashboard", label: "Dashboard", iconName: "LayoutDashboard", roles: ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE", "MAGAZZINO", "DIPENDENTE"], section: "Generale" },
  { href: "/hub", label: "Magazzino Paradise", iconName: "PanelsTopLeft", roles: routePermissions["/hub"], section: "Planning & Saloni" },
  { href: "/my-shifts", label: "I miei turni", iconName: "CalendarDays", roles: ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE", "DIPENDENTE"], section: "Generale" },
  { href: "/responsabile-di-turno", label: "Responsabile di turno", iconName: "UserRound", roles: routePermissions["/responsabile-di-turno"], section: "Generale" },
  { href: "/programmazione-responsabile-di-turno", label: "Turni responsabili", iconName: "CalendarDays", roles: routePermissions["/programmazione-responsabile-di-turno"], section: "Generale" },
  { href: "/tasks", label: "Task", iconName: "CheckSquare", roles: ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE", "DIPENDENTE"], section: "Generale" },
  { href: "/premio-risultato", label: "Premio di risultato", iconName: "Award", roles: ["ZERO", "SUPER_ADMIN", "ADMIN"], section: "Generale" },
  { href: "/notifications", label: "Comunicazioni", iconName: "Bell", roles: ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE", "DIPENDENTE"], section: "Generale" },

  // Section: Planning & Saloni
  { href: "/schedules", label: "Planning", iconName: "CalendarDays", roles: ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE", "DIPENDENTE"], section: "Planning & Saloni" },
  { href: "/social-calendar", label: "Programmazione Social", iconName: "Share2", roles: ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE"], section: "Planning & Saloni" },
  { href: "/locations", label: "Saloni", iconName: "Building2", roles: ["ZERO", "SUPER_ADMIN", "ADMIN"], section: "Planning & Saloni" },
  { href: "/orders", label: "Ordini", iconName: "ShoppingCart", roles: ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE", "DIPENDENTE"], section: "Planning & Saloni" },
  { href: "/conversioni", label: "Conversioni", iconName: "ArrowLeftRight", roles: routePermissions["/orders"], section: "Planning & Saloni" },
  { href: "/shopify-orders", label: "Ordini Shopify", iconName: "Store", roles: routePermissions["/shopify-orders"], section: "Planning & Saloni" },
  { href: "/shipping", label: "Spedizioni", iconName: "Truck", roles: routePermissions["/shipping"], section: "Planning & Saloni" },
  { href: "/barcode-labels", label: "Etichette barcode", iconName: "Barcode", roles: routePermissions["/barcode-labels"], section: "Planning & Saloni" },
  { href: "/appointments", label: "Appuntamenti", iconName: "CalendarDays", roles: ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE"], section: "Planning & Saloni" },
  { href: "/consulenza-online", label: "Consulenza Online", iconName: "Video", roles: ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE"], section: "Planning & Saloni" },
  { href: "/cash", label: "Cassa", iconName: "DollarSign", roles: ["ZERO", "SUPER_ADMIN", "ADMIN"], section: "Planning & Saloni" },
  { href: "/cassa-live", label: "Terminale POS", iconName: "CashRegister", roles: routePermissions["/cassa-live"], section: "Planning & Saloni" },
  { href: "/invoices", label: "Fatture", iconName: "ReceiptText", roles: ["ZERO", "SUPER_ADMIN", "ADMIN"], section: "Planning & Saloni" },
  { href: "/refunds", label: "Rimborsi", iconName: "RotateCcw", roles: ["ZERO", "SUPER_ADMIN", "ADMIN"], section: "Planning & Saloni" },
  { href: "/client-control", label: "Controllo Cliente", iconName: "BarChart3", roles: ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE"], section: "Planning & Saloni" },
  { href: "/fine-giornata", label: "Fine giornata", iconName: "ClipboardCheck", roles: ["ZERO", "SUPER_ADMIN", "ADMIN"], section: "Planning & Saloni" },
  { href: "/tables", label: "Tabelle", iconName: "Table2", roles: ["ZERO", "SUPER_ADMIN", "ADMIN", "DIPENDENTE"], section: "Planning & Saloni" },
  { href: "/tablet-clock", label: "Tablet Clock", iconName: "Smartphone", roles: routePermissions["/tablet-clock"], section: "Planning & Saloni" },
  { href: "/settings/forms", label: "Moduli", iconName: "ClipboardList", roles: ["ZERO", "SUPER_ADMIN", "ADMIN"], section: "Planning & Saloni" },
  { href: "/service-forms", label: "Moduli", iconName: "ClipboardList", roles: ["RESPONSABILE"], section: "Planning & Saloni" },

  // Section: Gestione Staff
  { href: "/staff", label: "Staff Paradise", iconName: "Users", roles: ["ZERO", "SUPER_ADMIN", "ADMIN"], section: "Gestione Staff" },
  { href: "/recruitment", label: "Talent System", iconName: "UserPlus", roles: ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE"], section: "Gestione Staff" },
  { href: "/attendance", label: "Timbrature", iconName: "CalendarCheck", roles: ["ZERO", "SUPER_ADMIN", "ADMIN"], section: "Gestione Staff" },
  { href: "/registro-giornaliero", label: "Registro giornaliero", iconName: "CalendarCheck", roles: ["SUPER_ADMIN"], section: "Generale" },
  { href: "/work-hours", label: "Ore staff", iconName: "Calculator", roles: ["ZERO", "SUPER_ADMIN", "ADMIN"], section: "Gestione Staff" },
  { href: "/requests", label: "Ferie e permessi", iconName: "ShieldCheck", roles: ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE", "DIPENDENTE"], section: "Gestione Staff" },
  { href: "/documents", label: "Documenti", iconName: "FileText", roles: ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE", "DIPENDENTE"], section: "Gestione Staff" },
  { href: "/cedolini", label: "Cedolini", iconName: "FileCheck2", roles: ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE"], section: "Gestione Staff" },
  { href: "/malattie", label: "Malattie", iconName: "Heart", roles: ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE"], section: "Gestione Staff" },

  // Section: Impostazioni
  { href: "/profile", label: "Profilo", iconName: "UserRound", roles: ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE", "DIPENDENTE"], section: "Impostazioni" },
  { href: "/settings", label: "Impostazioni", iconName: "Settings", roles: ["ZERO", "SUPER_ADMIN", "ADMIN"], section: "Impostazioni" },
] satisfies { href: string; label: string; iconName: string; roles: Role[]; section?: string }[];

const permissionMenuOverrides = [
  { href: "/service-notes", label: "NOTE", iconName: "FilePenLine", section: "Generale" },
  { href: "/service-forms", label: "Moduli operativi", iconName: "ReceiptText", section: "Planning & Saloni" },
] satisfies { href: string; label: string; iconName: string; section?: string }[];

function uniqueMenuItemsForAccess(role: Role) {
  const items = [
    ...nav.map((item) => ({ ...item, roles: [role] as Role[] })),
    ...permissionMenuOverrides.map((item) => ({ ...item, roles: [role] as Role[] })),
  ];
  return dedupeMenuItems(items);
}

function dedupeMenuItems<T extends { href: string }>(items: T[]) {
  const seen = new Set<string>();

  return items.filter((item) => {
    if (seen.has(item.href)) return false;
    seen.add(item.href);
    return true;
  });
}

export async function AppShell({ children, title, subtitle, role, hideHeader = false, hideMobileHeader = false, hidePageHeaderOnMobile = false, transparentMain = false, transparentMobileHeader = false, pcMode = false, pcArrivalOnly = false, pcSalon, pcDisplayUser = null, pcProfileChooserHrefOverride, remoteController = false, edgeToEdgeMain = false, hideDesktopControls = false, compactDarkSidebar = false, hideDesktopSidebar = false, hideAdminAssistant = false }: { children: React.ReactNode; title: string; subtitle?: string; role?: Role; hideHeader?: boolean; hideMobileHeader?: boolean; hidePageHeaderOnMobile?: boolean; transparentMain?: boolean; transparentMobileHeader?: boolean; pcMode?: boolean; pcArrivalOnly?: boolean; pcSalon?: AppointmentSalonSlug | null; pcDisplayUser?: { name: string; photo_url?: string | null } | null; pcProfileChooserHrefOverride?: string; remoteController?: boolean; edgeToEdgeMain?: boolean; hideDesktopControls?: boolean; compactDarkSidebar?: boolean; hideDesktopSidebar?: boolean; hideAdminAssistant?: boolean }) {
  const [session, branding] = await Promise.all([getRenderSession(), getBrandingTheme()]);
  const isPcCassa = pcMode;
  if (!session?.user?.id && !isPcCassa) redirect("/login");
  let activePcSalon = pcSalon;
  const pcCookies = isPcCassa && !remoteController ? await cookies() : null;
  const pcToken = pcCookies?.get(appointmentsPcCookieName)?.value;
  const device = pcCookies ? await checkPCAuthorization(pcToken) : null;
  if (device && activePcSalon === undefined) activePcSalon = await appointmentSalonForPC(device.locationId);
  const pcAppointmentsHref = appointmentSalonUrl(activePcSalon || "buenos-aires");
  const pcProfileChooserHref = pcProfileChooserHrefOverride || `${pcAppointmentsHref}?choose=1`;
  const receptionOperator = device?.accessMode === "reception"
    ? await findAppointmentPcReceptionOperator(device, pcToken, pcCookies?.get(appointmentPcReceptionCookieName)?.value)
    : null;
  if (device?.accessMode === "reception" && !receptionOperator) redirect(pcProfileChooserHref);
  if (receptionOperator?.arrivalOnly && !pcArrivalOnly) redirect(pcAppointmentsHref);
  if (receptionOperator) pcDisplayUser = { name: receptionOperator.name, photo_url: receptionOperator.photo_url };
  const currentRole = (role ?? session?.user?.role ?? "DIPENDENTE") as Role;

  const settingsKeys = [
    ASSISTANCE_TABLES_ACCESS_KEY,
    PLANNING_ACCESS_KEY,
    ROLE_PERMISSIONS_SETTING_KEY,
    MANSIONI_PERMISSIONS_SETTING_KEY,
    "sidebar_configuration",
  ];
  if (currentRole === "DIPENDENTE" && session?.user?.sedeId) {
    settingsKeys.push(`service_page:${session.user.sedeId}`);
  }

  const settingsPromise = prisma.setting.findMany({
    where: { key: { in: settingsKeys } }
  }).catch(() => []);

  const formsAccessPromise = currentRole === "DIPENDENTE" && session?.user?.id
    ? prisma.serviceForm.findMany({
        where: { active: true },
        select: { notify_user_ids: true, notify_roles: true }
      }).catch(() => [])
    : Promise.resolve([]);

  const currentUserPromise = session?.user?.id
    ? prisma.user.findUnique({
        where: { id: session.user.id },
        select: {
          id: true,
          role: true,
          name: true,
          photo_url: true,
          header_color: true,
          sidebar_color: true,
          mansione: true,
          employee_status: true,
          workforce_data: true,
          last_edited_at: true,
          location: { select: { name: true, active: true } },
        },
      }).catch(() => null)
    : Promise.resolve(null);
  const unreadNotificationsPromise = session?.user?.id
    ? prisma.notification.count({ where: { user_id: session.user.id, read: false } }).catch(() => 0)
    : Promise.resolve(0);

  const requestScope: Prisma.LeaveRequestWhereInput = currentRole === "DIPENDENTE" && session?.user?.id
    ? { user_id: session.user.id }
    : currentRole === "RESPONSABILE" && session?.user?.sedeId
      ? { user: { sede_id: session.user.sedeId } }
      : {};
  const requestActionsPromise = session?.user?.id && ["ZERO", "SUPER_ADMIN", "ADMIN", "RESPONSABILE", "DIPENDENTE"].includes(currentRole)
    ? prisma.leaveRequest.count({
        where: {
          ...requestScope,
          NOT: { admin_note: { contains: "[ELIMINATA_DA_MALATTIE]" } },
          OR: [
            { status: "PENDING" },
            { type: "MALATTIA", medical_code: null },
            {
              reason: { startsWith: "RITARDO AUTOMATICO — " },
              employee_viewed_at: null,
              employee_acknowledged_at: null,
            },
          ],
        },
      }).catch(() => 0)
    : Promise.resolve(0);

  const [settingsList, formsAccessSettings, currentUser, unreadNotifications, requestActions] = await Promise.all([
    settingsPromise,
    formsAccessPromise,
    currentUserPromise,
    unreadNotificationsPromise,
    requestActionsPromise,
  ]);
  const displayUser = pcDisplayUser ?? currentUser;
  const isFormerEmployee = currentUser?.employee_status === FORMER_EMPLOYEE_STATUS;
  if (isFormerEmployee && formerEmployeeAccessDates(currentUser.workforce_data, currentUser.last_edited_at).until.getTime() < Date.now()) {
    redirect("/login?documentAccessExpired=1");
  }
  const salonShiftModulesEnabled = isPcCassa || !currentUser || !isSalonCollaborator(currentUser)
    ? true
    : await canAccessSalonShiftModules(currentUser).catch(() => false);

  const settingsMap = new Map(settingsList.map((s) => [s.key, s]));
  const sidebarConfigSetting = settingsMap.get("sidebar_configuration") || null;
  const rolePermissionsSetting = settingsMap.get(ROLE_PERMISSIONS_SETTING_KEY) || null;
  const mansionePermissionsSetting = settingsMap.get(MANSIONI_PERMISSIONS_SETTING_KEY) || null;
  const planningAccessSetting = settingsMap.get(PLANNING_ACCESS_KEY) || null;
  const tablesAccessSetting = settingsMap.get(ASSISTANCE_TABLES_ACCESS_KEY) || null;
  const serviceSetting = currentRole === "DIPENDENTE" && session?.user?.sedeId
    ? settingsMap.get(`service_page:${session.user.sedeId}`) || null
    : null;

  let servicePageNum = 1;
  let customLabel = "";
  let customIcon = "";

  if (serviceSetting?.value) {
    if (typeof serviceSetting.value === "object" && serviceSetting.value !== null && !Array.isArray(serviceSetting.value)) {
      const valObj = serviceSetting.value as any;
      servicePageNum = Number(valObj.page) || 1;
      customLabel = String(valObj.customName || "");
      customIcon = String(valObj.customIcon || "");
    } else {
      servicePageNum = Number(serviceSetting.value) || 1;
    }
  }

  const servicePage = servicePages[normalizeServicePage(servicePageNum)];
  const selectedServiceItem = {
    href: servicePage.href,
    label: customLabel || servicePage.label,
    iconName: customIcon || servicePage.iconName,
    roles: ["DIPENDENTE"] as Role[],
    section: "Generale"
  };

  const hasFormsAccess = currentRole === "DIPENDENTE" && session?.user?.id
    ? formsAccessSettings.some((form) => {
        const notifyUserIds = form.notify_user_ids as string[] | null;
        const notifyRoles = form.notify_roles as string[] | null;
        return (
          (notifyUserIds && Array.isArray(notifyUserIds) && notifyUserIds.includes(session.user.id)) ||
          (notifyRoles && Array.isArray(notifyRoles) && notifyRoles.includes(currentRole))
        );
      })
    : false;

  const showFormsLinkSeparately = hasFormsAccess && servicePageNum !== 3;

  const formsLinkItem = {
    href: "/service-forms",
    label: "Cassa",
    iconName: "ReceiptText",
    roles: ["DIPENDENTE"] as Role[],
    section: "Generale"
  };

  const userHasSocialAccess = currentUser?.mansione?.toLowerCase().includes("social");
  const userHasAppointmentsAccess = currentUser?.mansione?.toLowerCase().includes("assistenza");
  const userHasOnlineConsultationsAccess = currentUser?.mansione?.toLowerCase().includes("assistenza");
  const userHasTaskAccess = hasTaskAccess(currentRole, currentUser?.mansione, currentUser?.location?.name);
  const tablesAccess = normalizeAssistanceTablesAccess(tablesAccessSetting?.value);
  const userHasTablesAccess = canUseAssistanceTables(currentRole, currentUser?.mansione, session?.user?.id, tablesAccess);
  const planningAccess = normalizePlanningAccess(planningAccessSetting?.value);
  const userHasPlanningAccess = canViewPlanning(currentRole, session?.user?.id, planningAccess);
  const rolePermissionMap = normalizeRolePermissions(rolePermissionsSetting?.value);
  const mansionePermissionMap = normalizeMansionePermissions(mansionePermissionsSetting?.value);
  const cleanMansione = currentUser?.mansione?.trim().toLowerCase();
  const effectivePermissionSet: PermissionSet | null = currentRole === "ZERO"
    ? null
    : mergePermissionSets(rolePermissionMap[currentRole], cleanMansione ? mansionePermissionMap[cleanMansione] : null);
  const taskNavItem = { href: "/tasks", label: "Task", iconName: "CheckSquare", roles: [currentRole] as Role[], section: "Generale" };
  const tablesNavItem = { href: "/tables", label: "Tabelle", iconName: "Table2", roles: [currentRole] as Role[], section: "Generale" };
  let baseItems = visibleForRole(nav, currentRole)
    .filter((item) => item.href !== "/schedules" || userHasPlanningAccess)
    .filter((item) => item.href !== "/tables" || userHasTablesAccess)
    .filter((item) => item.href !== "/tasks" || userHasTaskAccess);

  const canSeeReviews = Boolean(session?.user?.id && (await accessFor(session.user.id))?.role === "super_admin");
  baseItems = baseItems.filter(item => item.href !== "/reviews");
  if (canSeeReviews) baseItems.push({ href: "/reviews", label: "Recensioni", iconName: "Star", roles: [currentRole], section: "Planning & Saloni" });
  let sidebarConfig = resolveSidebarLayout(sidebarConfigSetting?.value, currentRole, currentUser?.mansione);
  if (sidebarConfig && currentRole === "SUPER_ADMIN") {
    const primaryIndex = sidebarConfig.findIndex(section => /principale/i.test(section.title) || section.routes.includes("/dashboard"));
    sidebarConfig = sidebarConfig.map((section, index) => ({ ...section, routes: [
      ...section.routes.filter(route => route !== "/registro-giornaliero"),
      ...(index === (primaryIndex < 0 ? 0 : primaryIndex) ? ["/registro-giornaliero"] : []),
    ] }));
  }
  if (
    (["ZERO", "SUPER_ADMIN", "ADMIN"].includes(currentRole) || effectivePermissionSet?.view.includes("/fine-giornata"))
    && sidebarConfig
    && !sidebarConfig.some((section) => section.routes.includes("/fine-giornata"))
  ) {
    const preferredSection = sidebarConfig.findIndex((section) =>
      section.id === "planning"
      || section.title.toLowerCase().includes("planning")
      || section.routes.includes("/client-control")
    );
    const sectionIndex = preferredSection >= 0 ? preferredSection : 0;
    sidebarConfig = sidebarConfig.map((section, index) => index === sectionIndex
      ? { ...section, routes: [...section.routes, "/fine-giornata"] }
      : section);
  }
  if (
    ["ZERO", "SUPER_ADMIN", "ADMIN"].includes(currentRole)
    && sidebarConfig
    && !sidebarConfig.some((section) => section.routes.includes("/barcode-labels"))
  ) {
    const preferredSection = sidebarConfig.findIndex((section) =>
      section.id === "planning"
      || section.title.toLowerCase().includes("planning")
      || section.routes.includes("/orders")
    );
    const sectionIndex = preferredSection >= 0 ? preferredSection : 0;
    sidebarConfig = sidebarConfig.map((section, index) => index === sectionIndex
      ? { ...section, routes: [...section.routes, "/barcode-labels"] }
      : section);
  }
  if (canSeeReviews && sidebarConfig?.length && !sidebarConfig.some(section => section.routes.includes("/reviews"))) {
    sidebarConfig = sidebarConfig.map((section, index) => index === 0 ? { ...section, routes: [...section.routes, "/reviews"] } : section);
  }
  const canSeeHub = effectivePermissionSet
    ? effectivePermissionSet.view.includes("/hub")
    : routePermissions["/hub"].includes(currentRole);
  if (
    canSeeHub
    && sidebarConfig
    && !sidebarConfig.some((section) => section.routes.includes("/hub"))
  ) {
    const preferredSection = sidebarConfig.findIndex((section) =>
      section.id === "planning"
      || section.title.toLowerCase().includes("planning")
      || section.routes.includes("/orders")
    );
    const sectionIndex = preferredSection >= 0 ? preferredSection : 0;
    sidebarConfig = sidebarConfig.map((section, index) => index === sectionIndex
      ? { ...section, routes: [...section.routes, "/hub"] }
      : section);
  }
  const getSidebarLabel = (href: string, fallback: string) => {
    const folder = sidebarConfig?.find((sec) => sec.routes.includes(href));
    return folder?.labels?.[href] || fallback;
  };
  const getSidebarIcon = (href: string, fallback: string) => {
    const folder = sidebarConfig?.find((sec) => sec.routes.includes(href));
    return folder?.icons?.[href] || fallback;
  };

  const getStructuredMenuItems = <T extends { href: string }>(flatList: T[]): T[] => {
    if (sidebarConfig === null) {
      return flatList;
    }
    const ordered: T[] = [];
    const addedHrefs = new Set<string>();

    sidebarConfig.forEach(sec => {
      const matched = flatList.filter(item => sec.routes.includes(item.href))
        .sort((a, b) => sec.routes.indexOf(a.href) - sec.routes.indexOf(b.href));
      
      matched.forEach(item => {
        if (!addedHrefs.has(item.href)) {
          ordered.push(item);
          addedHrefs.add(item.href);
        }
      });
    });

    return ordered;
  };

  const roleBasedItems = currentRole === "DIPENDENTE"
    ? [
        ...baseItems.filter((item) => item.href !== "/notifications" && item.href !== "/tasks" && item.href !== "/social-calendar" && item.href !== "/cash"),
        ...(selectedServiceItem.href === "/tasks" ? [] : [selectedServiceItem]),
        ...(showFormsLinkSeparately ? [formsLinkItem] : []),
        ...(userHasTaskAccess ? [taskNavItem] : []),
        ...(userHasSocialAccess ? [{ href: "/social-calendar", label: "Programmazione Social", iconName: "Share2", roles: ["DIPENDENTE"] as Role[], section: "Planning & Saloni" }] : []),
        ...(userHasAppointmentsAccess ? [
          { href: "/appointments", label: "Appuntamenti", iconName: "CalendarDays", roles: ["DIPENDENTE"] as Role[], section: "Planning & Saloni" }
        ] : []),
        ...(userHasOnlineConsultationsAccess ? [
          { href: "/consulenza-online", label: "Consulenza Online", iconName: "Video", roles: ["DIPENDENTE"] as Role[], section: "Planning & Saloni" }
        ] : []),
        ...(userHasTablesAccess ? [tablesNavItem] : []),
      ]
    : baseItems;

  const permissionCandidates = uniqueMenuItemsForAccess(currentRole);
  const rawItems = effectivePermissionSet
    ? [
        ...permissionCandidates,
        ...(selectedServiceItem.href === "/tasks" ? [] : [selectedServiceItem]),
        ...(showFormsLinkSeparately ? [formsLinkItem] : []),
      ]
    : roleBasedItems;
  const allowedRoutes = new Set(effectivePermissionSet?.view ?? []);
  const items = effectivePermissionSet
    ? rawItems.filter((item) => {
        const route = Object.keys(routePermissions)
          .sort((a, b) => b.length - a.length)
          .find((candidate) => item.href === candidate || item.href.startsWith(`${candidate}/`));
        return route ? allowedRoutes.has(route) : true;
      })
    : rawItems;
  const reviewNavItems = items.filter(item => item.href !== "/reviews");
  if (canSeeReviews) reviewNavItems.push({ href: "/reviews", label: "Recensioni", iconName: "Star", roles: [currentRole], section: "Planning & Saloni" });
  let sidebarItems = getStructuredMenuItems(dedupeMenuItems(reviewNavItems)).map((item: any) => ({
    href: item.href,
    label: getSidebarLabel(item.href, item.label),
    iconName: getSidebarIcon(item.href, item.iconName),
    section: item.section,
    badge: item.href === "/requests" ? requestActions : undefined,
  }));
  let effectiveSidebarConfig = sidebarConfig;
  if (currentRole !== "SUPER_ADMIN") sidebarItems = sidebarItems.filter(item => item.href !== "/registro-giornaliero");
  if (isFormerEmployee) {
    sidebarItems = sidebarItems.filter((item) => item.href === "/documents");
    effectiveSidebarConfig = [{ id: "ex-dipendente", title: "Documenti disponibili", routes: ["/documents"] }];
  }
  if (!salonShiftModulesEnabled) {
    sidebarItems = sidebarItems.filter(
      (item) => item.href !== "/service-forms" &&
        (item.href !== "/appointments" || Boolean(currentUser && isRepubblicaReceptionist(currentUser))),
    );
  }
  const hairStockItem = { href: "/appointments/repubblica/magazzino", label: "Magazzino", iconName: "Package", section: "", badge: undefined };
  if (!isPcCassa && activePcSalon === "repubblica" && !isFormerEmployee && salonShiftModulesEnabled && ["ZERO","SUPER_ADMIN","ADMIN"].includes(currentRole)) {
    const index = sidebarItems.findIndex(item => item.href === "/appointments");
    if (index >= 0) {
      sidebarItems.splice(index + 1, 0, { ...hairStockItem, section: sidebarItems[index].section });
      effectiveSidebarConfig = effectiveSidebarConfig?.map(section => section.routes.includes("/appointments")
        ? { ...section, routes: section.routes.flatMap(route => route === "/appointments" ? [route, hairStockItem.href] : [route]) }
        : section) ?? effectiveSidebarConfig;
    }
  }
  if (isPcCassa) {
    // Il PC Cassa deve avere sempre il proprio menu operativo. Non eredita il
    // layout personalizzato dei dipendenti, che potrebbe non contenere queste
    // pagine e lasciare quindi visibile una sidebar completamente vuota.
    sidebarItems = [
      { href: pcAppointmentsHref, label: "Appuntamenti", iconName: "CalendarDays", section: "", badge: undefined },
      { href: "/service-forms", label: "Cassa", iconName: "ReceiptText", section: "", badge: undefined },
      { href: "/shopify-orders", label: "Ordini Shopify", iconName: "ShoppingCart", section: "", badge: undefined },
    ];
    if (activePcSalon === "repubblica" && !pcArrivalOnly) sidebarItems.push(hairStockItem);
    if (pcArrivalOnly) sidebarItems = sidebarItems.filter(item => item.href === pcAppointmentsHref);
    effectiveSidebarConfig = [{ id: "pc-cassa", title: "", routes: sidebarItems.map(item => item.href) }];
  }
  const aside = (
      <aside className={cn(
        "z-30 min-h-[calc(env(safe-area-inset-top)+80px)] w-full max-w-full border-b-0 border-transparent text-[color:var(--sidebar-text)] xl:min-h-0 xl:px-5 xl:py-4 xl:flex xl:h-full xl:flex-col xl:overflow-hidden xl:rounded-[28px] xl:bg-[color:var(--user-sidebar-color,var(--sidebar))]",
        transparentMobileHeader 
          ? "absolute top-0 left-0 right-0 bg-transparent shadow-none px-4 pt-[calc(env(safe-area-inset-top)+10px)] pb-3" 
          : "bg-[color:var(--user-background-color,var(--background))] px-4 pt-[calc(env(safe-area-inset-top)+10px)] pb-3",
        hideMobileHeader && "hidden xl:flex"
      )}>
        {/* Mobile Header (xl:hidden) */}
        {!hideMobileHeader && (
          <div className="relative min-h-11 w-full xl:hidden">
          <MobileMenuDrawer
            logoUrl={branding.logo_url}
            userName={displayUser?.name ?? session?.user?.name ?? "PC Cassa"}
            userPhoto={displayUser?.photo_url ? resolveDrivePhotoUrl(displayUser.photo_url) : null}
            roleLabel={isPcCassa ? "PC Cassa" : currentUser?.mansione?.trim() || (currentRole === "DIPENDENTE" ? "Collaboratore" : roleLabels[currentRole])}
            unreadNotifications={unreadNotifications}
            items={sidebarItems}
            sidebarConfig={effectiveSidebarConfig}
            directionSidebar
            homeHref={isPcCassa ? pcAppointmentsHref : isFormerEmployee ? "/documents" : "/dashboard"}
            profileHref={isPcCassa ? pcProfileChooserHref : "/profile"}
            logoutRedirectTo={isPcCassa ? pcProfileChooserHref : undefined}
            logoutSkipSignOut={isPcCassa}
            logoutLabel={isPcCassa ? "Cambia profilo" : "Esci"}
          />
        </div>
      )}

        {/* Desktop Header & Nav Menu */}
        <div className="flex-1 min-h-0 flex flex-col hidden xl:flex">
          <DesktopSidebarNav
            logoUrl={branding.logo_url}
            logoColor={branding.logo_color}
            userName={displayUser?.name ?? session?.user?.name ?? "PC Cassa"}
            userPhoto={displayUser?.photo_url ?? null}
            roleLabel={isPcCassa ? "PC Cassa" : currentUser?.mansione?.trim() || (currentRole === "DIPENDENTE" ? "Collaboratore" : roleLabels[currentRole])}
            currentRole={currentRole}
            cashierMode={isPcCassa}
            unreadNotifications={unreadNotifications}
            items={sidebarItems}
            sidebarConfig={effectiveSidebarConfig}
            directionSidebar
          />
        </div>

        <div className="mt-auto hidden shrink-0 pt-3 xl:block">
          <LogoutButton
            className="sidebar-logout flex w-full items-center justify-center gap-3 rounded-lg border border-white/10 bg-white/[0.035] px-4 py-2.5 text-xs font-black uppercase tracking-wider text-[color:var(--sidebar-text)] transition hover:border-red-400/25 hover:bg-red-500/15 hover:text-red-200"
            redirectTo={isPcCassa ? pcProfileChooserHref : undefined}
            skipSignOut={isPcCassa}
            label={isPcCassa ? "Cambia profilo" : "Esci"}
            title={isPcCassa ? "Torna alla selezione profilo" : "Esci"}
          />
        </div>
      </aside>
  );
 
  const desktopControls = <TopControls
            unread={unreadNotifications}
            name={displayUser?.name ?? session?.user?.name ?? "Paradise"}
            photoUrl={displayUser?.photo_url ? resolveDrivePhotoUrl(displayUser.photo_url) : null}
            userId={isPcCassa ? "PC_CASSA" : session?.user?.id || ""}
            profileHref={isPcCassa ? pcProfileChooserHref : "/profile"}
          />;
  const main = (
      <main className={cn(
        "app-liquid-canvas relative w-full min-w-0 max-w-full overflow-x-hidden bg-transparent",
        edgeToEdgeMain ? "p-0" : "xl:px-10 xl:py-8",
        !edgeToEdgeMain && (hideMobileHeader ? "px-0 py-0" : "px-4 py-5 sm:px-6"),
        transparentMobileHeader && !hideMobileHeader && "pt-[calc(env(safe-area-inset-top)+72px)] xl:pt-8",
        currentRole === "DIPENDENTE" && (hideMobileHeader ? "pb-0 xl:pb-8" : "pb-28 xl:pb-8")
      )}>
        {!isFormerEmployee && !hideDesktopControls ? <div className={cn("hidden justify-end xl:flex", edgeToEdgeMain ? "absolute right-6 top-6 z-30" : "mb-5")}>
          {edgeToEdgeMain || isPcCassa ? desktopControls : <StaffHeader items={sidebarItems}>
            {desktopControls}
          </StaffHeader>}
        </div> : null}
        <div className="sr-only">
          <h1>{title}</h1>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        <div className="flex-1">
          {children}
        </div>
        <footer className={cn("mt-16 border-t border-black/5 dark:border-white/5 pt-6 pb-2 flex flex-col sm:flex-row items-center justify-between gap-2 text-[10px] text-black/35 dark:text-white/35", edgeToEdgeMain && "hidden")}>
          <span suppressHydrationWarning>© {new Date().getFullYear()} Paradise Beauty. Tutti i diritti riservati.</span>
          <span className="font-medium">Staff Hub v{pkg.version}</span>
        </footer>
      </main>
  );
 
  const mobileNav = null;

  return (
    <SidebarFrame
      aside={aside}
      main={<><ThemeRestorer />{isPcCassa && !remoteController ? receptionOperator ? <AppointmentReceptionSessionGuard expiresAt={receptionOperator.expiresAt} redirectTo={pcProfileChooserHref} /> : <AppointmentIdleSessionGuard redirectTo={pcProfileChooserHref} /> : null}{main}<RemoteControlBridge pcMode={isPcCassa && !remoteController} />{!isFormerEmployee ? <NotificationWatcher userId={session?.user?.id ?? "PC_CASSA"} /> : null}{!hideAdminAssistant && !isPcCassa && !isFormerEmployee && ["ZERO", "SUPER_ADMIN", "ADMIN"].includes(currentRole) ? <AdminAssistant /> : null}</>}
      mobileNav={mobileNav}
      style={{
        ...brandingCss(branding),
        "--sidebar-text": branding.sidebar_text_color || (getContrastYIQ(branding.sidebar_color || "#FFFFFF") === "dark" ? "#1F1F1F" : "#FFFFFF"),
        "--sidebar-icon": branding.sidebar_icon_color || (getContrastYIQ(branding.sidebar_color || "#FFFFFF") === "dark" ? "#1F1F1F" : "#FFFFFF"),
        "--dark-sidebar-text": branding.dark_sidebar_text_color || (getContrastYIQ(branding.dark_sidebar_color || "#1B1A1F") === "dark" ? "#1F1F1F" : "#FFFFFF"),
        "--dark-sidebar-icon": branding.dark_sidebar_icon_color || (getContrastYIQ(branding.dark_sidebar_color || "#1B1A1F") === "dark" ? "#1F1F1F" : "#FFFFFF"),
        ...(compactDarkSidebar ? {
          "--user-sidebar-color": "#211E20",
          "--sidebar-gradient-from": "#292528",
          "--sidebar-gradient-mid": "#1D1A1C",
          "--sidebar-gradient-to": "#111011",
          "--sidebar-text": "#FFFFFF",
          "--sidebar-icon": "#FFFFFF",
          "--sidebar-active-bg": "rgba(255,255,255,0.14)",
          "--sidebar-active-text": "#FFFFFF",
          "--sidebar-active-icon": "#F49BC4",
        } : {}),
      } as React.CSSProperties}
      transparentMain={transparentMain}
      forceCollapsed={isPcCassa || compactDarkSidebar}
      hideDesktopSidebar={hideDesktopSidebar}
      directionSidebar
    />
  );
}
