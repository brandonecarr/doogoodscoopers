/**
 * Call script types and constants that both the server and the browser use.
 * (No database imports here: the floating window and the editor import this file.)
 */

export type CallStepType = "script" | "quote";
export interface CallStep { id: string; title: string; type: CallStepType; body: string }

export const CALL_SCRIPT_LIMITS = { steps: 30, title: 80, body: 6000 };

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
