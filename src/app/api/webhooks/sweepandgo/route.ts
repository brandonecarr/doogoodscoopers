import { NextRequest, NextResponse, after } from "next/server";
import prisma from "@/lib/prisma";
import { sendAdminPush } from "@/lib/web-push";
import { syncContactToQuo } from "@/lib/quo";
import { linkInstagramConversion } from "@/lib/instagram-leads";
import { phoneVariants } from "@/lib/call-intel";
import { recordWebhookEvent } from "@/lib/sweepandgo-webhook-log";
import { findOutOfAreaMatch, withOutOfAreaLock } from "@/lib/out-of-area-dedupe";
import { applyJobWebhook } from "@/lib/tv-sweepandgo";
import { syncCustomersForEvent } from "@/lib/sweepandgo-customer-sync";
import { requestBillingRefresh } from "@/lib/sweepandgo-billing";
import { requestSubscriptionRefresh } from "@/lib/sweepandgo-subscriptions";
import { recordReengagement, isActiveCustomerByPhone } from "@/lib/lead-duplicates";
import { isOptedOut } from "@/lib/sms-optout";

// Room for a webhook-triggered customer sync (20s settle + ~2 API pages) after responding.
export const maxDuration = 60;

// Client events that can change who is an active customer. Each one triggers a customer
// mirror sync from the API (webhooks are unauthenticated, so they're only a trigger).
const CUSTOMER_SYNC_EVENTS = new Set([
  "client:client_onboarding_recurring",
  "client:client_onboarding_onetime",
  "client:subscription_created",
  "client:subscription_canceled",
  "client:subscription_paused",
  "client:subscription_unpaused",
  "client:changed_status",
]);

// Billing events: flag the invoice mirror for a refresh (run by the sync-billing-events
// cron at most hourly, since billing days fire dozens of these in a burst).
const BILLING_EVENTS = new Set([
  "client:invoice_finalized",
  "client:client_payment_accepted",
  "client:client_payment_declined",
  "commercial:invoice_finalized",
  "commercial:client_payment_accepted",
  "commercial:client_payment_declined",
]);

// Sweep&Go Webhook — receives quote and lead events
//
// SETUP INSTRUCTIONS:
// 1. Add your Vercel URL to env: NEXT_PUBLIC_APP_URL=https://your-app.vercel.app
// 2. Add a secret env var: SWEEPANDGO_WEBHOOK_SECRET=some-random-string
// 3. In Sweep&Go dashboard (or via API), generate an access token:
//    POST https://openapi.sweepandgo.com/api/token_generate/access_token
//    {
//      "organization_id": <your_org_id>,
//      "webhooks_url": "https://your-app.vercel.app/api/webhooks/sweepandgo",
//      "enabled_events": ["free:quote", "lead:in_service_area", "lead:out_of_service_area"],
//      "description": "DooGoodScoopers lead intake"
//    }
//
// Events handled:
//   free:quote              → creates QuoteLead
//   lead:in_service_area    → creates QuoteLead
//   lead:out_of_service_area → creates OutOfAreaLead (if all required fields present)
//
// Sweep&Go typical payload shape:
// {
//   "event": "free:quote",
//   "data": {
//     "name": "Jane Smith",
//     "first_name": "Jane",
//     "last_name": "Smith",
//     "email": "jane@example.com",
//     "phone": "6265551234",
//     "home_phone": "...",
//     "address": "123 Main St",
//     "city": "Rancho Cucamonga",
//     "state": "CA",
//     "zip_code": "91730",
//     ...any additional fields from the quote form
//   }
// }

const WEBHOOK_SECRET = process.env.SWEEPANDGO_WEBHOOK_SECRET;

function parseName(data: Record<string, unknown>) {
  // Try every common Sweep&Go / API field name variation
  const firstName =
    (data.first_name as string) ||
    (data.firstName as string) ||
    (data.fname as string) ||
    null;

  const lastName =
    (data.last_name as string) ||
    (data.lastName as string) ||
    (data.lname as string) ||
    null;

  const fullName =
    (data.name as string) ||
    (data.full_name as string) ||
    (data.fullName as string) ||
    (data.client_name as string) ||
    (data.contact_name as string) ||
    (data.customer_name as string) ||
    (firstName && lastName ? `${firstName} ${lastName}`.trim() : firstName || lastName || null);

  // If only fullName available, split it into first/last
  if (fullName && !firstName) {
    const parts = fullName.trim().split(/\s+/);
    return {
      firstName: parts[0] || null,
      lastName: parts.slice(1).join(" ") || null,
      fullName,
    };
  }
  return { firstName, lastName, fullName };
}

function extractPhone(data: Record<string, unknown>): string | null {
  return (
    (data.phone as string) ||
    (data.cell_phone as string) ||
    (data.cell_phone_number as string) || // Sweep&Go free:quote payload
    (data.cellPhone as string) ||
    (data.home_phone as string) ||
    (data.homePhone as string) ||
    (data.phone_number as string) ||
    (data.phoneNumber as string) ||
    (data.mobile as string) ||
    null
  );
}

function extractEmail(data: Record<string, unknown>): string | null {
  return (
    (data.email as string) ||
    (data.your_email_address as string) || // Sweep&Go free:quote payload
    (data.email_address as string) ||
    null
  );
}

export async function POST(request: NextRequest) {
  try {
    const url = new URL(request.url);
    const body = await request.json();

    // ── Auth ──────────────────────────────────────────────────────────────────
    // Sweep&Go does not document how it signs webhook deliveries, so gather every
    // place a shared secret/token could arrive, compare against WEBHOOK_SECRET,
    // and — for now — LOG the outcome instead of rejecting. This unblocks intake
    // and surfaces (in the Vercel function logs) exactly where SNG puts its token,
    // so we can flip back to strict rejection once we know the scheme.
    // We log only WHERE a candidate was found, never the secret value itself.
    const authHeaderRaw = request.headers.get("authorization") || "";
    const secretCandidates = [
      authHeaderRaw.replace(/^Bearer\s+/i, "").trim(),
      authHeaderRaw.trim(),
      url.searchParams.get("secret") || "",
      url.searchParams.get("token") || "",
      url.searchParams.get("access_token") || "",
      request.headers.get("x-sng-token") || "",
      request.headers.get("x-webhook-token") || "",
      request.headers.get("token") || "",
      (body?.access_token as string) || "",
      (body?.token as string) || "",
    ].filter(Boolean);

    const authLocations = {
      authorizationHeader: !!authHeaderRaw,
      querySecret: url.searchParams.has("secret"),
      queryToken: url.searchParams.has("token"),
      queryAccessToken: url.searchParams.has("access_token"),
      bodyAccessToken: body?.access_token != null,
      bodyToken: body?.token != null,
    };

    if (WEBHOOK_SECRET) {
      if (secretCandidates.includes(WEBHOOK_SECRET)) {
        console.log("[SweepAndGo] Webhook secret verified.");
      } else {
        console.warn(
          "[SweepAndGo] Secret NOT matched — processing anyway (temporary). Auth seen at:",
          JSON.stringify(authLocations)
        );
      }
    }

    // Sweep&Go wraps payload under `data`, but handle flat payloads too.
    // The event type may arrive as `event` or `type` (Sweep&Go uses `type`).
    const event: string = body.event || body.type || "";
    const data: Record<string, unknown> = body.data ?? body;

    // Log the full raw payload so we can see exactly what Sweep&Go sends
    console.log(`[SweepAndGo] Event: ${event}`, JSON.stringify(body, null, 2));

    // Record every delivery (all event types, including ones we ignore below) so we
    // can see what Sweep&Go sends and how fast before replacing any polling with it.
    await recordWebhookEvent({
      body,
      type: event,
      data,
      secretMatched: WEBHOOK_SECRET ? secretCandidates.includes(WEBHOOK_SECRET) : null,
      authSeen: authLocations,
    });

    // Job events keep the Office TV's route live (stop done/skipped/started) without polling.
    const sentAt = typeof body.created === "number" ? new Date(body.created * 1000) : null;
    await applyJobWebhook(event, data, sentAt);

    if (BILLING_EVENTS.has(event)) await requestBillingRefresh();
    // Subscription changes → refresh the subscriptions mirror (TV projection) once the burst settles.
    if (/^(client|commercial):subscription_/.test(event)) await requestSubscriptionRefresh();

    // Signups/cancellations reach the customer mirror (and archive converted leads, which
    // stops their drips) within ~30s instead of waiting for the daily sync.
    if (CUSTOMER_SYNC_EVENTS.has(event)) {
      const eventAt = sentAt ?? new Date();
      after(() => syncCustomersForEvent(eventAt).then(
        (r) => console.log(`[SweepAndGo] customer sync for ${event}:`, typeof r === "string" ? r : JSON.stringify(r)),
        (e) => console.error("[SweepAndGo] customer sync failed:", e),
      ));
    }

    const { firstName, lastName, fullName } = parseName(data);
    const phone = extractPhone(data);
    const email = extractEmail(data);
    const address = (data.address as string) || null;
    const city = (data.city as string) || null;
    const state = (data.state as string) || null;
    const zipCode =
      (data.zip_code as string) ||
      (data.zip as string) ||
      (data.postal_code as string) ||
      null;

    // ── Out of area ───────────────────────────────────────────────────────────
    if (event === "lead:out_of_service_area") {
      if (!firstName || !email || !phone || !zipCode) {
        console.warn("[SweepAndGo] Out-of-area lead missing required fields, skipping");
        return NextResponse.json({ success: true, skipped: true });
      }

      // Sweep&Go delivers each out-of-area quote ~4 times (our URL is registered more
      // than once). Only the first delivery for a person in 24h creates a row and pushes.
      const { lead, duplicate } = await withOutOfAreaLock({ email, phone }, async (tx) => {
        const existingId = await findOutOfAreaMatch(tx, { email, phone }, new Date(Date.now() - 24 * 3600 * 1000));
        if (existingId) return { lead: { id: existingId }, duplicate: true };
        const created = await tx.outOfAreaLead.create({
          data: {
            firstName,
            lastName: lastName || "",
            email,
            phone,
            zipCode,
          },
        });
        return { lead: created, duplicate: false };
      });

      if (duplicate) {
        console.log(`[SweepAndGo] Duplicate out-of-area delivery skipped (existing lead ${lead.id})`);
        return NextResponse.json({ success: true, lead_id: lead.id, type: "out_of_area", duplicate: true });
      }

      await sendAdminPush({
        title: "📍 New Out-of-Area Lead",
        body: `${fullName || phone} — ${zipCode}`,
        url: `/admin/out-of-area/${lead.id}`,
        tag: `ooa-lead-${lead.id}`,
      }).catch(console.error);

      console.log(`[SweepAndGo] Out-of-area lead created: ${lead.id}`);
      return NextResponse.json({ success: true, lead_id: lead.id, type: "out_of_area" });
    }

    // ── Ignore everything that isn't an explicit quote event ─────────────────
    // Only free:quote / lead:in_service_area create quote leads. An empty/unknown
    // event is NOT a quote (Sweep&Go fires job, payroll, notification, and client
    // events here too — those must never become leads). The API-poll cron
    // (/api/v2/cron/sync-sweepandgo) is the reliable source for quote leads.
    if (event !== "free:quote" && event !== "lead:in_service_area") {
      console.log(`[SweepAndGo] Ignoring event type: ${event || "(empty)"}`);
      return NextResponse.json({ success: true, ignored: true, event });
    }

    // ── Quote lead (free:quote or lead:in_service_area) ───────────────────────
    if (event === "free:quote" || event === "lead:in_service_area") {
      const displayName = fullName || firstName || "Unknown";

      // Pull any extra fields not already mapped
      const knownFields = [
        "event", "name", "full_name", "fullName", "first_name", "last_name",
        "firstName", "lastName", "fname", "lname",
        "email", "your_email_address", "email_address",
        "phone", "cell_phone", "cell_phone_number", "cellPhone",
        "home_phone", "homePhone", "phone_number", "phoneNumber", "mobile",
        "address", "city", "state", "zip_code", "zip", "postal_code",
        "number_of_dogs", "num_dogs", "dogs",
        "frequency", "clean_up_frequency", "service_frequency",
        "last_cleaned", "last_time_yard_was_thoroughly_cleaned",
        "marketing_allowed", "created_at",
        "notes", "message",
      ];
      const extraNotes: string[] = [];
      for (const [key, value] of Object.entries(data)) {
        if (!knownFields.includes(key) && value != null && value !== "") {
          extraNotes.push(`${key}: ${value}`);
        }
      }

      // Combine any form notes + extra fields into the notes field
      const formNotes =
        (data.notes as string) || (data.message as string) || null;
      const notes = [formNotes, ...extraNotes].filter(Boolean).join("\n") || null;

      const leadData = {
        firstName: firstName || "Unknown",
        lastName: lastName || null,
        email,
        phone: phone || "",
        address: address || null,
        city: city || null,
        zipCode: zipCode || "",
        numberOfDogs:
          (data.number_of_dogs != null ? String(data.number_of_dogs) : null) ||
          (data.num_dogs as string) ||
          (data.dogs as string) ||
          null,
        frequency:
          (data.frequency as string) ||
          (data.clean_up_frequency as string) || // Sweep&Go free:quote payload
          (data.service_frequency as string) ||
          null,
        lastCleaned:
          (data.last_cleaned as string) ||
          (data.last_time_yard_was_thoroughly_cleaned as string) || // Sweep&Go free:quote payload
          null,
        notes,
        lastStep: "Sweep&Go Quote Form",
        // Website quote form (/get-a-quote/): they have a price, no signup yet.
        status: "QUOTED" as const,
        // Quote recovery: the entry id lets a resume link finish THIS quote; the
        // consent flag is the "text me" box on the quote form.
        ...((data.id as string) ? { sngEntryId: String(data.id) } : {}),
        ...(data.marketing_allowed != null ? { marketingAllowed: String(data.marketing_allowed) === "1" || data.marketing_allowed === true } : {}),
      };

      // Dedup: Sweep&Go delivers the SAME quote several times (and retries in
      // ~10-min batches). If we already have a recent, non-archived lead with
      // this phone, update it instead of creating another row — and only send a
      // push notification when it's genuinely new, so one quote = one alert.
      // Match on ALL phone formats (the fast cron stores the raw Sweep&Go phone;
      // an exact-string match missed leads whose phone was stored differently,
      // leaving them permanently without a zip).
      const hasPhone = (phone || "").replace(/\D/g, "").length >= 10;
      const phoneMatch = hasPhone ? phoneVariants(phone as string) : [];
      const recentCutoff = new Date(Date.now() - 30 * 24 * 3600 * 1000);

      // The free_quotes API the cron polls omits the zip entirely, so the lead is
      // created without one; the zip only ever arrives on this webhook. Whenever
      // it carries a zip, stamp it onto EVERY recent same-phone lead still missing
      // one — so a zip is never lost even if the dedup below picks a different row
      // or Sweep&Go re-delivers the quote after the lead already exists.
      if (zipCode && phoneMatch.length) {
        await prisma.quoteLead.updateMany({
          where: {
            phone: { in: phoneMatch },
            createdAt: { gte: recentCutoff },
            zipCode: "",
          },
          data: { zipCode },
        }).catch(() => {});
      }

      // Any age, archived or not: a person from months ago quoting again is a
      // returning lead (handled below), not a reason to create a second row.
      const existingLead = hasPhone
        ? await prisma.quoteLead.findFirst({
            where: { phone: { in: phoneMatch } },
            orderBy: [{ archived: "asc" }, { createdAt: "desc" }],
          })
        : null;

      if (existingLead) {
        // A lead we last heard from hours ago (not one the sync cron or the website
        // wizard just created for this very quote) is a RETURNING lead: they ran a
        // new quote. Sweep&Go delivers each webhook 2–3×, so the 6h window also
        // keeps repeats from re-triggering.
        const lastSeen = existingLead.lastActivityAt ?? existingLead.createdAt;
        // A CURRENT customer using the quote form is not a returning lead; a former one is.
        const returning =
          Date.now() - lastSeen.getTime() > 6 * 60 * 60 * 1000 &&
          !(await isOptedOut(existingLead.phone)) &&
          !(await isActiveCustomerByPhone(existingLead.phone));
        // Enrich, never erase: the API-poll cron creates the lead fast without a
        // zip (the free_quotes API omits it); the webhook carries zip/address/
        // city, so fill those in — but keep whatever we already have if this
        // particular delivery is missing them.
        const lead = await prisma.quoteLead.update({
          where: { id: existingLead.id },
          data: {
            ...leadData,
            // A brand-new lead (or a returning one) moves to Quoted; a status the owner set by hand stays.
            status: existingLead.status === "NEW" || returning ? "QUOTED" : existingLead.status,
            ...(returning ? { archived: false } : {}),
            zipCode: zipCode || existingLead.zipCode || "",
            address: address || existingLead.address || null,
            city: city || existingLead.city || null,
            email: email || existingLead.email || null,
          },
        });
        syncContactToQuo({
          externalId: `quotelead:${lead.id}`,
          firstName: lead.firstName,
          lastName: lead.lastName,
          email: lead.email,
          phone: lead.phone,
          source: "DooGoodScoopers Quote",
        });
        // Instagram attribution — if this signup carried our tracking value.
        await linkInstagramConversion(lead.id, (data.tracking_field as string) || null, { firstName, lastName, email, phone, zipCode }).catch(() => {});
        if (returning) {
          await recordReengagement({ type: "quote", id: lead.id, createdAt: lead.createdAt }, { message: "🔁 Returning lead — ran a new quote on the website." }).catch((e) => console.error("[SweepAndGo] reengagement failed:", e));
          await sendAdminPush({ title: "🔁 Returning lead re-quoted", body: displayName, url: `/admin/quote-leads/${lead.id}`, tag: `requote-${lead.id}` }).catch(console.error);
        }
        console.log(`[SweepAndGo] Quote lead deduped/updated: ${lead.id} — ${displayName}${returning ? " (returning)" : ""}`);
        return NextResponse.json({ success: true, lead_id: lead.id, type: "quote", deduped: true, returning });
      }

      const lead = await prisma.quoteLead.create({ data: leadData });
      await linkInstagramConversion(lead.id, (data.tracking_field as string) || null, { firstName, lastName, email, phone, zipCode }).catch(() => {});

      syncContactToQuo({
        externalId: `quotelead:${lead.id}`,
        firstName: lead.firstName,
        lastName: lead.lastName,
        email: lead.email,
        phone: lead.phone,
        source: "DooGoodScoopers Quote",
      });

      await sendAdminPush({
        title: "📋 New Quote Lead",
        body: `${displayName}${zipCode ? ` — ${zipCode}` : ""}`,
        url: `/admin/quote-leads/${lead.id}`,
        tag: `quote-lead-${lead.id}`,
      }).catch(console.error);

      console.log(`[SweepAndGo] Quote lead created: ${lead.id} — ${displayName}`);
      return NextResponse.json({ success: true, lead_id: lead.id, type: "quote" });
    }
  } catch (error) {
    console.error("[SweepAndGo] Error processing webhook:", error);
    return NextResponse.json({ success: false, error: "Failed to process webhook" }, { status: 500 });
  }
}

// GET for health-check / verification
export async function GET() {
  return NextResponse.json({
    success: true,
    message: "Sweep&Go webhook endpoint is active",
    endpoint: "/api/webhooks/sweepandgo",
  });
}
