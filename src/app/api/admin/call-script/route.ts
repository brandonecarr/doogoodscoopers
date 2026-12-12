import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getCallScript, saveCallScript, resetCallScript, loadCallLead, isCallLeadRoute } from "@/lib/call-script";

export const dynamic = "force-dynamic";

// GET  → the call script. With ?type=<lead route>&id=<lead id> it also returns that
//        lead's details for the tokens and the quote calculator (lead: null if unknown).
// PUT  → save the sections ({ steps }).
// DELETE → back to the starter script.
export async function GET(request: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const url = new URL(request.url);
  const type = url.searchParams.get("type") || "";
  const id = url.searchParams.get("id") || "";
  const [script, lead] = await Promise.all([
    getCallScript(),
    type && id && isCallLeadRoute(type) ? loadCallLead(type, id) : Promise.resolve(null),
  ]);
  return NextResponse.json({ ...script, lead });
}

export async function PUT(request: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!body || !Array.isArray(body.steps)) return NextResponse.json({ error: "steps is required" }, { status: 400 });
  const steps = await saveCallScript(body.steps);
  return NextResponse.json({ success: true, steps, custom: true });
}

export async function DELETE() {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await resetCallScript();
  const script = await getCallScript();
  return NextResponse.json({ success: true, ...script });
}
