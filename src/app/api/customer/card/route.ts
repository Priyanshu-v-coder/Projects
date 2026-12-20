import { NextResponse } from "next/server";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { getCustomerCardView } from "@/server/services/customer-service";
import { LoyaltyError } from "@/server/services/loyalty-engine";

export async function GET(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "customer");
    const view = await getCustomerCardView(session.userId, session.businessId);
    return NextResponse.json(view, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, private",
      },
    });
  } catch (err) {
    if (err instanceof LoyaltyError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return authErrorResponse(err);
  }
}
