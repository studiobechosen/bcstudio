// Be Chosen Studio – email engine (Resend).
//  • POST {action:"run"} with header x-notify-secret  -> called every 5 min by pg_cron: sends new-content, 2h, 15min, daily overdue (max 7 days) emails and weekly nudges, in each client's own time zone
//  • POST {action:"forgot", email, origin}              -> public: sends a password-reset link
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-notify-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const FROM = Deno.env.get("EMAIL_FROM") || "Be Chosen Studio <app@bechosen.studio>";
const APP_URL = Deno.env.get("APP_URL") || "https://app.bechosen.studio";
const ALLOWED_ORIGINS = [APP_URL, "https://app.bechosen.studio", "https://beechosen.vercel.app"];
const TEAL = "#0B4F4A";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const LABEL: Record<string, string> = { reel: "Reel", post: "Post", carousel: "Carousel" };

// Business WhatsApp number shown in the "need help?" emails (set env WHATSAPP_NUMBER or edit here)
const WHATSAPP = Deno.env.get("WHATSAPP_NUMBER") || "+44 7862 600769";
const tzName = (tz: string) => (tz === "Asia/Karachi" ? "Pakistan time" : "UK time");
const fmtWhen = (due: string, tz = "Europe/London") => {
  const d = new Date(due);
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).format(d).replace(/\s/g, "").toLowerCase();
  return { day, time };
};

function layout(opts: { preheader: string; heading: string; body: string; button?: [string, string]; foot?: string }) {
  const btn = opts.button
    ? `<p style="margin:26px 0 6px"><a href="${esc(opts.button[1])}" style="background:${TEAL};color:#fff;text-decoration:none;padding:13px 22px;border-radius:10px;font-weight:600;font-size:15px;display:inline-block">${esc(opts.button[0])}</a></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#f4f4f1;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f2937">
<span style="display:none;opacity:0;height:0;overflow:hidden">${esc(opts.preheader)}</span>
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 14px">
<table width="100%" style="max-width:520px;background:#fff;border-radius:16px;border:1px solid #e6e6e1" cellpadding="0" cellspacing="0"><tr><td style="padding:30px 28px">
<div style="font-size:17px;font-weight:700;color:${TEAL};letter-spacing:-.2px;margin-bottom:22px">BeChosenStudio</div>
<h1 style="font-size:21px;line-height:1.3;margin:0 0 12px;color:#111">${opts.heading}</h1>
<div style="font-size:15px;line-height:1.6;color:#374151">${opts.body}</div>${btn}
</td></tr></table>
<p style="font-size:12px;color:#9ca3af;margin:16px 0 0;max-width:520px;line-height:1.5">${opts.foot ?? "You get these emails because Be Chosen Studio manages your social media. You can switch reminders off in the app under Account."}</p>
</td></tr></table></body></html>`;
}

async function send(to: string, subject: string, html: string) {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) throw new Error("RESEND_API_KEY is not set");
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], subject, html }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 300)}`);
}

const itemLine = (r: any) => {
  const w = fmtWhen(r.due, r.tz);
  return `<div style="border:1px solid #e6e6e1;border-radius:12px;padding:12px 14px;margin:10px 0"><div style="font-weight:600;color:#111">${esc(r.title || LABEL[r.type])}</div><div style="font-size:13px;color:#6b7280;margin-top:3px">${LABEL[r.type] ?? ""} · ${esc(w.day)} at <b>${esc(w.time)}</b> (${tzName(r.tz)})</div></div>`;
};

function nudgeEmail(c: any) {
  const n = c.waiting || 0;
  const help = WHATSAPP
    ? `<p style="margin:14px 0 0">Need your login or any help? Message us on WhatsApp: <b>${esc(WHATSAPP)}</b>.</p>`
    : `<p style="margin:14px 0 0">Need your login or any help? Just reply to this email or contact your Be Chosen Studio team.</p>`;
  return {
    subject: "Your content is ready and waiting for you",
    html: layout({
      preheader: "Your content is ready in your app", heading: "Your content is ready",
      body: `<p style="margin:0 0 6px">Hi ${esc(c.business_name)},</p><p style="margin:0">${n > 1 ? `You have <b>${n} pieces of content</b> ready` : "Your content is ready"} in your Be Chosen Studio app, but nothing has been posted yet. Please open the app, download it and post it. It only takes a minute.</p>${help}`,
      button: ["Open my content", APP_URL],
      foot: "You’ll get this reminder once a week while content is waiting. It stops as soon as you post something.",
    }),
  };
}

function buildEmail(kind: string, rows: any[]) {
  const r = rows[0];
  const w = fmtWhen(r.due, r.tz);
  const dayN = /^od\d$/.test(kind) ? Number(kind.slice(2)) : 0;
  if (dayN) kind = "overdue";
  const name = esc(r.business_name);
  if (kind === "new") {
    const n = rows.length;
    return {
      subject: n === 1 ? `New ${LABEL[r.type]?.toLowerCase()} ready: ${r.title || "your content"}` : `${n} new pieces of content are ready for you`,
      html: layout({
        preheader: `${n} new ${n === 1 ? "item" : "items"} added to your calendar`,
        heading: n === 1 ? "New content is ready" : `${n} new items are ready`,
        body: `<p style="margin:0 0 6px">Hi ${name}, we’ve added new content to your calendar. Each one shows the best time to post.</p>${rows.map(itemLine).join("")}`,
        button: ["Open my content", APP_URL],
      }),
    };
  }
  const head = { r2h: "Coming up in 2 hours", r15m: "Time to post in 15 minutes", overdue: "This one is overdue" }[kind]!;
  const lead = {
    r2h: `Your ${LABEL[r.type]?.toLowerCase()} is due to be posted today at <b>${esc(w.time)}</b>. Download it and copy the caption now so you’re ready.`,
    r15m: `Your ${LABEL[r.type]?.toLowerCase()} should go live at <b>${esc(w.time)}</b>, that’s in about 15 minutes. Open the app, download and copy the caption.`,
    overdue: `This ${LABEL[r.type]?.toLowerCase()} was due on ${esc(w.day)} at <b>${esc(w.time)}</b> and hasn’t been marked as posted. If you already posted it, just open the app and tap <b>Mark as posted</b> so we stop reminding you.${dayN ? ` We’ll keep a gentle reminder going for up to 7 days.` : ""}`,
  }[kind]!;
  return {
    subject: { r2h: `In 2 hours: ${r.title || LABEL[r.type]}`, r15m: `In 15 minutes: ${r.title || LABEL[r.type]}`, overdue: `Overdue: ${r.title || LABEL[r.type]}` }[kind]!,
    html: layout({
      preheader: head, heading: head,
      body: `<p style="margin:0 0 6px">Hi ${name},</p><p style="margin:0">${lead}</p>${itemLine(r)}`,
      button: [kind === "overdue" ? "Open and mark as posted" : "Open this post", `${APP_URL}/#/p/${r.post_id}`],
    }),
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }

  try {
    /* ---------- password reset (public) ---------- */
    if (body.action === "forgot") {
      const email = String(body.email || "").trim().toLowerCase();
      const origin = ALLOWED_ORIGINS.includes(String(body.origin)) ? String(body.origin) : APP_URL;
      if (!/^\S+@\S+\.\S+$/.test(email)) return json({ ok: true });
      const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email });
      const th = data?.properties?.hashed_token;
      if (!error && th) {
        await send(email, "Reset your Be Chosen Studio password", layout({
          preheader: "Choose a new password", heading: "Reset your password",
          body: "<p style=\"margin:0\">We received a request to reset the password for your Be Chosen Studio account. Tap the button to choose a new one. The link works once and expires soon.</p><p style=\"margin:14px 0 0;color:#6b7280;font-size:13px\">Didn’t ask for this? You can safely ignore this email.</p>",
          button: ["Choose a new password", `${origin}/#/reset?th=${encodeURIComponent(th)}`],
          foot: "This message was sent by Be Chosen Studio.",
        }));
      }
      return json({ ok: true }); // same answer whether or not the account exists
    }

    /* ---------- scheduled run (cron) ---------- */
    if (body.action === "run") {
      const { data: secret } = await admin.rpc("notify_secret");
      if (!secret || req.headers.get("x-notify-secret") !== secret) return json({ error: "Forbidden" }, 403);
      const { data: queue, error } = await admin.rpc("notify_queue");
      if (error) return json({ error: error.message }, 500);
      const rows = (queue ?? []) as any[];
      const groups = new Map<string, any[]>();
      for (const r of rows) {
        const key = r.kind === "new" ? `new|${r.client_id}` : `${r.kind}|${r.post_id}`;
        (groups.get(key) ?? groups.set(key, []).get(key)!).push(r);
      }
      let sent = 0; const failed: string[] = [];
      for (const [key, g] of groups) {
        const kind = key.split("|")[0];
        try {
          const m = buildEmail(kind, g);
          await send(g[0].to_email, m.subject, m.html);
          await admin.from("notif_log").upsert(g.map((r) => ({ post_id: r.post_id, kind })), { onConflict: "post_id,kind", ignoreDuplicates: true });
          sent++;
          await sleep(600);
        } catch (e) { failed.push(`${key}: ${(e as Error).message}`); }
      }
      // weekly nudge for customers who never posted or copied anything
      let nudged = 0;
      try {
        const { data: nq } = await admin.rpc("nudge_queue");
        for (const c of (nq ?? []) as any[]) {
          try {
            const m = nudgeEmail(c);
            await send(c.to_email, m.subject, m.html);
            await admin.from("client_nudges").insert({ client_id: c.client_id });
            nudged++; await sleep(600);
          } catch (e) { failed.push(`nudge ${c.client_id}: ${(e as Error).message}`); }
        }
      } catch (e) { failed.push(`nudge_queue: ${(e as Error).message}`); }
      return json({ ok: true, queued: groups.size, sent, nudged, failed });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
