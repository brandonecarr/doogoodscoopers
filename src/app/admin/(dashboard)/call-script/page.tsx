import { PhoneCall } from "lucide-react";
import { PageHero } from "@/components/admin/PageHero";
import { CallScriptEditor } from "@/components/admin/CallScriptEditor";

export const dynamic = "force-dynamic";

/** The phone call script shown in the floating window on a lead's page. */
export default function CallScriptPage() {
  return (
    <div className="space-y-3.5 pb-20 lg:pb-0">
      <PageHero
        title="Call script"
        subtitle="The step-by-step script that floats on a lead's page while you're on the phone. Add, remove, reorder and rewrite its sections here."
        icon={<div className="w-11 h-11 rounded-[13px] flex items-center justify-center" style={{ background: "linear-gradient(150deg,#C4B5FD,#7C5CFC)" }}><PhoneCall className="w-[22px] h-[22px] text-white" /></div>}
        backHref="/admin/leads"
      />
      <CallScriptEditor />
    </div>
  );
}
