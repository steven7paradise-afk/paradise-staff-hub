import bcrypt from "bcryptjs";
import { cache } from "react";
import NextAuth, { type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { pinLookup } from "@/lib/pin";
import { prisma } from "@/lib/prisma";
import { canAccess, getEffectivePermissionSet, type Role } from "@/lib/roles";
import { canAccessSalonShiftModules, isShiftProtectedPath } from "@/lib/salon-shift-access";
import { appointmentsPcCookieName, checkPCAuthorization } from "@/lib/appointments-pc-auth";
import { FORMER_EMPLOYEE_STATUS, hasFormerEmployeeDocumentAccess, isFormerEmployeeAllowedPath } from "@/lib/former-employee";
import { isPcCassaAllowedPath } from "@/lib/pc-cassa-access";
import { isRepubblicaReceptionist, isReceptionArrivalAgendaPath } from "@/lib/appointment-arrival-access";

function isPublicOperationalRequest(pathname: string, method: string) {
  if (pathname === "/api/integrations/salon-audio" && method === "POST") return true; // Signed locally by the Sonos relay.
  if (pathname === "/my-staff.webmanifest" && method === "GET") return true;
  // These routes enforce their own HMAC / PC-token authentication, without login redirects.
  if (pathname === "/api/webhooks/cowlendar" && method === "POST") return true;
  if (pathname === "/api/webhooks/shopify/payments" && method === "POST") return true;
  if (pathname === "/api/appointments/events" && method === "GET") return true;
  if (pathname === "/my-staff/link") return true;
  if (pathname === "/my-staff" || pathname === "/my-staff/") return true;
  if (pathname === "/primo-accesso" || pathname === "/reimposta-password" || pathname === "/.well-known/apple-app-site-association") return true;
  if (pathname === "/login" || pathname === "/login/") return true;
  if (pathname.startsWith("/api/auth/")) return true;
  if (pathname.startsWith("/api/mobile/")) return true;
  if (pathname === "/api/health") return true;
  if (pathname === "/appointments/register" || pathname.startsWith("/appointments/register/")) return true;
  if (pathname === "/tablet-clock" || pathname.startsWith("/tablet-clock/")) return true;
  if (pathname === "/api/devices/activate") return true;
  if (["/api/attendance/clock", "/api/attendance/identify", "/api/attendance/status", "/api/tablet-requests"].includes(pathname)) return true;
  if (pathname.startsWith("/api/passkeys/auth/")) return true;
  if (pathname === "/api/settings/tablet" && method === "GET") return true;
  if ([
    "/api/client-control/analytics",
    "/api/client-control/note-suggestions",
    "/api/client-control/polish-note",
    "/api/client-control/tablet-submit",
  ].includes(pathname)) return true;
  if (pathname === "/api/appointments/pc/register") return true;
  if (pathname === "/api/appointments/bot" || pathname === "/api/attendance/close-open-shifts") return true;
  return false;
}

export const authConfig = {
  // Coolify terminates HTTPS before forwarding requests to the container.
  // Trust its forwarded host/protocol so Auth.js builds public callback URLs.
  trustHost: true,
  session: {
    strategy: "jwt",
    maxAge: 60 * 60 * 24 * 180,
    updateAge: 60 * 60 * 24,
  },
  jwt: {
    maxAge: 60 * 60 * 24 * 180,
  },
  cookies: {
    sessionToken: {
      name: `${process.env.NODE_ENV === "production" ? "__Secure-" : ""}authjs.session-token`,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: process.env.NODE_ENV === "production",
        maxAge: 60 * 60 * 24 * 180,
      },
    },
  },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: {
        pin: { label: "PIN", type: "password" },
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const submitted = credentials as Record<string, unknown>;
        if (submitted.passkeyToken) return null;
        const pin = String(credentials?.pin ?? "").trim();
        if (pin) {
          if (!/^\d{4,6}$/.test(pin)) return null;
          const user = await prisma.user.findUnique({ where: { pin_lookup: pinLookup(pin) } });
          if (!user?.active || !user.pin_hash || user.password_hash.startsWith("invite:")) return null;
          if (user.employee_status === FORMER_EMPLOYEE_STATUS && !hasFormerEmployeeDocumentAccess(user.workforce_data, user.last_edited_at)) return null;
          if (!await bcrypt.compare(pin, user.pin_hash)) return null;
          return { id: user.id, name: user.name, email: user.email, role: user.role, sedeId: user.sede_id, mansione: user.mansione };
        }

        const email = String(credentials?.email ?? "").trim().toLowerCase();
        const password = String(credentials?.password ?? "");
        if (!email || !password) return null;

        const user = await prisma.user.findUnique({ where: { email } });
        if (!user?.active) return null;
        if (user.employee_status === FORMER_EMPLOYEE_STATUS && !hasFormerEmployeeDocumentAccess(user.workforce_data, user.last_edited_at)) return null;

        const valid = await bcrypt.compare(password, user.password_hash);
        if (!valid) return null;

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          sedeId: user.sede_id,
          mansione: user.mansione,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.sub = user.id;
        token.name = user.name;
        token.email = user.email;
        token.role = (user as { role: Role }).role;
        token.sedeId = (user as { sedeId?: string }).sedeId;
        token.mansione = (user as { mansione?: string }).mansione;
      } else if (token.sub) {
        const dbUser = await prisma.user.findUnique({
          where: { id: token.sub },
          select: { name: true, email: true, role: true, sede_id: true, mansione: true, active: true, employee_status: true, workforce_data: true, last_edited_at: true },
        }).catch(() => null);

        if (!dbUser?.active || dbUser.employee_status === FORMER_EMPLOYEE_STATUS) return null;
        token.name = dbUser.name;
        token.email = dbUser.email;
        token.role = dbUser.role as Role;
        token.sedeId = dbUser.sede_id ?? undefined;
        token.mansione = dbUser.mansione ?? undefined;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.sub ?? "";
        session.user.name = token.name ?? "";
        session.user.email = token.email ?? "";
        session.user.role = token.role as Role;
        session.user.sedeId = token.sedeId as string | undefined;
        (session.user as any).mansione = token.mansione as string | undefined;
      }
      return session;
    },
    async authorized({ auth, request }) {
      const pathname = request.nextUrl.pathname;
      if (request.headers.get("host") === "my.staff-paradise.tech" && pathname === "/") return true;
      if (isPublicOperationalRequest(pathname, request.method)) return true;

      // An administrator may open the remote-control console from the cashier
      // browser itself to reconnect that physical device. The PC cookie must not
      // hide the administrator session for this one protected page.
      const isAdminRemoteAccess =
        (pathname === "/remote" || pathname.startsWith("/remote/")) &&
        Boolean(auth?.user?.id) &&
        ["ZERO", "SUPER_ADMIN", "ADMIN"].includes(auth?.user?.role ?? "");
      if (isAdminRemoteAccess) return true;

      // A full administrator login from an authorized cashier PC is a real
      // authenticated session and must use the administrator permission set.
      const isAdministratorSession =
        Boolean(auth?.user?.id) &&
        ["ZERO", "SUPER_ADMIN", "ADMIN"].includes(auth?.user?.role ?? "");

      // Strict lockdown for Cashier PCs with the operational APIs needed after profile selection.
      const pcToken = request.cookies.get(appointmentsPcCookieName)?.value;
      const pcAuth = pcToken ? await checkPCAuthorization(pcToken).catch(() => null) : null;
      if (pcAuth && !isAdministratorSession) {
        return isPcCassaAllowedPath(pathname);
      }
      
      if (!auth?.user?.id) return false;

      try {
        const dbUser = await prisma.user.findUnique({
          where: { id: auth.user.id },
          select: {
            id: true,
            role: true,
            mansione: true,
            active: true,
            employee_status: true,
            workforce_data: true,
            last_edited_at: true,
            location: { select: { name: true, active: true } },
          }
        });

        if (!dbUser?.active) return false;
        if (dbUser.employee_status === FORMER_EMPLOYEE_STATUS) {
          if (!hasFormerEmployeeDocumentAccess(dbUser.workforce_data, dbUser.last_edited_at)) {
            return Response.redirect(new URL("/login?documentAccessExpired=1", request.nextUrl));
          }
          if (isFormerEmployeeAllowedPath(pathname)) return true;
          return Response.redirect(new URL("/documents", request.nextUrl));
        }
        const outsideShift = isShiftProtectedPath(pathname) && !(await canAccessSalonShiftModules(dbUser));
        if (outsideShift && !(isRepubblicaReceptionist(dbUser) && isReceptionArrivalAgendaPath(pathname, request.method))) return false;
        const permissions = await getEffectivePermissionSet(prisma, dbUser);
        if (outsideShift && !canAccess("/appointments", dbUser.role, dbUser.mansione || undefined, permissions)) return false;

        return canAccess(
          pathname, 
          dbUser.role as Role, 
          dbUser.mansione || undefined,
          permissions
        );
      } catch (err) {
        console.error("Auth dynamic check error:", err);
        // Sensitive salon modules fail closed: a database/attendance error must
        // never restore access to appointments or service forms outside a shift.
        if (isShiftProtectedPath(pathname)) return false;
        return canAccess(
          pathname, 
          auth?.user?.role as Role | undefined, 
          (auth?.user as any)?.mansione
        );
      }
    },
  },
} satisfies NextAuthConfig;

export const { handlers, auth, signIn, signOut } = NextAuth(authConfig);

// Reuse the session within one server render. Each request still validates it.
export const getRenderSession = cache(() => auth());
