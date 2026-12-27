import { randomInt } from "node:crypto";
import { activationVerifier, inviteEmployee } from "@/lib/staff-activation";
import { buildPublicAppUrl } from "@/lib/app-url";
import { DepartmentKey } from "@/lib/mcp/schemas";
import { withProfessionalLevel } from "@/lib/professional-level";
import type { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { UserRole } from "@prisma/client";
import { auth } from "@/lib/auth";
import { emailTemplates, sendStaffInvite } from "@/lib/email";
import { createNotifications } from "@/lib/notifications";
import { isPinAlreadyAssigned, pinLookup, pinPrefixLookup } from "@/lib/pin";
import { formatPersonName } from "@/lib/person-name";
import { prisma } from "@/lib/prisma";

const managementRoles = new Set(["ZERO", "SUPER_ADMIN", "ADMIN"]);
const creatableRolesByActor: Record<string, Set<UserRole>> = {
  ZERO: new Set(["SUPER_ADMIN", "ADMIN", "RESPONSABILE", "MAGAZZINO", "DIPENDENTE"]),
  SUPER_ADMIN: new Set(["ADMIN", "RESPONSABILE", "MAGAZZINO", "DIPENDENTE"]),
  ADMIN: new Set(["RESPONSABILE", "MAGAZZINO", "DIPENDENTE"]),
};

function apiError(message: string, status = 500) {
  return NextResponse.json({ error: message }, { status });
}

function readableCreateError(error: unknown) {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: string }).code;
    const target = Array.isArray((error as { meta?: { target?: unknown } }).meta?.target)
      ? ((error as { meta?: { target?: string[] } }).meta?.target ?? []).join(", ")
      : "";

    if (code === "P2002") {
      if (target.includes("email")) return "Questa email e gia assegnata a un altro collaboratore.";
      if (target.includes("pin_lookup")) return "Questo PIN e gia assegnato a un altro collaboratore.";
      return "Esiste gia un collaboratore con questi dati.";
    }
  }

  return error instanceof Error ? error.message : "Errore durante la creazione del collaboratore.";
}

async function uniquePin() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const pin = String(randomInt(100000, 1000000));
    if (!(await isPinAlreadyAssigned(pin))) return pin;
  }
  throw new Error("Impossibile generare un PIN unico.");
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id || !managementRoles.has(session.user.role)) {
      return apiError("Non autorizzato", 403);
    }

    const data = await request.json().catch(() => null);
    if (!data || typeof data !== "object") {
      return apiError("Dati collaboratore non validi.", 400);
    }

    const email = String(data.email ?? "").trim().toLowerCase();
    const name = formatPersonName(String(data.name ?? ""));
    if (!activationVerifier()) return apiError("Configurazione primo accesso mancante. Contatta la direzione.", 503);
    const providedPin = String(data.pin ?? "");
    const invite = inviteEmployee(email);
    const pin = providedPin || await uniquePin();
    const role = String(data.role ?? "DIPENDENTE") as UserRole;
    const birthDate = data.birthDate ? new Date(String(data.birthDate)) : null;
    const contractStart = data.contractStart ? new Date(String(data.contractStart)) : null;
    const contractEnd = data.contractEnd ? new Date(String(data.contractEnd)) : null;
    const whatsappPhone = data.whatsappPhone ? String(data.whatsappPhone).trim() : null;
    const mansione = data.mansione ? String(data.mansione).trim() : null;

    const department = DepartmentKey.safeParse(data.department_key);
    if (!department.success) return apiError("Seleziona il reparto del lavoratore.", 400);
    if (!mansione) return apiError("Seleziona o scrivi la mansione del lavoratore.", 400);
    if (mansione.length > 100) return apiError("La mansione supera 100 caratteri: usa una descrizione più breve.", 400);
    if (data.mcp_excluded !== undefined && typeof data.mcp_excluded !== "boolean") return apiError("Scelta di condivisione MCP non valida.", 400);
    if (!name || !email || !/^\d{4,6}$/.test(pin)) {
      return apiError("Nome, email e PIN da 4 a 6 numeri sono obbligatori.", 400);
    }
    if (!Object.values(UserRole).includes(role)) {
      return apiError("Ruolo non valido.", 400);
    }
    if (!creatableRolesByActor[session.user.role]?.has(role)) {
      return apiError("Non hai i permessi per assegnare questo ruolo. Scegli un ruolo operativo consentito.", 403);
    }
    if (await isPinAlreadyAssigned(pin)) {
      return apiError("Questo PIN e gia assegnato a un altro lavoratore. Inserisci un codice unico.", 409);
    }

    let workforceData;
    try {
      workforceData = withProfessionalLevel(data.workforceData && typeof data.workforceData === "object" && !Array.isArray(data.workforceData)
          ? data.workforceData
          : (data.contractType || data.contractRenewalStatus
              ? {
                  contractType: data.contractType ? String(data.contractType).trim() : "",
                  contractRenewalStatus: data.contractRenewalStatus ? String(data.contractRenewalStatus) : "DA_VALUTARE",
                }
              : undefined), data.professionalLevel);
    } catch (error) {
      return apiError(error instanceof Error ? error.message : "Livello professionale non valido.", 400);
    }

    const user = await prisma.user.create({
      data: {
        name,
        email,
        password_hash: invite.digest,
        must_change_password: true,
        pin_hash: await bcrypt.hash(pin, 12),
        pin_lookup: pinLookup(pin),
        pin_prefix_lookup: pinPrefixLookup(pin),
        role,
        sede_id: data.sedeId ? String(data.sedeId) : null,
        birth_date: birthDate,
        fiscal_code: data.fiscalCode ? String(data.fiscalCode).trim().toUpperCase() : null,
        contract_start: contractStart,
        contract_end: contractEnd,
        photo_url: data.photoUrl ? String(data.photoUrl).trim() : null,
        whatsapp_phone: whatsappPhone,
        mansione,
        department_key: department.data,
        mcp_excluded: data.mcp_excluded === true,
        employee_status: data.employeeStatus ? String(data.employeeStatus) : "Attivo",
        google_calendar_id: data.googleCalendarId ? String(data.googleCalendarId).trim() : null,
        google_calendar_sync: data.googleCalendarSync !== undefined ? Boolean(data.googleCalendarSync) : false,
        active: data.active !== false,
        iban: data.iban ? String(data.iban).trim().toUpperCase() : null,
        manager_id: data.managerId ? String(data.managerId) : null,
        access_list: data.accessList !== undefined ? data.accessList : undefined,
        hr_notes: data.hrNotes ? String(data.hrNotes) : null,
        workforce_data: workforceData as Prisma.InputJsonValue,
        contract_history: data.contractHistory !== undefined ? data.contractHistory : undefined,
        last_edited_by_id: session.user.id,
        last_edited_at: new Date(),
      },
    });

    const activationUrl = buildPublicAppUrl("/primo-accesso#" + invite.token);
    let emailStatus: Awaited<ReturnType<typeof sendStaffInvite>> | { skipped: true; reason: string };
    try {
      emailStatus = await sendStaffInvite({ to: email, ...emailTemplates.accountCreated(name, email, activationUrl, pin) });
    } catch (error) {
      emailStatus = { skipped: true, reason: error instanceof Error ? error.message : "Email non inviata" };
    }

    let notificationStatus: { sent: boolean; reason?: string } = { sent: true };
    try {
      await createNotifications([
        {
          user_id: user.id,
          title: "Account Paradise attivato",
          message: "Il tuo profilo staff è stato creato. Apri il profilo per controllare i tuoi dati.",
          type: "STAFF_ACCOUNT_CREATED",
          action_url: "/profile",
          read: false,
        },
        {
          user_id: session.user.id,
          title: "Nuovo dipendente creato",
          message: `${name} è stato aggiunto correttamente allo staff.`,
          type: "STAFF_CREATED",
          action_url: `/staff?employee=${encodeURIComponent(user.id)}`,
          read: false,
        },
      ]);
    } catch (error) {
      notificationStatus = {
        sent: false,
        reason: error instanceof Error ? error.message : "Notifica interna non inviata",
      };
    }

    return NextResponse.json({
      ...user,
      password_hash: undefined,
      pin_hash: undefined,
      pinConfigured: true,
      generatedCredentials: true,
      pin_lookup: undefined,
      pin_prefix_lookup: undefined,
      ...(emailStatus.skipped ? { activationUrl, generatedPin: providedPin ? undefined : pin } : {}),
      emailStatus,
      notificationStatus,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Employee create error:", error);
    return apiError(readableCreateError(error), 500);
  }
}
