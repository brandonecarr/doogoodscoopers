"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Zap, Check } from "lucide-react";

// "Start now" for a drip recipient who is waiting on their next message: skips the
// rest of the wait. The drip cron sends it on its next run (about a minute), and
// the following message's delay counts from that send.
export function RecipientStartNowButton({ campaignId, recipientId, timeZone }: { campaignId: string; recipientId: string; timeZone: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [queued, setQueued] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/campaigns/${campaignId}/recipients/${recipientId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start_now" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(data?.error || "Couldn't start this contact. Try again.");
        return;
      }
      if (data.heldForTextingHours) {
        const when = new Date(data.sendAt).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone, timeZoneName: "short" });
        alert(`It's outside texting hours, so this text goes out when they open: ${when}.`);
      } else {
        setQueued(true);
      }
      router.refresh(); // show the new "Next" time; a minute later, the sent message
      setTimeout(() => router.refresh(), 75_000);
    } finally {
      setBusy(false);
    }
  };

  if (queued) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-teal-700" title="The message goes out within about a minute">
        <Check className="w-3 h-3" />
        Sending
      </span>
    );
  }

  return (
    <button
      onClick={run}
      disabled={busy}
      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border border-teal-200 text-teal-700 hover:bg-teal-50 disabled:opacity-50 whitespace-nowrap"
      title="Skip the wait and send this contact's next message now. The message after it then counts down from this send."
    >
      {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Zap className="w-3 h-3" />}
      Start now
    </button>
  );
}
