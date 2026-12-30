import test from "node:test";
import assert from "node:assert/strict";
import { appointmentSidebar } from "../lib/appointment-sidebar";

test("office and arrival-only profiles keep only the agenda on either entry route", () => {
  for (const href of ["/appointments", "/appointments/repubblica"]) {
    const links = [href, "/service-forms", "/appointments/repubblica/magazzino", "/dashboard", "/report-salone"].map(href => ({ href }));
    assert.deepEqual(appointmentSidebar(links, true), [{ href }]);
  }
});

test("salon menu only retains already authorized operational links", () => {
  const links = ["/dashboard", "/appointments", "/tasks", "/service-forms", "/tables"].map(href => ({ href }));
  assert.deepEqual(appointmentSidebar(links, false), [links[0], links[1], links[3]]);
  assert.deepEqual(appointmentSidebar([], false), []);
});
