import { DepartmentKey } from "@/lib/mcp/schemas";
import { withProfessionalLevel } from "@/lib/professional-level";
import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { Prisma, UserRole } from "@prisma/client";
import { auth } from "@/lib/auth";
import { isPinAlreadyAssigned, pinLookup, pinPrefixLookup } from "@/lib/pin";
import { formatPersonName } from "@/lib/person-name";
import { prisma } from "@/lib/prisma";
import { asRecord, FORMER_EMPLOYEE_STATUS, resolveEmployeeActive } from "@/lib/former-employee";

const managementRoles = new Set(["ZERO", "SUPER_ADMIN", "ADMIN"]);

function apiError(message: string, status = 500) {
  return NextResponse.json({ error: message }, { status });
}

function readableEmployeeError(error: unknown) {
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
    if (code === "P2028" || code === "P2024") {
      return "Il database ha impiegato troppo tempo. Riprova il salvataggio tra pochi secondi.";
    }
  }

  return error instanceof Error ? error.message : "Errore durante il salvataggio del collaboratore.";
}

function todayUtcStart() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user?.id || !managementRoles.has(session.user.role)) {
      return apiError("Non autorizzato", 403);
    }

    const { id } = await context.params;
    const data = await request.json().catch(() => null);
    if (!data || typeof data !== "object") {
      return apiError("Dati collaboratore non validi.", 400);
    }

    const pin = data.pin ? String(data.pin) : "";
    const password = data.password ? String(data.password) : "";
    const requestedRole = data.role !== undefined ? String(data.role) as UserRole : undefined;
    const birthDate = data.birthDate ? new Date(String(data.birthDate)) : null;
    const contractStart = data.contractStart ? new Date(String(data.contractStart)) : null;
    const contractEnd = data.contractEnd ? new Date(String(data.contractEnd)) : null;

    if (pin && !/^\d{4,6}$/.test(pin)) {
      return apiError("Il PIN deve avere da 4 a 6 numeri.", 400);
    }
    if (password && password.length < 8) {
      return apiError("La password deve avere almeno 8 caratteri.", 400);
    }
    if (requestedRole !== undefined && !Object.values(UserRole).includes(requestedRole)) {
      return apiError("Ruolo non valido.", 400);
    }
    if (pin && await isPinAlreadyAssigned(pin, id)) {
      return apiError("Questo PIN e gia assegnato a un altro lavoratore. Inserisci un codice unico.", 409);
    }

    const current = await prisma.user.findUnique({ where: { id } });
    if (!current) {
      return apiError("Utente non trovato.", 404);
    }
    if (current.role === "ZERO" || requestedRole === "ZERO") {
      return apiError("Il ruolo Zero non è modificabile da questo endpoint.", 403);
    }
    if (requestedRole !== undefined && requestedRole !== current.role && session.user.role !== "ZERO") {
      return apiError("Solo Zero può modificare i ruoli di sistema.", 403);
    }
    const department = DepartmentKey.safeParse(data.department_key === undefined ? current.department_key : data.department_key);
    const job = data.mansione === undefined ? current.mansione?.trim() : String(data.mansione ?? "").trim();
    if (!department.success) return apiError("Seleziona il reparto del lavoratore.", 400);
    if (!job) return apiError("Seleziona o scrivi la mansione del lavoratore.", 400);
    if (job.length > 100) return apiError("La mansione supera 100 caratteri: usa una descrizione più breve.", 400);
    if (data.mcp_excluded !== undefined && typeof data.mcp_excluded !== "boolean") return apiError("Scelta di condivisione MCP non valida.", 400);
    const role = requestedRole ?? current.role;
    const currentWorkforceData = asRecord(current.workforce_data);
    const requestedEmployeeStatus = data.employeeStatus !== undefined ? String(data.employeeStatus) : current.employee_status;
    const becomingFormerEmployee = requestedEmployeeStatus === FORMER_EMPLOYEE_STATUS && current.employee_status !== FORMER_EMPLOYEE_STATUS;
    const leavingFormerEmployee = requestedEmployeeStatus !== FORMER_EMPLOYEE_STATUS && current.employee_status === FORMER_EMPLOYEE_STATUS;
    let nextWorkforceData = data.workforceData !== undefined
      ? { ...currentWorkforceData, ...asRecord(data.workforceData) }
      : { ...currentWorkforceData };
    try {
      nextWorkforceData = withProfessionalLevel(nextWorkforceData, data.professionalLevel);
    } catch (error) {
      return apiError(error instanceof Error ? error.message : "Livello professionale non valido.", 400);
    }
    if (data.contractType !== undefined) nextWorkforceData.contractType = String(data.contractType ?? "").trim();
    if (data.contractRenewalStatus !== undefined) nextWorkforceData.contractRenewalStatus = String(data.contractRenewalStatus ?? "DA_VALUTARE");
    if (becomingFormerEmployee) {
      const since = new Date();
      nextWorkforceData.exEmployeeSince = since.toISOString();
      nextWorkforceData.exDocumentAccessUntil = since.toISOString();
    } else if (leavingFormerEmployee) {
      delete nextWorkforceData.exEmployeeSince;
      delete nextWorkforceData.exDocumentAccessUntil;
    }

    const nextSedeId = data.sedeId !== undefined ? (data.sedeId ? String(data.sedeId) : null) : undefined;
    const baseUpdate = {
      name: formatPersonName(String(data.name ?? current.name)),
      email: String(data.email ?? current.email).trim().toLowerCase(),
      role,
      sede_id: nextSedeId,
      birth_date: birthDate,
      fiscal_code: data.fiscalCode !== undefined ? (data.fiscalCode ? String(data.fiscalCode).trim().toUpperCase() : null) : undefined,
      contract_start: contractStart,
      contract_end: contractEnd,
      photo_url: data.photoUrl !== undefined ? (data.photoUrl ? String(data.photoUrl).trim() : null) : undefined,
      whatsapp_phone: data.whatsappPhone !== undefined ? (data.whatsappPhone ? String(data.whatsappPhone).trim() : null) : undefined,
      mansione: job,
      department_key: department.data,
      mcp_excluded: data.mcp_excluded,
      iban: data.iban !== undefined ? (data.iban ? String(data.iban).trim().toUpperCase() : null) : undefined,
      active: resolveEmployeeActive(data.active, requestedEmployeeStatus, current.active),
      employee_status: data.employeeStatus !== undefined ? requestedEmployeeStatus : undefined,
      manager_id: data.managerId !== undefined ? (data.managerId ? String(data.managerId) : null) : undefined,
      access_list: requestedEmployeeStatus === FORMER_EMPLOYEE_STATUS ? [] : (data.accessList !== undefined ? data.accessList : undefined),
      hr_notes: data.hrNotes !== undefined ? (data.hrNotes ? String(data.hrNotes) : null) : undefined,
      workforce_data: nextWorkforceData as Prisma.InputJsonValue,
      google_calendar_id: data.googleCalendarId !== undefined ? (data.googleCalendarId ? String(data.googleCalendarId).trim() : null) : undefined,
      google_calendar_sync: data.googleCalendarSync !== undefined ? Boolean(data.googleCalendarSync) : undefined,
      contract_history: data.contractHistory !== undefined ? data.contractHistory : undefined,
      last_edited_by_id: session.user.id,
      last_edited_at: new Date(),
      ...(pin ? {
        pin_hash: await bcrypt.hash(pin, 12),
        pin_lookup: pinLookup(pin),
        pin_prefix_lookup: pinPrefixLookup(pin),
      } : {}),
      ...(password ? { password_hash: await bcrypt.hash(password, 12), must_change_password: true } : {}),
    };

    const user = await prisma.$transaction(async (tx) => {
      const updatedUser = await tx.user.update({
        where: { id },
        data: baseUpdate,
        include: {
          last_edited_by: {
            select: { id: true, name: true }
          }
        }
      });

      if (!baseUpdate.active || password) {
        // Revoke atomically after deactivation or a password reset. Keep documents.
        await tx.mobileSession.updateMany({
          where: { user_id: id, revoked_at: null },
          data: { revoked_at: new Date() },
        });
      }

      if (nextSedeId && nextSedeId !== current.sede_id) {
        const futureEntries = await tx.scheduleEntry.findMany({
          where: {
            user_id: id,
            date: { gte: todayUtcStart() },
          },
          select: {
            id: true,
            category: {
              select: {
                name: true,
                code: true,
                color: true,
                text_color: true,
                start_time: true,
                end_time: true,
                editable_time: true,
                paid_hours: true,
                active: true,
              },
            },
          },
        });

        // I turni futuri condividono quasi sempre poche categorie. Prima il
        // codice eseguiva due query per ogni singolo giorno: con molti turni
        // la transazione superava facilmente il limite di 5 secondi.
        const sourceCategoryByCode = new Map(
          futureEntries.map((entry) => [entry.category.code, entry.category]),
        );
        const entryIdsByCode = new Map<string, string[]>();
        for (const entry of futureEntries) {
          const entryIds = entryIdsByCode.get(entry.category.code) ?? [];
          entryIds.push(entry.id);
          entryIdsByCode.set(entry.category.code, entryIds);
        }

        const targetCategoryIdByCode = new Map<string, string>();
        for (const sourceCategory of sourceCategoryByCode.values()) {
          const category = await tx.scheduleCategory.upsert({
            where: {
              code_location_id: {
                code: sourceCategory.code,
                location_id: nextSedeId,
              },
            },
            create: {
              name: sourceCategory.name,
              code: sourceCategory.code,
              location_id: nextSedeId,
              color: sourceCategory.color,
              text_color: sourceCategory.text_color,
              start_time: sourceCategory.start_time,
              end_time: sourceCategory.end_time,
              editable_time: sourceCategory.editable_time,
              paid_hours: sourceCategory.paid_hours,
              active: sourceCategory.active,
            },
            update: {},
          });
          targetCategoryIdByCode.set(sourceCategory.code, category.id);
        }

        for (const [code, entryIds] of entryIdsByCode) {
          const categoryId = targetCategoryIdByCode.get(code);
          if (!categoryId) continue;
          await tx.scheduleEntry.updateMany({
            where: { id: { in: entryIds } },
            data: {
              location_id: nextSedeId,
              category_id: categoryId,
            },
          });
        }

        await tx.scheduleWorkerOverride.deleteMany({ where: { user_id: id } });
      }

      return updatedUser;
    }, {
      // Margine per database remoto o momentaneamente sotto carico. Il lavoro
      // e comunque raggruppato per categoria, quindi normalmente termina in
      // poche query anche con molti mesi di turni programmati.
      maxWait: 5_000,
      timeout: 20_000,
    });

    return NextResponse.json({ ...user, password_hash: undefined, pin_hash: undefined, pinConfigured: Boolean(user.pin_hash) });
  } catch (error) {
    console.error("Employee update error:", error);
    return apiError(readableEmployeeError(error), 500);
  }
}
