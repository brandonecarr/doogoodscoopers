"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Calculator, Check, CornerDownRight, GitBranch, Loader2, MessageSquareText, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { CALL_SCRIPT_END, CALL_SCRIPT_LIMITS, CALL_SCRIPT_TOKENS, resolveCallTarget, type CallChoice, type CallStep, type CallStepType } from "@/lib/call-script-shared";

/**
 * Editor for the phone call script (the floating window on a lead's page): add, remove,
 * reorder and rewrite its sections. A section is script text, or the quote calculator
 * with optional text above it. A section can end in answer buttons (if/then): each
 * answer leads to the section you pick, so the script follows the conversation.
 */

const SAMPLE: Record<string, string> = { firstName: "Jamie", name: "Jamie Lopez", city: "Fontana", zipCode: "92336", dogs: "2 dogs", frequency: "Weekly", quoteWeekly: "$22.86", quoteMonthly: "$99" };
const newId = () => Math.random().toString(36).slice(2, 10);
const input = "w-full rounded-[10px] border border-gray-200 bg-white px-3 py-2 text-sm text-navy-900 outline-none focus:border-teal-500";

const answerTone = (label: string): React.CSSProperties =>
  /^(yes|yeah|yep|sure|ok)/i.test(label.trim()) ? { background: "#E9F8EF", color: "#0F6B3A", borderColor: "#BFE8CF" }
    : /^(no|nope|not)\b/i.test(label.trim()) ? { background: "#FDECEC", color: "#A12020", borderColor: "#F5C6C6" }
      : { background: "#EDE7FF", color: "#4B2BC9", borderColor: "#D6CCFF" };

function Preview({ step, steps }: { step: CallStep; steps: CallStep[] }) {
  const i = steps.findIndex((s) => s.id === step.id);
  const n = i + 1, total = steps.length;
  const titleOf = (target: string | undefined) => {
    const t = resolveCallTarget(steps, i, target);
    return t === "end" ? "End of script" : steps[t].title || "Untitled section";
  };
  const choices = (step.choices || []).filter((c) => c.label.trim());
  const parts = step.body.split(/(\{\{\s*[A-Za-z0-9_]+\s*\}\})/g);
  return (
    <div className="overflow-hidden rounded-[18px] bg-white shadow-[0_12px_34px_rgba(16,16,20,.16)] ring-1 ring-black/5">
      <div className="px-3.5 py-2.5 text-white" style={{ background: "#101014" }}>
        <p className="text-[13px] font-bold leading-tight">Jamie Lopez</p>
        <p className="text-[11.5px] leading-tight text-white/60">(909) 555-0142</p>
      </div>
      <div className="flex items-center gap-2 border-b border-[#EEEEF2] px-3.5 py-2">
        <span className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: "#EDE7FF", color: "#4B2BC9" }}>{n} of {total}</span>
        <span className="truncate text-[14px] font-bold text-[#101014]">{step.title || "Untitled section"}</span>
      </div>
      <div className="space-y-3 px-4 py-3.5">
        {step.body.trim() && (
          <p className="whitespace-pre-wrap text-[15px] leading-[1.6] text-[#1B1B24]">
            {parts.map((part, i) => {
              const m = part.match(/^\{\{\s*([A-Za-z0-9_]+)\s*\}\}$/);
              if (!m) return <span key={i}>{part}</span>;
              const v = SAMPLE[m[1]];
              return v
                ? <span key={i} className="rounded px-1 font-semibold" style={{ background: "#EDE7FF", color: "#4B2BC9" }}>{v}</span>
                : <span key={i} className="rounded px-1 text-[13px]" style={{ border: "1px dashed #E0A3A3", color: "#B42318" }} title="This is not a token the script knows">{part}</span>;
            })}
          </p>
        )}
        {step.type === "quote" && (
          <div className="rounded-[14px] p-3" style={{ background: "#F6F5FA" }}>
            <p className="mb-2 text-[11.5px] text-[#6B6B7B]">Dogs, how often and ZIP are chosen here on the call. Sample result:</p>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-[12px] bg-white px-3 py-2.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B6B7B]">Per week</p>
                <p className="text-[26px] font-extrabold leading-tight text-[#101014]">$22.86</p>
              </div>
              <div className="rounded-[12px] px-3 py-2.5 text-white" style={{ background: "#101014" }}>
                <p className="text-[11px] font-bold uppercase tracking-wider text-white/60">Per month</p>
                <p className="text-[26px] font-extrabold leading-tight">$99</p>
              </div>
            </div>
          </div>
        )}
        {!step.body.trim() && step.type !== "quote" && <p className="text-sm text-gray-400">Nothing written yet.</p>}
        {choices.length > 0 && (
          <div>
            <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#6B6B7B]">Their answer</p>
            <div className="flex flex-wrap gap-2">
              {choices.map((c) => (
                <div key={c.id} className="min-w-[110px] flex-1 rounded-[12px] border px-3 py-2" style={answerTone(c.label)}>
                  <span className="block text-[14.5px] font-bold leading-tight">{c.label}</span>
                  <span className="mt-0.5 flex items-center gap-1 text-[11px] font-medium leading-tight opacity-80"><CornerDownRight className="h-3 w-3 flex-shrink-0" /><span className="truncate">{titleOf(c.goto)}</span></span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="flex items-center justify-between border-t border-[#EEEEF2] px-3.5 py-2.5 text-[13px]">
        <span className="rounded-[11px] border border-[#E3E3EA] px-3 py-1.5 font-semibold text-[#3A3A48]">Back</span>
        {choices.length > 0
          ? <span className="text-[12px] font-medium text-[#6B6B7B]">Pick their answer</span>
          : <span className="rounded-[11px] px-3.5 py-1.5 font-bold text-white" style={{ background: "#7C5CFC" }} title={`Goes to: ${titleOf(step.next)}`}>{resolveCallTarget(steps, i, step.next) === "end" ? "Finish" : "Next"}</span>}
      </div>
    </div>
  );
}

export function CallScriptEditor() {
  const [steps, setSteps] = useState<CallStep[] | null>(null);
  const [custom, setCustom] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const areas = useRef(new Map<string, HTMLTextAreaElement>());

  useEffect(() => {
    fetch("/api/admin/call-script")
      .then((r) => r.json())
      .then((d: { steps?: CallStep[]; custom?: boolean }) => {
        setSteps(d.steps || []);
        setCustom(!!d.custom);
        setSelected(d.steps?.[0]?.id ?? null);
      })
      .catch(() => setError("Couldn't load the call script. Refresh to try again."));
  }, []);

  // Don't lose edits to an accidental tab close.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!steps) {
    return <div className="dgs-card p-6 text-sm text-gray-500 inline-flex items-center gap-2">{error ? error : <><Loader2 className="w-4 h-4 animate-spin" /> Loading the call script…</>}</div>;
  }

  const change = (next: CallStep[]) => { setSteps(next); setDirty(true); setSaved(false); };
  const patch = (id: string, p: Partial<CallStep>) => change(steps.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= steps.length) return;
    const next = [...steps];
    [next[i], next[j]] = [next[j], next[i]];
    change(next);
  };
  const add = (type: CallStepType) => {
    const s: CallStep = type === "quote"
      ? { id: newId(), title: "Give the quote", type, body: "Pick their dogs and how often they want service, then read them the price." }
      : { id: newId(), title: "New section", type, body: "" };
    change([...steps, s]);
    setSelected(s.id);
    requestAnimationFrame(() => document.getElementById(`cs-${s.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
  };
  const remove = (s: CallStep) => {
    if (!confirm(`Remove the "${s.title}" section?`)) return;
    // Anything that pointed at the removed section goes back to "the next section".
    const next = steps.filter((x) => x.id !== s.id).map((x) => ({
      ...x,
      ...(x.choices ? { choices: x.choices.map((c) => (c.goto === s.id ? { ...c, goto: "" } : c)) } : {}),
      ...(x.next === s.id ? { next: undefined } : {}),
    }));
    change(next);
    if (selected === s.id) setSelected(next[0]?.id ?? null);
  };
  const setChoices = (id: string, choices: CallChoice[]) => patch(id, { choices: choices.length ? choices : undefined });
  const addYesNo = (s: CallStep) => setChoices(s.id, [...(s.choices || []), { id: newId(), label: "Yes", goto: "" }, { id: newId(), label: "No", goto: "" }]);
  const addChoice = (s: CallStep) => setChoices(s.id, [...(s.choices || []), { id: newId(), label: "", goto: "" }]);
  const patchChoice = (s: CallStep, cid: string, p: Partial<CallChoice>) => setChoices(s.id, (s.choices || []).map((c) => (c.id === cid ? { ...c, ...p } : c)));
  /** Sections whose answers or "then go to" point at this one, for the "Reached from" line. */
  const reachedFrom = (target: CallStep) => {
    const out: string[] = [];
    steps.forEach((s, i) => {
      if (s.id === target.id) return;
      for (const c of s.choices || []) if (c.goto === target.id) out.push(`${i + 1}. ${s.title || "Untitled"} → “${c.label || "answer"}”`);
      if (!s.choices?.length && s.next === target.id) out.push(`${i + 1}. ${s.title || "Untitled"}`);
    });
    return out;
  };
  /** The "goes to" dropdown for a section's answer or its Next button. */
  const targetSelect = (from: number, value: string, onChange: (v: string) => void, label: string) => {
    const following = steps[from + 1];
    return (
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} className={`${input} !w-auto min-w-0 flex-1 !py-1.5 text-[13px]`}>
        <option value="">{following ? `Next section (${from + 2}. ${following.title || "Untitled"})` : "Next section (end of script)"}</option>
        {steps.map((t, j) => (j === from ? null : <option key={t.id} value={t.id}>{j + 1}. {t.title || "Untitled"}</option>))}
        <option value={CALL_SCRIPT_END}>End of script</option>
      </select>
    );
  };

  const insertToken = (id: string, token: string) => {
    const el = areas.current.get(id);
    const s = steps.find((x) => x.id === id);
    if (!s) return;
    const snippet = `{{${token}}}`;
    const start = el?.selectionStart ?? s.body.length, end = el?.selectionEnd ?? s.body.length;
    patch(id, { body: s.body.slice(0, start) + snippet + s.body.slice(end) });
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + snippet.length, start + snippet.length); });
  };

  const save = async () => {
    setSaving(true); setError("");
    try {
      const res = await fetch("/api/admin/call-script", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ steps }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error || "Save failed");
      setSteps(d.steps); setCustom(true); setDirty(false); setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };
  const reset = async () => {
    if (!confirm("Replace your script with the starter script? Your sections will be removed.")) return;
    setSaving(true); setError("");
    try {
      const res = await fetch("/api/admin/call-script", { method: "DELETE" });
      const d = await res.json();
      if (!res.ok) throw new Error(d?.error || "Reset failed");
      setSteps(d.steps); setCustom(false); setDirty(false); setSaved(false); setSelected(d.steps?.[0]?.id ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Reset failed");
    } finally {
      setSaving(false);
    }
  };

  const sel = steps.find((s) => s.id === selected) ?? steps[0];
  const full = steps.length >= CALL_SCRIPT_LIMITS.steps;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_400px] gap-3.5 items-start">
      <div className="space-y-3.5">
        {/* Actions */}
        <div className="dgs-card p-3 flex flex-wrap items-center gap-2 sticky top-[76px] sm:top-[92px] z-10 shadow-[0_6px_18px_rgba(16,16,20,.08)]">
          <button type="button" onClick={() => add("script")} disabled={full} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50"><Plus className="w-3.5 h-3.5" /> Add section</button>
          <button type="button" onClick={() => add("quote")} disabled={full} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50"><Calculator className="w-3.5 h-3.5" /> Add quote calculator</button>
          <span className="text-xs text-gray-500">{steps.length} section{steps.length === 1 ? "" : "s"}{custom ? "" : " · starter script"}{dirty ? " · unsaved changes" : ""}</span>
          <span className="flex-1" />
          {custom && <button type="button" onClick={reset} disabled={saving} className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50"><RotateCcw className="w-3.5 h-3.5" /> Starter script</button>}
          <button type="button" onClick={save} disabled={saving || !dirty} className="inline-flex items-center gap-1.5 px-4 py-1.5 text-sm font-semibold rounded-lg bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-50">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : saved ? <Check className="w-4 h-4" /> : null} {saved ? "Saved" : "Save script"}
          </button>
        </div>
        {error && <p className="text-sm text-red-700">{error}</p>}

        {steps.length === 0 && (
          <div className="dgs-card p-8 text-center text-sm text-gray-500">The script has no sections, so the window won&apos;t show on leads. Add a section to start.</div>
        )}

        {steps.map((s, i) => (
          <div key={s.id} id={`cs-${s.id}`} onFocusCapture={() => setSelected(s.id)} onClick={() => setSelected(s.id)} className={`dgs-card p-4 sm:p-5 space-y-3 ${sel?.id === s.id ? "ring-2 ring-teal-500/60" : ""}`}>
            <div className="flex items-center gap-2">
              <span className="flex-shrink-0 w-7 h-7 rounded-full bg-teal-50 text-teal-700 text-xs font-bold flex items-center justify-center">{i + 1}</span>
              <input value={s.title} maxLength={CALL_SCRIPT_LIMITS.title} onChange={(e) => patch(s.id, { title: e.target.value })} placeholder="Section name" aria-label={`Section ${i + 1} name`} className={`${input} font-semibold`} />
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="p-2 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-30" title="Move up" aria-label="Move section up"><ArrowUp className="w-4 h-4" /></button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === steps.length - 1} className="p-2 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-30" title="Move down" aria-label="Move section down"><ArrowDown className="w-4 h-4" /></button>
              <button type="button" onClick={() => remove(s)} className="p-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50" title="Remove this section" aria-label="Remove section"><Trash2 className="w-4 h-4" /></button>
            </div>

            <div className="inline-flex rounded-lg border border-gray-200 p-0.5 text-xs font-semibold">
              {([["script", "Script text", MessageSquareText], ["quote", "Quote calculator", Calculator]] as const).map(([t, label, Icon]) => (
                <button key={t} type="button" onClick={() => patch(s.id, { type: t })} aria-pressed={s.type === t} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md ${s.type === t ? "bg-teal-600 text-white" : "text-gray-600 hover:bg-gray-50"}`}>
                  <Icon className="w-3.5 h-3.5" /> {label}
                </button>
              ))}
            </div>

            <div>
              <textarea
                ref={(el) => { if (el) areas.current.set(s.id, el); else areas.current.delete(s.id); }}
                value={s.body}
                maxLength={CALL_SCRIPT_LIMITS.body}
                onChange={(e) => patch(s.id, { body: e.target.value })}
                rows={Math.min(18, Math.max(4, s.body.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 78)), 0) + 1))}
                placeholder={s.type === "quote" ? "What to say or do around the quote (optional). The calculator shows under this text." : "What to say in this part of the call."}
                aria-label={`Section ${i + 1} text`}
                className={`${input} leading-relaxed`}
              />
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-gray-400">Insert:</span>
                {CALL_SCRIPT_TOKENS.map((t) => (
                  <button key={t.token} type="button" title={t.means} onClick={() => insertToken(s.id, t.token)} className="px-2 py-0.5 text-[11px] font-medium rounded-md border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 hover:text-navy-900">{t.label}</button>
                ))}
              </div>
              {s.type === "quote" && <p className="mt-2 text-xs text-gray-500">On the call, this section shows buttons for the number of dogs and how often, plus the ZIP, and then the weekly and monthly price from Sweep&amp;Go.</p>}
            </div>

            {/* If / then: answer buttons, or where Next goes */}
            <div className="rounded-[12px] border border-gray-200 bg-gray-50/60 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <GitBranch className="w-4 h-4 text-teal-700" />
                <span className="text-sm font-semibold text-navy-900">If / then</span>
                <span className="text-xs text-gray-500">{s.choices?.length ? "The caller clicks the lead's answer, and the script jumps to the section you pick." : "Ask a question here? Add the lead's possible answers and send each one to a different section."}</span>
              </div>

              {(s.choices || []).map((c) => (
                <div key={c.id} className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-gray-500">If they say</span>
                  <input value={c.label} maxLength={CALL_SCRIPT_LIMITS.choiceLabel} onChange={(e) => patchChoice(s, c.id, { label: e.target.value })} placeholder="Yes" aria-label="Answer" className={`${input} !w-[150px] !py-1.5 text-[13px] font-semibold`} />
                  <span className="text-xs font-medium text-gray-500">go to</span>
                  {targetSelect(i, c.goto, (v) => patchChoice(s, c.id, { goto: v }), `Where "${c.label || "this answer"}" goes`)}
                  <button type="button" onClick={() => setChoices(s.id, (s.choices || []).filter((x) => x.id !== c.id))} className="p-1.5 rounded-lg border border-gray-200 text-gray-500 hover:bg-white hover:text-red-600" title="Remove this answer" aria-label="Remove answer"><X className="w-3.5 h-3.5" /></button>
                </div>
              ))}

              <div className="flex flex-wrap items-center gap-2">
                {!s.choices?.length && <button type="button" onClick={() => addYesNo(s)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 text-white hover:bg-teal-700"><Plus className="w-3.5 h-3.5" /> Yes / No</button>}
                <button type="button" onClick={() => addChoice(s)} disabled={(s.choices?.length || 0) >= CALL_SCRIPT_LIMITS.choices} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"><Plus className="w-3.5 h-3.5" /> {s.choices?.length ? "Add another answer" : "Custom answer"}</button>
              </div>

              {!s.choices?.length && (
                <div className="flex flex-wrap items-center gap-2 border-t border-gray-200 pt-2.5">
                  <span className="text-xs font-medium text-gray-500">With no answers, Next goes to</span>
                  {targetSelect(i, s.next || "", (v) => patch(s.id, { next: v || undefined }), "Where Next goes")}
                </div>
              )}

              {reachedFrom(s).length > 0 && <p className="text-xs text-gray-500"><span className="font-medium text-gray-600">Reached from:</span> {reachedFrom(s).join(" · ")}</p>}
            </div>
          </div>
        ))}
      </div>

      {/* Preview */}
      <div className="xl:sticky xl:top-[92px] space-y-2">
        <p className="text-xs font-semibold text-gray-500 px-1">How the selected section looks on a call (sample lead)</p>
        {sel ? <Preview step={sel} steps={steps} /> : <div className="dgs-card p-6 text-sm text-gray-500">Select a section to preview it.</div>}
        <p className="text-xs text-gray-500 px-1">The window appears on quote, ad, Instagram and canvasser lead pages. When a lead is missing a detail, the script shows it in brackets, like [city], so you know to ask.</p>
      </div>
    </div>
  );
}
