import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { assertSameOrigin } from "@/lib/origin";
import {
  getMaintenanceModeView,
  setMaintenanceMode,
} from "@/server/maintenance-mode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

type AdminUser = {
  id: string;
  role?: string | null;
  isActive?: boolean;
  [key: string]: unknown;
};

/**
 * Returnerer 401/403 og brukeren når tilgangen er avvist. Autorisasjonen
 * gjøres på nytt mot databasen via getCurrentUser – proxyens ADMIN-unntak er
 * bare en døråpner, ikke en tillatelse.
 */
async function requireAdmin(): Promise<
  { ok: true; user: AdminUser } | { ok: false; response: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user?.isActive) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "unauthenticated" },
        { status: 401, headers: NO_STORE },
      ),
    };
  }
  if (user.role !== "ADMIN") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "forbidden" },
        { status: 403, headers: NO_STORE },
      ),
    };
  }
  return { ok: true, user: user as AdminUser };
}

/** Status for vedlikeholdsmodus (ADMIN). */
export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const result = await getMaintenanceModeView(auth.user as never);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.reason },
        { status: result.reason === "forbidden" ? 403 : 400, headers: NO_STORE },
      );
    }
    return NextResponse.json(
      { ok: true, ...result.data },
      { headers: NO_STORE },
    );
  } catch {
    return NextResponse.json(
      { error: "server-error" },
      { status: 500, headers: NO_STORE },
    );
  }
}

async function updateMaintenance(request: Request) {
  if (!assertSameOrigin(request)) {
    return NextResponse.json(
      { error: "invalid-origin" },
      { status: 403, headers: NO_STORE },
    );
  }

  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "invalid-json" },
      { status: 400, headers: NO_STORE },
    );
  }

  try {
    const result = await setMaintenanceMode(auth.user as never, body);
    if (!result.ok) {
      if (result.reason === "forbidden") {
        return NextResponse.json(
          { error: "forbidden" },
          { status: 403, headers: NO_STORE },
        );
      }
      if (result.reason === "invalid") {
        return NextResponse.json(
          { error: "invalid", details: result.details },
          { status: 400, headers: NO_STORE },
        );
      }
      return NextResponse.json(
        { error: result.reason },
        { status: 400, headers: NO_STORE },
      );
    }
    return NextResponse.json(
      { ok: true, ...result.data },
      { headers: NO_STORE },
    );
  } catch {
    return NextResponse.json(
      { error: "server-error" },
      { status: 500, headers: NO_STORE },
    );
  }
}

/** Oppdaterer vedlikeholdsinnstillingen (ADMIN, same-origin). */
export async function PUT(request: Request) {
  return updateMaintenance(request);
}

/** Alias for klienter som bruker POST for oppdatering. */
export async function POST(request: Request) {
  return updateMaintenance(request);
}
