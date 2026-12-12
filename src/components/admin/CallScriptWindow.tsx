"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { Check, ChevronLeft, ChevronRight, CornerDownRight, GripHorizontal, Loader2, Minus, Phone, RotateCcw, Settings2 } from "lucide-react";
import { CALL_SCRIPT_END, CALL_SCRIPT_TOKENS, isCallLeadRoute, resolveCallTarget, type CallLead, type CallStep } from "@/lib/call-script-shared";

/**
 * The floating call script. Mounted once in the admin layout; it shows itself only on a
 * lead's own page (quote, ad, Instagram and canvasser leads) and stays put while the
 * caller scrolls the profile. Sections come from /admin/call-script.
 *
 * A section can end in answer buttons ("Yes" / "No" …) that each lead to a different
 * section, so the script branches with the conversation. Back retraces the path taken.
 *
 * Remembered in the browser: where the window was dragged and whether it is minimized
 * (for every lead), and the path through the script and quote choices (per lead, for the tab).
 */

// Sweep&Go prices 1, 2, 3 and "4 or more" dogs, the same choices as the website quote.
const DOGS = ["1", "2", "3", "4"];
const FREQS: Array<{ key: string; label: string }> = [
  { key: "once_a_week", label: "Weekly" },
  { key: "two_times_a_week", label: "Twice a week" },
  { key: "bi_weekly", label: "Every other week" },
  { key: "once_a_month", label: "Monthly" },
  { key: "one_time", label: "One-time" },
];
const DEFAULT_FREQ = "once_a_week";
const WEEKS_PER_MONTH = 4.33; // Sweep&Go's basis, same as the website quote

interface Quote { zip: string; dogs: string; freq: string }
interface Price { weekly: number | null; monthly: number | null; perVisit: number | null; initialFee: number | null; oneTime: boolean; /** false = Sweep&Go gave no price and the backup price list answered. */ fromSng: boolean }
type PriceState = { status: "idle" } | { status: "loading" } | { status: "ok"; price: Price } | { status: "none" } | { status: "error" };

const money = (n: number) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);
const store = {
  get(area: "local" | "session", key: string): string | null {
    try { return (area === "local" ? window.localStorage : window.sessionStorage).getItem(key); } catch { return null; }
  },
  set(area: "local" | "session", key: string, value: string) {
    try { (area === "local" ? window.localStorage : window.sessionStorage).setItem(key, value); } catch { /* private window: just don't remember */ }
  },
};

/** Which lead page are we on, if any. */
function leadFromPath(pathname: string | null): { route: string; id: string } | null {
  const m = (pathname || "").match(/^\/admin\/([a-z-]+)\/([^/]+)\/?$/);
  if (!m || !isCallLeadRoute(m[1]) || m[2] === "new" || m[2] === "archived") return null;
  return { route: m[1], id: m[2] };
}

const TOKEN_LABEL: Record<string, string> = Object.fromEntries(CALL_SCRIPT_TOKENS.map((t) => [t.token, t.label]));

/** Script text with tokens filled in: known values are tinted, unknown ones show as a bracketed prompt. */
function ScriptText({ body, vars }: { body: string; vars: Record<string, string> }) {
  const parts = body.split(/(\{\{\s*[A-Za-z0-9_]+\s*\}\})/g);
  return (
    <p className="whitespace-pre-wrap text-[15px] leading-[1.6] text-[#1B1B24]">
      {parts.map((part, i) => {
        const m = part.match(/^\{\{\s*([A-Za-z0-9_]+)\s*\}\}$/);
        if (!m) return <span key={i}>{part}</span>;
        const value = vars[m[1]];
        return value ? (
          <span key={i} className="rounded px-1 font-semibold" style={{ background: "#EDE7FF", color: "#4B2BC9" }}>{value}</span>
        ) : (
          <span key={i} className="rounded px-1 text-[13px] font-medium" style={{ border: "1px dashed #C9C9D6", color: "#6B6B7B" }}>[{(TOKEN_LABEL[m[1]] || m[1]).toLowerCase()}]</span>
        );
      })}
    </p>
  );
}

export function CallScriptWindow() {
  const pathname = usePathname();
  const lead = useMemo(() => leadFromPath(pathname), [pathname]);
  const leadKey = lead ? `${lead.route}/${lead.id}` : "";

  const [loaded, setLoaded] = useState<{ key: string; steps: CallStep[]; lead: CallLead } | null>(null);
  // The sections visited, in order; the last one is showing. steps.length = the end of the script.
  const [path, setPath] = useState<number[]>([0]);
  const [min, setMin] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [quote, setQuote] = useState<Quote>({ zip: "", dogs: "", freq: "" });
  const [price, setPrice] = useState<PriceState>({ status: "idle" });
  const [lastPrice, setLastPrice] = useState<Price | null>(null);
  const priceCache = useRef(new Map<string, Price | null>());
  const box = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);

  // Window placement and minimized state are shared by every lead.
  useEffect(() => {
    const saved = store.get("local", "dgs.callScript.pos");
    const savedMin = store.get("local", "dgs.callScript.min");
    queueMicrotask(() => {
      if (saved) {
        try { const p = JSON.parse(saved) as { x: number; y: number }; if (Number.isFinite(p.x) && Number.isFinite(p.y)) setPos(p); } catch { /* ignore */ }
      }
      setMin(savedMin != null ? savedMin === "1" : window.innerWidth < 640);
    });
  }, []);

  // Load the script and this lead whenever a lead page opens.
  useEffect(() => {
    if (!lead) return;
    let cancelled = false;
    const key = `${lead.route}/${lead.id}`;
    fetch(`/api/admin/call-script?type=${encodeURIComponent(lead.route)}&id=${encodeURIComponent(lead.id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { steps?: CallStep[]; lead?: CallLead | null } | null) => {
        if (cancelled || !d?.lead || !Array.isArray(d.steps)) return;
        const steps = d.steps;
        let p: number[] = [0];
        try {
          const raw = store.get("session", `dgs.callScript.path:${key}`);
          const ids = raw ? (JSON.parse(raw) as unknown) : null;
          if (Array.isArray(ids)) {
            const mapped = ids.map((id) => (id === CALL_SCRIPT_END ? steps.length : steps.findIndex((s) => s.id === id))).filter((i) => i >= 0);
            if (mapped.length) p = mapped;
          }
        } catch { /* ignore */ }
        // The calculator always opens on Weekly (owner's call), whatever the lead asked for;
        // the caller switches it if the lead wants something else.
        let q: Quote = { zip: d.lead.zipCode, dogs: DOGS.includes(d.lead.numberOfDogs) ? d.lead.numberOfDogs : Number(d.lead.numberOfDogs) > 4 ? "4" : "", freq: DEFAULT_FREQ };
        try { const s = store.get("session", `dgs.callScript.quote2:${key}`); if (s) q = { ...q, ...(JSON.parse(s) as Partial<Quote>) }; } catch { /* ignore */ }
        setLoaded({ key, steps: d.steps, lead: d.lead });
        setPath(p);
        setQuote(q);
        setPrice({ status: "idle" });
        setLastPrice(null);
      })
      .catch(() => { /* the window just stays hidden */ });
    return () => { cancelled = true; };
  }, [lead]);

  const active = loaded && loaded.key === leadKey ? loaded : null;
  const steps = useMemo(() => active?.steps ?? [], [active]);
  const idx = Math.min(path[path.length - 1] ?? 0, steps.length);
  const atEnd = idx >= steps.length;
  const step: CallStep | undefined = steps[idx];

  const follow = useCallback((next: number[]) => {
    setPath(next);
    if (leadKey) store.set("session", `dgs.callScript.path:${leadKey}`, JSON.stringify(next.map((i) => steps[i]?.id ?? CALL_SCRIPT_END)));
  }, [leadKey, steps]);
  /** Show a section (or the end), remembering how we got there so Back can retrace it. */
  const go = useCallback((n: number) => follow([...path, n].slice(-200)), [follow, path]);
  const goTarget = useCallback((target: string | undefined) => {
    const t = resolveCallTarget(steps, idx, target);
    go(t === "end" ? steps.length : t);
  }, [go, idx, steps]);
  const back = useCallback(() => { if (path.length > 1) follow(path.slice(0, -1)); }, [follow, path]);
  const restart = useCallback(() => follow([0]), [follow]);

  const setQuoteField = useCallback((patch: Partial<Quote>) => {
    setQuote((q) => {
      const next = { ...q, ...patch };
      if (leadKey) store.set("session", `dgs.callScript.quote2:${leadKey}`, JSON.stringify(next));
      return next;
    });
  }, [leadKey]);

  // Price from Sweep&Go (the same endpoint the website funnel uses), once all three choices are in.
  const quoteReady = /^\d{5}$/.test(quote.zip) && !!quote.dogs && !!quote.freq;
  const onQuoteStep = step?.type === "quote";
  useEffect(() => {
    if (!active || !onQuoteStep || !quoteReady) return;
    const k = `${quote.zip}|${quote.dogs}|${quote.freq}`;
    const apply = (p: Price | null) => {
      setPrice(p ? { status: "ok", price: p } : { status: "none" });
      if (p) setLastPrice(p);
    };
    if (priceCache.current.has(k)) { queueMicrotask(() => apply(priceCache.current.get(k) ?? null)); return; }
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) setPrice({ status: "loading" }); });
    const qs = new URLSearchParams({ zipCode: quote.zip, numberOfDogs: quote.dogs, frequency: quote.freq });
    fetch(`/api/v2/funnel/pricing?${qs.toString()}`)
      .then((r) => r.json())
      .then((d: { source?: string; pricing?: { perVisit?: number | null; monthly?: number | null; initialFee?: number | null; oneTime?: boolean; priceNotConfigured?: boolean } }) => {
        if (cancelled) return;
        const pr = d?.pricing;
        const usable = pr && !pr.priceNotConfigured && (pr.monthly != null || pr.perVisit != null);
        const p: Price | null = usable
          ? {
              oneTime: !!pr.oneTime,
              monthly: pr.oneTime ? null : pr.monthly ?? null,
              weekly: pr.oneTime || pr.monthly == null ? null : Math.round((pr.monthly / WEEKS_PER_MONTH) * 100) / 100,
              perVisit: pr.perVisit ?? null,
              initialFee: pr.initialFee ?? null,
              fromSng: d.source === "sweepandgo",
            }
          : null;
        priceCache.current.set(k, p);
        apply(p);
      })
      .catch(() => { if (!cancelled) setPrice({ status: "error" }); });
    return () => { cancelled = true; };
  }, [active, onQuoteStep, quoteReady, quote.zip, quote.dogs, quote.freq]);

  // Dragging by the header. The position is kept inside the viewport.
  const clamp = useCallback((x: number, y: number) => {
    const w = box.current?.offsetWidth ?? 380, h = box.current?.offsetHeight ?? 200;
    return { x: Math.min(Math.max(8, x), Math.max(8, window.innerWidth - w - 8)), y: Math.min(Math.max(8, y), Math.max(8, window.innerHeight - h - 8)) };
  }, []);
  // A drag starts only after the pointer has moved a few pixels, so a plain click on the
  // minimized pill still opens it. Moves are followed on the window (not the element), so
  // a fast drag can't outrun a small target. While dragging, page text can't be selected.
  const onPointerDown = (e: React.PointerEvent, fromPill = false) => {
    if (e.button !== 0) return;
    if (!fromPill && (e.target as HTMLElement).closest("button, a, select, input")) return;
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const d = { dx: e.clientX - r.left, dy: e.clientY - r.top, sx: e.clientX, sy: e.clientY, active: false };
    const move = (ev: PointerEvent) => {
      if (!d.active) {
        if (Math.hypot(ev.clientX - d.sx, ev.clientY - d.sy) < 4) return;
        d.active = true;
        document.body.style.userSelect = "none";
      }
      setPos(clamp(ev.clientX - d.dx, ev.clientY - d.dy));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (!d.active) return;
      document.body.style.userSelect = "";
      dragged.current = true; // swallow the click that ends a drag
      setTimeout(() => { dragged.current = false; }, 0);
      setPos((p) => { if (p) store.set("local", "dgs.callScript.pos", JSON.stringify(p)); return p; });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  useEffect(() => {
    const onResize = () => setPos((p) => (p ? clamp(p.x, p.y) : p));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [clamp]);
  // Opening the window makes it taller than the pill it was; pull it back on screen.
  useEffect(() => {
    if (min) return;
    queueMicrotask(() => setPos((p) => (p ? clamp(p.x, p.y) : p)));
  }, [min, idx, clamp]);

  const toggleMin = (v: boolean) => { setMin(v); store.set("local", "dgs.callScript.min", v ? "1" : "0"); };

  if (!lead || !active || steps.length === 0) return null;

  const vars: Record<string, string> = {
    firstName: active.lead.firstName, name: active.lead.name, city: active.lead.city, zipCode: active.lead.zipCode,
    dogs: active.lead.dogs, frequency: active.lead.frequency,
    quoteWeekly: lastPrice?.weekly != null ? money(lastPrice.weekly) : lastPrice?.oneTime && lastPrice.perVisit != null ? money(lastPrice.perVisit) : "",
    quoteMonthly: lastPrice?.monthly != null ? money(lastPrice.monthly) : "",
  };
  const place: React.CSSProperties = pos ? { left: pos.x, top: pos.y } : { right: 16, bottom: 16 };
  const visited = new Set(path);
  const choices = step?.choices ?? [];
  const nextTarget = step ? resolveCallTarget(steps, idx, step.next) : "end";
  const targetTitle = (target: string) => {
    const t = resolveCallTarget(steps, idx, target);
    return t === "end" ? "End of script" : steps[t].title;
  };
  const answerTone = (label: string): React.CSSProperties =>
    /^(yes|yeah|yep|sure|ok)/i.test(label.trim()) ? { background: "#E9F8EF", color: "#0F6B3A", borderColor: "#BFE8CF" }
      : /^(no|nope|not)\b/i.test(label.trim()) ? { background: "#FDECEC", color: "#A12020", borderColor: "#F5C6C6" }
        : { background: "#EDE7FF", color: "#4B2BC9", borderColor: "#D6CCFF" };
  const chip = (on: boolean) =>
    `px-2.5 py-1.5 rounded-[9px] text-[12.5px] font-semibold border transition-colors ${on ? "text-white border-transparent" : "bg-white text-[#3A3A48] border-[#E3E3EA] hover:border-[#B9A6FF]"}`;

  if (min) {
    return (
      <div ref={box} className="fixed z-[60] select-none touch-none" style={place} onPointerDown={(e) => onPointerDown(e, true)}>
        <button
          type="button"
          onClick={() => { if (!dragged.current) toggleMin(false); }}
          className="flex cursor-pointer items-center gap-2 rounded-full pl-3 pr-4 py-2.5 text-[13px] font-bold text-white shadow-[0_10px_30px_rgba(16,16,20,.28)]"
          style={{ background: "#101014" }}
          title="Open the call script"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-full" style={{ background: "#8B6BFF" }}><Phone className="h-3.5 w-3.5" /></span>
          Call script
          <span className="font-medium text-white/60">{atEnd ? "Done" : `${idx + 1}/${steps.length}`}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      ref={box}
      role="complementary"
      aria-label="Call script"
      className="fixed z-[60] flex w-[400px] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-[20px] bg-white shadow-[0_18px_50px_rgba(16,16,20,.28)] ring-1 ring-black/5"
      style={{ ...place, maxHeight: "min(640px, calc(100vh - 16px))" }}
    >
      {/* Header: drag handle */}
      <div
        className="flex cursor-grab touch-none select-none items-center gap-2 px-3.5 py-2.5 text-white active:cursor-grabbing"
        style={{ background: "#101014" }}
        onPointerDown={onPointerDown}
      >
        <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full" style={{ background: "#8B6BFF" }}><Phone className="h-3.5 w-3.5" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-bold leading-tight">{active.lead.name || "Call script"}</p>
          <p className="truncate text-[11.5px] leading-tight text-white/60">{active.lead.phone || "Call script"}</p>
        </div>
        <GripHorizontal className="h-4 w-4 text-white/35" aria-hidden />
        <Link href="/admin/call-script" className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white" title="Edit the call script" aria-label="Edit the call script"><Settings2 className="h-4 w-4" /></Link>
        <button type="button" onClick={() => toggleMin(true)} className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white" title="Minimize" aria-label="Minimize the call script"><Minus className="h-4 w-4" /></button>
      </div>

      {/* Section picker */}
      <div className="flex items-center gap-2 border-b border-[#EEEEF2] px-3.5 py-2">
        <span className="flex-shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: "#EDE7FF", color: "#4B2BC9" }}>{atEnd ? "Done" : `${idx + 1} of ${steps.length}`}</span>
        <select
          value={idx}
          onChange={(e) => go(Number(e.target.value))}
          className="min-w-0 flex-1 truncate bg-transparent text-[14px] font-bold text-[#101014] outline-none"
          aria-label="Jump to a section"
        >
          {steps.map((s, i) => <option key={s.id} value={i}>{s.title}</option>)}
          {atEnd && <option value={steps.length}>End of script</option>}
        </select>
      </div>

      {/* Body */}
      <div className="min-h-[120px] flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
        {atEnd && (
          <div className="rounded-[14px] px-4 py-5 text-center" style={{ background: "#F6F5FA" }}>
            <span className="mx-auto mb-2 flex h-9 w-9 items-center justify-center rounded-full text-white" style={{ background: "#7C5CFC" }}><Check className="h-5 w-5" /></span>
            <p className="text-[15px] font-bold text-[#101014]">End of the script</p>
            <p className="mt-1 text-[13px] text-[#6B6B7B]">Add a note on the lead and set the status. Back returns to where you were.</p>
          </div>
        )}
        {step?.body.trim() && <ScriptText body={step.body} vars={vars} />}

        {step?.type === "quote" && (
          <div className="space-y-3 rounded-[14px] p-3" style={{ background: "#F6F5FA" }}>
            <div>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#6B6B7B]">Dogs</p>
              <div className="flex flex-wrap gap-1.5">
                {DOGS.map((d) => (
                  <button key={d} type="button" onClick={() => setQuoteField({ dogs: d })} className={chip(quote.dogs === d)} style={quote.dogs === d ? { background: "#7C5CFC" } : undefined} aria-pressed={quote.dogs === d}>
                    {d === "4" ? "4+" : d}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#6B6B7B]">How often</p>
              <div className="flex flex-wrap gap-1.5">
                {FREQS.map((f) => (
                  <button key={f.key} type="button" onClick={() => setQuoteField({ freq: f.key })} className={chip(quote.freq === f.key)} style={quote.freq === f.key ? { background: "#7C5CFC" } : undefined} aria-pressed={quote.freq === f.key}>
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#6B6B7B]">ZIP</span>
              <input
                value={quote.zip}
                onChange={(e) => setQuoteField({ zip: e.target.value.replace(/\D/g, "").slice(0, 5) })}
                inputMode="numeric"
                placeholder="92336"
                className="w-[92px] rounded-[9px] border border-[#E3E3EA] bg-white px-2.5 py-1.5 text-[13px] font-semibold text-[#101014] outline-none focus:border-[#8B6BFF]"
                aria-label="ZIP code"
              />
              <span className="text-[11.5px] text-[#6B6B7B]">Prices depend on the ZIP.</span>
            </label>

            {/* Result */}
            {!quoteReady ? (
              <p className="rounded-[12px] bg-white px-3 py-3 text-[13px] text-[#6B6B7B]">
                {!/^\d{5}$/.test(quote.zip) ? "Enter the ZIP, then pick dogs and how often." : "Pick the number of dogs and how often to see the price."}
              </p>
            ) : price.status === "loading" || price.status === "idle" ? (
              <p className="flex items-center gap-2 rounded-[12px] bg-white px-3 py-3 text-[13px] text-[#6B6B7B]"><Loader2 className="h-4 w-4 animate-spin" /> Getting the price from Sweep&amp;Go…</p>
            ) : price.status === "error" ? (
              <p className="rounded-[12px] bg-white px-3 py-3 text-[13px] text-red-700">Couldn&apos;t reach the pricing service. Change a choice to try again.</p>
            ) : price.status === "none" ? (
              <p className="rounded-[12px] bg-white px-3 py-3 text-[13px] text-[#8A4B00]">No price is set up for ZIP {quote.zip} with these choices. It may be outside the service area.</p>
            ) : price.price.oneTime ? (
              <div className="rounded-[12px] bg-white px-3 py-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B6B7B]">One-time cleanup</p>
                <p className="text-[28px] font-extrabold leading-tight tracking-[-0.02em] text-[#101014]">{price.price.perVisit != null ? money(price.price.perVisit) : "—"}</p>
                <p className="text-[11.5px] text-[#6B6B7B]">Starting price. The final price depends on the yard. {price.price.fromSng ? "From Sweep&Go." : ""}</p>
                {!price.price.fromSng && <p className="mt-1 text-[11.5px] font-medium text-[#8A4B00]">Estimate from the backup price list. Sweep&amp;Go didn&apos;t return a price.</p>}
              </div>
            ) : (
              <div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-[12px] bg-white px-3 py-2.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B6B7B]">Per week</p>
                    <p className="text-[28px] font-extrabold leading-tight tracking-[-0.02em] text-[#101014]">{price.price.weekly != null ? money(price.price.weekly) : "—"}</p>
                  </div>
                  <div className="rounded-[12px] px-3 py-2.5 text-white" style={{ background: "#101014" }}>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-white/60">Per month</p>
                    <p className="text-[28px] font-extrabold leading-tight tracking-[-0.02em]">{price.price.monthly != null ? money(price.price.monthly) : "—"}</p>
                  </div>
                </div>
                <p className="mt-1.5 text-[11.5px] text-[#6B6B7B]">
                  {price.price.perVisit != null && quote.freq !== "once_a_week" ? `${money(price.price.perVisit)} per visit. ` : ""}
                  {price.price.initialFee != null ? `Plus a one-time ${money(price.price.initialFee)} initial cleanup. ` : ""}
                  Billed monthly.{price.price.fromSng ? " From Sweep&Go." : ""}
                </p>
                {!price.price.fromSng && <p className="mt-1 text-[11.5px] font-medium text-[#8A4B00]">Estimate from the backup price list. Sweep&amp;Go didn&apos;t return a price.</p>}
              </div>
            )}
          </div>
        )}

        {choices.length > 0 && (
          <div>
            <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#6B6B7B]">Their answer</p>
            <div className="flex flex-wrap gap-2">
              {choices.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => goTarget(c.goto)}
                  className="min-w-[110px] flex-1 rounded-[12px] border px-3 py-2 text-left transition hover:brightness-[0.97] active:scale-[0.99]"
                  style={answerTone(c.label)}
                >
                  <span className="block text-[14.5px] font-bold leading-tight">{c.label}</span>
                  <span className="mt-0.5 flex items-center gap-1 text-[11px] font-medium leading-tight opacity-80"><CornerDownRight className="h-3 w-3 flex-shrink-0" /><span className="truncate">{targetTitle(c.goto)}</span></span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Footer: Back / Next */}
      <div className="flex items-center gap-2 border-t border-[#EEEEF2] px-3.5 py-2.5">
        <button type="button" onClick={back} disabled={path.length <= 1} className="inline-flex items-center gap-1 rounded-[11px] border border-[#E3E3EA] px-3 py-2 text-[13px] font-semibold text-[#3A3A48] hover:bg-[#F6F5FA] disabled:opacity-40">
          <ChevronLeft className="h-4 w-4" /> Back
        </button>
        <div className="flex flex-1 items-center justify-center gap-1" aria-hidden>
          {steps.map((s, i) => (
            <button key={s.id} type="button" tabIndex={-1} onClick={() => go(i)} title={s.title} className="h-1.5 rounded-full transition-all" style={{ width: i === idx ? 18 : 6, background: i === idx ? "#7C5CFC" : visited.has(i) ? "#C9BCFF" : "#E3E3EA" }} />
          ))}
        </div>
        {atEnd ? (
          <button type="button" onClick={restart} className="inline-flex items-center gap-1.5 rounded-[11px] border border-[#E3E3EA] px-3.5 py-2 text-[13px] font-semibold text-[#3A3A48] hover:bg-[#F6F5FA]">
            <RotateCcw className="h-3.5 w-3.5" /> Start over
          </button>
        ) : choices.length > 0 ? (
          <span className="px-1 text-[12px] font-medium text-[#6B6B7B]">Pick their answer</span>
        ) : nextTarget === "end" ? (
          <button type="button" onClick={() => go(steps.length)} className="inline-flex items-center gap-1 rounded-[11px] px-4 py-2 text-[13px] font-bold text-white hover:brightness-110" style={{ background: "#7C5CFC" }}>
            Finish <Check className="h-4 w-4" />
          </button>
        ) : (
          <button type="button" onClick={() => go(nextTarget)} className="inline-flex items-center gap-1 rounded-[11px] px-4 py-2 text-[13px] font-bold text-white hover:brightness-110" style={{ background: "#7C5CFC" }}>
            Next <ChevronRight className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
