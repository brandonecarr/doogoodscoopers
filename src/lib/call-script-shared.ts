/**
 * Call script types and constants that both the server and the browser use.
 * (No database imports here: the floating window and the editor import this file.)
 */

export type CallStepType = "script" | "quote";

/** Where a section leads: "" = the next section in the list, a section id, or CALL_SCRIPT_END. */
export type CallTarget = string;
export const CALL_SCRIPT_END = "@end";

/** An answer button on a section ("Yes", "No", "Call back later"…) and where that answer leads. */
export interface CallChoice { id: string; label: string; goto: CallTarget }

export interface CallStep {
  id: string; title: string; type: CallStepType; body: string;
  /** If/then: the lead's possible answers. When present they replace the Next button. */
  choices?: CallChoice[];
  /** Where Next goes when there are no answer buttons. Lets a branch rejoin the main line or end the call. */
  next?: CallTarget;
}

export const CALL_SCRIPT_LIMITS = { steps: 30, title: 80, body: 6000, choices: 6, choiceLabel: 40 };

/**
 * The section a target leads to from section `from`: its index, or "end" when the script is over.
 * A target that no longer exists falls back to the next section in the list.
 */
export function resolveCallTarget(steps: CallStep[], from: number, target: CallTarget | undefined): number | "end" {
  if (target === CALL_SCRIPT_END) return "end";
  if (target) {
    const i = steps.findIndex((s) => s.id === target);
    if (i >= 0) return i;
  }
  return from + 1 < steps.length ? from + 1 : "end";
}

/** Tokens the script can use. The last two fill in once a quote has been run on the call. */
export const CALL_SCRIPT_TOKENS: Array<{ token: string; label: string; means: string }> = [
  { token: "firstName", label: "First name", means: "The lead's first name" },
  { token: "name", label: "Full name", means: "The lead's full name" },
  { token: "city", label: "City", means: "The lead's city (from the ZIP when they didn't give one)" },
  { token: "zipCode", label: "ZIP", means: "The lead's ZIP code" },
  { token: "dogs", label: "Dogs", means: 'e.g. "2 dogs", when the lead told us' },
  { token: "frequency", label: "Frequency", means: 'What they asked for, e.g. "Weekly"' },
  { token: "quoteWeekly", label: "Quoted weekly price", means: "The weekly price from the quote section, once you've run a quote on this call" },
  { token: "quoteMonthly", label: "Quoted monthly price", means: "The monthly price from the quote section, once you've run a quote on this call" },
];

/** Lead pages that get the window, by the route segment under /admin. */
export const CALL_SCRIPT_LEAD_ROUTES = ["quote-leads", "ad-leads", "instagram-leads", "canvasser-leads"] as const;
export type CallLeadRoute = (typeof CALL_SCRIPT_LEAD_ROUTES)[number];
export const isCallLeadRoute = (s: string): s is CallLeadRoute => (CALL_SCRIPT_LEAD_ROUTES as readonly string[]).includes(s);

export interface CallLead {
  firstName: string; name: string; phone: string; zipCode: string; city: string;
  /** "2" */
  numberOfDogs: string;
  /** "2 dogs" */
  dogs: string;
  /** "Weekly" */
  frequency: string;
  /** Funnel/Sweep&Go key for the quote calculator: once_a_week, bi_weekly … ("" when unknown). */
  frequencyKey: string;
}
