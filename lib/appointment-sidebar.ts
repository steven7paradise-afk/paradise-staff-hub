const salonRoutes = new Set([
  "/dashboard", "/appointments", "/service-forms", "/appointments/repubblica/magazzino", "/report-salone",
]);

// Filter the authorized menu, never grant new routes from the agenda.
export function appointmentSidebar<T extends { href: string }>(items: T[], agendaOnly: boolean) {
  return items.filter(({ href }) => agendaOnly
    ? href === "/appointments" || href === "/appointments/repubblica"
    : salonRoutes.has(href));
}
