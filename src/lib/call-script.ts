import prisma from "@/lib/prisma";
import { cityFromZip } from "@/lib/geo/zipCity";
import { CALL_SCRIPT_END, CALL_SCRIPT_LIMITS, type CallChoice, type CallStep, type CallLead, type CallLeadRoute } from "@/lib/call-script-shared";

export * from "@/lib/call-script-shared";

const KEY = "callScript.v1";

/**
 * The phone call script: an ordered list of sections the caller steps through in the
 * floating window on a lead's page. One script for every lead type, edited at
 * /admin/call-script and stored as JSON in AppSetting `callScript.v1`.
 *
 * A section is either plain script text or the quote calculator (dogs + frequency →
 * Sweep&Go's weekly and monthly price), which can also carry text above it.
 */

/** What the window shows until the owner writes their own. */
export const DEFAULT_CALL_SCRIPT: CallStep[] = [
  {
    id: "opening", title: "Opening", type: "script",
    body: "Hi, is this {{firstName}}?\n\nThis is ___ with DooGoodScoopers, the dog waste removal company here in {{city}}. I'm following up on your request for a quote. Did I catch you at an okay time?",
    choices: [
      { id: "opening-yes", label: "Yes", goto: "discovery" },
      { id: "opening-no", label: "No", goto: "callback" },
    ],
  },
  {
    id: "callback", title: "Not a good time", type: "script",
    body: "No problem at all. When would be a better time for a quick two-minute call?\n\nGreat, I'll call you back then. Talk soon, {{firstName}}.\n\nAfter the call: set a follow-up date on the lead.",
    next: CALL_SCRIPT_END,
  },
  {
    id: "discovery", title: "Find out what they need", type: "script",
    body: "Great. So I can get you an exact price, I just have a couple of quick questions.\n\nHow many dogs do you have?\n\nAnd how often would you like us to come out? Most of our customers go weekly.\n\nIs anyone picking up the yard right now, or has it been a while?",
  },
  {
    id: "quote", title: "Give the quote", type: "quote",
    body: "Pick their dogs and how often they want service, then read them the price.",
  },
  {
    id: "value", title: "What they get", type: "script",
    body: "So that's {{quoteWeekly}} a week, billed {{quoteMonthly}} a month.\n\nThat covers everything: we come the same day every week, text you when we're on the way, clean the whole yard, haul the waste away, and send you a photo of the closed gate when we're done.\n\nThere's no contract. You can pause or cancel any time.",
  },
  {
    id: "close", title: "Ask for the start", type: "script",
    body: "We have openings in {{city}} this week. Would you like me to get you on the schedule?",
    choices: [
      { id: "close-yes", label: "Yes", goto: "signup" },
      { id: "close-no", label: "No / not sure", goto: "objections" },
    ],
  },
  {
    id: "signup", title: "They said yes", type: "script",
    body: "Wonderful. I'll text you a link to finish signing up right now. It takes about two minutes, and we'll confirm your first visit right after.\n\nDo you have any questions before I send it?",
    next: "wrap",
  },
  {
    id: "objections", title: "If they hesitate", type: "script",
    body: "\"I need to think about it.\"\nTotally fair. Is it the price, or the timing? I can text you the quote so you have it.\n\n\"That's more than I expected.\"\nEvery other week is a lower price and still keeps the yard under control. Want me to price that?\n\n\"I'll just do it myself.\"\nUnderstood. If it ever gets away from you, we do one-time cleanups too.",
  },
  {
    id: "wrap", title: "Wrap up", type: "script",
    body: "Thanks for your time, {{firstName}}. You'll get a text from this number with everything we talked about.\n\nHave a great day.\n\nAfter the call: add a note on the lead and set the status.",
  },
];

const newId = () => Math.random().toString(36).slice(2, 10);

/** Coerce anything (a saved value, a request body) into a clean list of sections. */
export function cleanCallSteps(input: unknown): CallStep[] {
  if (!Array.isArray(input)) return [];
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const seen = new Set<string>();
  const out: CallStep[] = [];
  for (const raw of input.slice(0, CALL_SCRIPT_LIMITS.steps)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    let id = str(r.id).trim().slice(0, 40) || newId();
    while (seen.has(id) || id === CALL_SCRIPT_END) id = newId();
    seen.add(id);
    const choices: CallChoice[] = [];
    if (Array.isArray(r.choices)) {
      for (const c of r.choices.slice(0, CALL_SCRIPT_LIMITS.choices)) {
        if (!c || typeof c !== "object") continue;
        const cr = c as Record<string, unknown>;
        const label = str(cr.label).trim().slice(0, CALL_SCRIPT_LIMITS.choiceLabel);
        if (!label) continue; // an answer with no label can't be shown as a button
        choices.push({ id: str(cr.id).trim().slice(0, 40) || newId(), label, goto: str(cr.goto).trim().slice(0, 40) });
      }
    }
    out.push({
      id,
      title: str(r.title).trim().slice(0, CALL_SCRIPT_LIMITS.title) || "Untitled section",
      type: r.type === "quote" ? "quote" : "script",
      body: str(r.body).replace(/\r\n/g, "\n").slice(0, CALL_SCRIPT_LIMITS.body),
      ...(choices.length ? { choices } : {}),
      ...(str(r.next).trim() ? { next: str(r.next).trim().slice(0, 40) } : {}),
    });
  }
  // A target must be a section that exists (or the end). Anything else means "the next section".
  const valid = (t: string | undefined) => (t && (t === CALL_SCRIPT_END || seen.has(t)) ? t : "");
  for (const s of out) {
    if (s.choices) s.choices = s.choices.map((c) => ({ ...c, goto: valid(c.goto) }));
    const next = valid(s.next);
    if (next) s.next = next; else delete s.next;
  }
  return out;
}

/** The saved script, or the starter one when nothing has been saved yet. */
export async function getCallScript(): Promise<{ steps: CallStep[]; custom: boolean }> {
  const row = await prisma.appSetting.findUnique({ where: { key: KEY } });
  if (row?.value) {
    try {
      const parsed = JSON.parse(row.value) as { steps?: unknown };
      return { steps: cleanCallSteps(parsed.steps), custom: true };
    } catch {
      // Unreadable value: fall through to the starter script.
    }
  }
  return { steps: DEFAULT_CALL_SCRIPT, custom: false };
}

export async function saveCallScript(input: unknown): Promise<CallStep[]> {
  const steps = cleanCallSteps(input);
  const value = JSON.stringify({ steps });
  await prisma.appSetting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
  return steps;
}

/** Back to the starter script. */
export async function resetCallScript(): Promise<void> {
  await prisma.appSetting.deleteMany({ where: { key: KEY } });
}

// ── The lead on the call ─────────────────────────────────────────────────────

const first = (s: string) => s.trim().split(/\s+/)[0] || "";

/** "2", "2 dogs", "3+" → "2" / "2" / "3". */
function dogCount(raw: string | null | undefined): string {
  const m = (raw || "").match(/\d+/);
  return m ? String(parseInt(m[0], 10)) : "";
}

const FREQ_KEYS: Array<[RegExp, string, string]> = [
  [/two|twice|2x|2 times/i, "two_times_a_week", "Twice a week"],
  [/bi.?weekly|every other|every 2/i, "bi_weekly", "Every other week"],
  [/month/i, "once_a_month", "Monthly"],
  [/one.?time|once$/i, "one_time", "One-time"],
  [/week/i, "once_a_week", "Weekly"],
];
function frequencyOf(raw: string | null | undefined): { key: string; label: string } {
  const s = (raw || "").replace(/_/g, " ").trim();
  if (!s) return { key: "", label: "" };
  for (const [re, key, label] of FREQ_KEYS) if (re.test(s)) return { key, label };
  return { key: "", label: s };
}

function adDogCount(customFields: unknown): string {
  if (!customFields || typeof customFields !== "object") return "";
  for (const [k, v] of Object.entries(customFields as Record<string, unknown>)) {
    if (/dog/i.test(k) && v != null && v !== "") return dogCount(String(v));
  }
  return "";
}

/** The lead's details for the script tokens and to pre-fill the quote. null = no such lead. */
export async function loadCallLead(route: CallLeadRoute, id: string): Promise<CallLead | null> {
  let r: { firstName?: string | null; lastName?: string | null; fullName?: string | null; phone?: string | null; zipCode?: string | null; city?: string | null; dogs?: string; frequency?: string | null } | null = null;
  if (route === "quote-leads") {
    const l = await prisma.quoteLead.findUnique({ where: { id }, select: { firstName: true, lastName: true, phone: true, zipCode: true, city: true, numberOfDogs: true, frequency: true } });
    r = l && { ...l, dogs: dogCount(l.numberOfDogs) };
  } else if (route === "ad-leads") {
    const l = await prisma.adLead.findUnique({ where: { id }, select: { firstName: true, lastName: true, fullName: true, phone: true, zipCode: true, city: true, customFields: true } });
    r = l && { ...l, dogs: adDogCount(l.customFields) };
  } else if (route === "instagram-leads") {
    r = await prisma.instagramLead.findUnique({ where: { id }, select: { firstName: true, lastName: true, phone: true, zipCode: true } });
  } else {
    r = await prisma.canvasserLead.findUnique({ where: { id }, select: { firstName: true, lastName: true, phone: true, zipCode: true, city: true } });
  }
  if (!r) return null;

  const name = (r.fullName || [r.firstName, r.lastName].filter(Boolean).join(" ")).trim();
  const zip = ((r.zipCode || "").match(/\d{5}/) || [""])[0];
  const n = r.dogs || "";
  const freq = frequencyOf(r.frequency);
  return {
    firstName: first(r.firstName || name),
    name,
    phone: r.phone || "",
    zipCode: zip,
    city: (r.city || "").trim() || cityFromZip(zip) || "",
    numberOfDogs: n,
    dogs: n ? `${n} ${n === "1" ? "dog" : "dogs"}` : "",
    frequency: freq.label,
    frequencyKey: freq.key,
  };
}
