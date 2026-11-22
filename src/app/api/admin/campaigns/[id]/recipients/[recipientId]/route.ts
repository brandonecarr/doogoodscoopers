import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { loadSendWindow, clampStepToSendWindow } from "@/lib/send-window";

// PATCH → stop, restart, or start-now a single campaign recipient.
//   action "stop"    → STOPPED, no further sends. Keeps nextSendAt intact (the
//                      cron ignores non-ACTIVE rows) so a later restart can
//                      resume on the ORIGINAL schedule. The drip cron won't
//                      re-enroll them, since enrollment excludes leads that
//                      already have a recipient row.
//   action "restart" → put them back in the flow on their original schedule:
//                      DRIP → ACTIVE keeping the preserved nextSendAt (if that
//                      time already passed while stopped, it goes out on the next
//                      tick; it never fires early); BLAST → PENDING, re-queued.
//   action "start_now" → DRIP only: skip the wait on the pending step. Its send
//                      time becomes now, so the drip cron (every minute) sends it
//                      on its next run and the FOLLOWING step's delay counts from
//                      that actual send. Texting hours still apply: a text started
//                      outside them goes out when the window next opens.
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; recipientId: string }> }
) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id, recipientId } = await params;
  const body = await request.json().catch(() => ({}));
  const action = body?.action === "restart" ? "restart" : body?.action === "start_now" ? "start_now" : "stop";

  const [recipient, campaign] = await Promise.all([
    prisma.campaignRecipient.findFirst({ where: { id: recipientId, campaignId: id }, select: { id: true, nextSendAt: true, status: true, currentStep: true } }),
    prisma.campaign.findUnique({ where: { id }, select: { type: true, active: true, status: true } }),
  ]);
  if (!recipient || !campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (action === "start_now") {
    if (campaign.type !== "DRIP") return NextResponse.json({ error: "Only drip campaigns have a schedule to skip." }, { status: 409 });
    if (!campaign.active || campaign.status === "DRAFT") return NextResponse.json({ error: "This campaign is paused. Resume it first, then start the contact." }, { status: 409 });
    if (recipient.status !== "ACTIVE") return NextResponse.json({ error: "This contact isn't waiting on a message." }, { status: 409 });
    const steps = await prisma.campaignStep.findMany({ where: { campaignId: id }, orderBy: { stepOrder: "asc" }, select: { channel: true } });
    const step = steps[recipient.currentStep];
    if (!step) return NextResponse.json({ error: "This contact has no message left to send." }, { status: 409 });

    const now = new Date();
    // Emails go immediately; a text outside texting hours lands at the next open.
    const sendAt = clampStepToSendWindow(now, step, await loadSendWindow());
    const updated = await prisma.campaignRecipient.update({ where: { id: recipientId }, data: { nextSendAt: sendAt } });
    return NextResponse.json({
      success: true,
      recipient: updated,
      sendAt: sendAt.toISOString(),
      heldForTextingHours: sendAt.getTime() - now.getTime() > 60_000,
      channel: step.channel === "email" ? "email" : "text",
    });
  }

  const data =
    action === "restart"
      ? campaign.type === "DRIP"
        ? // Resume on the schedule preserved at stop time. Fall back to now only
          // if none survived (e.g. stopped before this behavior existed).
          { status: "ACTIVE", error: null, nextSendAt: recipient.nextSendAt ?? new Date() }
        : { status: "PENDING", error: null, nextSendAt: null }
      : // Stop but PRESERVE nextSendAt so restart resumes on the original time.
        { status: "STOPPED", error: "manually stopped" };

  const updated = await prisma.campaignRecipient.update({ where: { id: recipientId }, data });
  return NextResponse.json({ success: true, recipient: updated });
}
