/**
 * Rebuilds the "5,000 yards. Thank you." handoff (~/Downloads/DGS-5000-Yards-Email.html)
 * block by block as a designer v2 design, like the Halloween customer email.
 * Handoff designs are never imported from HTML.
 *
 *   node --env-file=.env --import=tsx scripts/email-designs/build-5000-yards.ts          # writes public/dev-samples/5000-yards.{json,html}
 *   node --env-file=.env --import=tsx scripts/email-designs/build-5000-yards.ts --apply  # also creates/updates the EmailTemplate
 */
import fs from "fs";
import path from "path";
import { uid, spacing, type Design, type Section, type Column, type Block, type TextStyle, type Border } from "../../src/lib/email-designer/model";
import { renderDesign } from "../../src/lib/email-designer/render";

const LOGO = "https://oxorxznxhwdortpblfke.supabase.co/storage/v1/object/public/email-assets/1785365602957-img_3787.png";
const ARIAL = "Arial, Helvetica, sans-serif";
const GEORGIA = "Georgia, 'Times New Roman', serif";
const INK = "#0B1B2B", BODY = "#3D5265", MUTED = "#8497A8", BLUE = "#008EFF", MINT = "#9CD5CF", MINT_TINT = "#E7F1F3", PAGE = "#F6FAFB", CARD_BORDER = "#E1E9EC", NAVY_BODY = "#B9C6D0", BLUE_BODY = "#E6F4FF";
const border = (sides?: Border["sides"]): Border => ({ size: 1, color: CARD_BORDER, style: "solid", ...(sides ? { sides } : {}) });

const base = (name?: string) => ({ id: uid(), name, padding: spacing(0), margin: spacing(0), background: null as string | null, radius: 0, border: null as Border | null, visibility: "all" as const, condition: null });
const text = (name: string, html: string, style: TextStyle, align: "left" | "center" | "right" = "left", padding = spacing(0)): Block => ({ ...base(name), type: "text", html, align, style, padding });
const title = (name: string, html: string, style: TextStyle, align: "left" | "center" | "right" = "left", padding = spacing(0)): Block => ({ ...base(name), type: "title", html, level: 1, align, style, padding });
const column = (blocks: Block[], width = 100, extra: Partial<Column> = {}): Column => ({ ...base(), width, vAlign: "top", blocks, ...extra });
const section = (name: string, columns: Column[], extra: Partial<Section> = {}): Section => ({ ...base(name), columns, vAlign: "top", columnGap: 0, fullWidthBg: false, stackOnMobile: true, ...extra });

const eyebrow = (color: string, size = 12, tracking = 2.5, lh = 16): TextStyle => ({ font: ARIAL, size, color, bold: true, uppercase: true, lineHeight: lh / size, letterSpacing: tracking });

// The short blue rule under "Yards cleaned": a fixed 60×2 bar (the divider block only sizes in %).
const RULE = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;"><tr><td width="60" height="2" bgcolor="${BLUE}" style="width:60px;height:2px;background-color:${BLUE};font-size:0;line-height:0;">&nbsp;</td></tr></table>`;

const design: Design = {
  version: 2,
  styles: {
    bodyWidth: 600, pageBg: PAGE, bodyBg: PAGE, bodyPadding: spacing(28, 12), bodyRadius: 0, viewInBrowser: false,
    preheader: "We just cleaned our 5,000th yard. Thank you for being part of it, {{firstName}}.",
    text: {
      paragraph: { font: ARIAL, size: 16, color: BODY, lineHeight: 1.5625, bold: false, letterSpacing: 0 },
      title1: { font: GEORGIA, size: 34, color: INK, lineHeight: 40 / 34, bold: true, letterSpacing: -0.5 },
      title2: { font: GEORGIA, size: 28, color: INK, lineHeight: 1.25, bold: true, letterSpacing: -0.3 },
      title3: { font: ARIAL, size: 21, color: INK, lineHeight: 1.333, bold: true, letterSpacing: 0 },
    },
    link: { color: BLUE, bold: true, italic: false, underline: false },
    button: { font: ARIAL, size: 16, color: "#FFFFFF", bg: BLUE, radius: 14, bold: true, width: null, inner: spacing(16, 30), borderSize: 0, borderColor: BLUE },
  },
  sections: [
    // Brand bar: the real logo (280px, like the other emails), phone on the right for desktop.
    section("Brand bar", [
      column([{ ...base("Logo"), type: "logo", src: LOGO, alt: "DooGoodScoopers", href: "https://doogoodscoopers.com", width: 280, align: "left" }], 60, { vAlign: "middle" }),
      column([text("Phone", `<a href="tel:9093663744" style="color:${BLUE};font-weight:bold;text-decoration:none">(909) 366-3744</a>`, { font: ARIAL, size: 13, color: BLUE, bold: true, lineHeight: 2 }, "right")], 40, { vAlign: "middle", visibility: "desktop", name: "Phone (desktop only)" }),
    ], { vAlign: "middle", stackOnMobile: false, padding: spacing(0, 8, 18, 8) }),

    // Hero: the navy card with the big number.
    section("Hero (navy)", [column([
      text("Eyebrow", "A big one for us", eyebrow(MINT), "center"),
      text("Big number", "5,000", { font: GEORGIA, size: 96, color: "#FFFFFF", bold: true, lineHeight: 100 / 96, letterSpacing: -2, mobileSize: 72 }, "center", spacing(14, 0, 0, 0)),
      text("Yards cleaned", "Yards cleaned", eyebrow(MINT, 13, 3, 18), "center", spacing(6, 0, 0, 0)),
      { ...base("Blue rule"), type: "html", html: RULE, padding: spacing(22, 0, 0, 0) },
      title("Headline", "Thank you, {{firstName}}.", { color: "#FFFFFF" }, "center", spacing(22, 0, 0, 0)),
      text("Subhead", "We couldn't have hit this without you and your dogs.", { font: ARIAL, size: 17, color: NAVY_BODY, lineHeight: 26 / 17 }, "center", spacing(12, 0, 0, 0)),
    ])], { background: INK, radius: 22, padding: spacing(44, 40, 40, 40) }),

    // The thank-you message.
    section("Message card", [column([
      text("Message", `When we started DooGoodScoopers in 2024, it was just the two of us, hoping people would trust us with their backyards.<br><br>We just cleaned our 5,000th yard. Every one of those visits was a gate someone left open for us, a dog who got used to seeing us, and a family who decided they had better things to do on a Saturday.<br><br><span style="color:${INK};font-weight:bold">You're a big part of that number. Thank you for trusting a local family business with your yard.</span>`, { font: ARIAL, size: 16, color: BODY, lineHeight: 1.5625 }),
    ])], { background: "#FFFFFF", border: border(), radius: 22, margin: spacing(16, 0, 0, 0), padding: spacing(34, 40, 36, 40) }),

    // Two cards, side by side; stack with a 12px gap on phones.
    section("Two cards", [
      column([
        text("New Year eyebrow", "Happy New Year", eyebrow(INK, 12, 2)),
        text("New Year title", "Here's to a clean start in the new year", { font: ARIAL, size: 17, color: "#FFFFFF", bold: true, lineHeight: 24 / 17 }, "left", spacing(8, 0, 0, 0)),
        text("New Year body", "From our family to yours, thank you for a great year. We'll keep showing up, same day, every week.", { font: ARIAL, size: 14, color: BLUE_BODY, lineHeight: 22 / 14 }, "left", spacing(6, 0, 0, 0)),
      ], 50, { name: "Happy New Year (blue)", background: BLUE, radius: 18, padding: spacing(24) }),
      column([
        text("Cities eyebrow", "Where we scoop", eyebrow(BLUE, 12, 2)),
        text("Cities title", "29 cities and counting", { font: ARIAL, size: 17, color: INK, bold: true, lineHeight: 24 / 17 }, "left", spacing(8, 0, 0, 0)),
        text("Cities body", "From the Inland Empire to the High Desert, 5,000 yards have been cleared one backyard at a time.", { font: ARIAL, size: 14, color: BODY, lineHeight: 22 / 14 }, "left", spacing(6, 0, 0, 0)),
      ], 50, { name: "Where we scoop (mint)", background: MINT_TINT, radius: 18, padding: spacing(24) }),
    ], { columnGap: 16, stackGap: 12, margin: spacing(16, 0, 0, 0) }),

    // Referral card.
    section("Referral card", [column([
      text("Referral title", "Help us get to 10,000", { font: ARIAL, size: 21, color: INK, bold: true, lineHeight: 28 / 21 }, "center"),
      text("Referral body", "Refer a friend and you both get $25 when they sign up.", { font: ARIAL, size: 15, color: BODY, lineHeight: 23 / 15 }, "center", spacing(8, 0, 0, 0)),
      { ...base("Share the Scoop button"), type: "button", label: "Share the Scoop →", href: "https://doogoodscoopers.com/sng/refer-a-friend/", align: "center", style: {}, width: null, widthUnit: "px", inner: spacing(16, 30), buttonBorder: null, padding: spacing(18, 0, 0, 0) },
    ])], { background: "#FFFFFF", border: border(), radius: 22, margin: spacing(16, 0, 0, 0), padding: spacing(30, 40, 34, 40) }),

    // Sign-off.
    section("Sign-off", [column([
      text("Sign-off", `Here's to the next 5,000. Give the dogs a treat from us.<br><span style="color:${INK};font-weight:bold">Brandon, Valerie and the DooGoodScoopers team</span>`, { font: ARIAL, size: 15, color: BODY, lineHeight: 23 / 15 }, "center"),
    ])], { padding: spacing(28, 24, 8, 24) }),

    // Footer.
    section("Footer", [column([
      text("Footer", `DooGoodScoopers &middot; 11799 Sebastian Way, Suite 103, Rancho Cucamonga, CA 91730<br>You're receiving this because you're a DooGoodScoopers customer.<br><a href="{{unsubscribeUrl}}" style="color:${MUTED};font-weight:normal;text-decoration:underline">Unsubscribe</a> &nbsp;&middot;&nbsp; <a href="https://doogoodscoopers.com/privacy-policy/" style="color:${MUTED};font-weight:normal;text-decoration:underline">Privacy Policy</a>`, { font: ARIAL, size: 12, color: MUTED, lineHeight: 1.5 }, "center"),
    ])], { border: border(["top"]), padding: spacing(22, 24, 10, 24) }),
  ],
};

async function main() {
  const html = renderDesign(design);
  const out = path.join(process.cwd(), "public/dev-samples");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "5000-yards.json"), JSON.stringify(design, null, 2));
  fs.writeFileSync(path.join(out, "5000-yards.html"), html);
  console.log(`rendered ${html.length} chars → public/dev-samples/5000-yards.{json,html}`);

  if (process.argv.includes("--apply")) {
    const { default: prisma } = await import("../../src/lib/prisma");
    const name = "5,000 yards. Thank you. (customers)";
    const existing = await prisma.emailTemplate.findFirst({ where: { name }, select: { id: true } });
    const data = { name, subject: "5,000 yards. Thank you.", html, designJson: design as object, category: "Milestone", adminEmail: "brandonecarr@gmail.com" };
    const row = existing
      ? await prisma.emailTemplate.update({ where: { id: existing.id }, data })
      : await prisma.emailTemplate.create({ data });
    console.log(`${existing ? "updated" : "created"} EmailTemplate ${row.id}`);
    await prisma.$disconnect();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
