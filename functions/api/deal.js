// Cloudflare Pages Function — بيشتغل على /api/deal
// لينك الترحيب بعد التعاقد + حدث Purchase لميتا.
//   action "create"  : من صفحة deal.html — بيعمل لينك خاص بالدكتور (محتاج كلمة السر)
//   action "confirm" : من صفحة thank-you.html — لما الدكتور يفتح اللينك بيتبعت Purchase لميتا و n8n
// الإعدادات في Cloudflare → Settings → Variables and Secrets:
//   DEAL_SECRET       (Secret) كلمة سر طويلة: بتكتبها في deal.html، وبيتوقّع بيها كل لينك
//   META_CAPI_TOKEN   (Secret) نفس توكن الـ Conversions API
//   N8N_WEBHOOK_URL   (Secret) نفس لينك n8n

const DEFAULT_PIXEL_ID = "2530287744123204";
const PLANS = {
  content: { name: "باقة المحتوى", value: 10000 },
  ads: { name: "باقة المحتوى والإعلانات", value: 15000 },
  full: { name: "باقة العيادة الكاملة", value: 18000 },
};
const LINK_DAYS = 30; // اللينك بيفضل شغال المدة دي

const enc = new TextEncoder();
const clip = (v, n) => String(v == null ? "" : v).slice(0, n);
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha = async (v) => hex(await crypto.subtle.digest("SHA-256", enc.encode(String(v))));

async function sign(secret, text) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(text))).slice(0, 32);
}
function same(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const b64e = (s) => btoa(String.fromCharCode(...enc.encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64d = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));

function normPhone(raw) {
  let p = String(raw || "")
    .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d))
    .replace(/\D/g, "");
  if (p.startsWith("00")) p = p.slice(2);
  if (p.length === 11 && p.startsWith("01")) p = "2" + p;
  else if (p.length === 10 && p.startsWith("1")) p = "20" + p;
  return p;
}
function post(url, payload) {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(6000),
  });
}
function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  const self = new URL(request.url).origin;
  if (origin && origin !== self) return json(403, { ok: false });
  if (!env.DEAL_SECRET) return json(503, { ok: false, error: "DEAL_SECRET مش متضاف في إعدادات Cloudflare" });

  let d = null;
  try { d = JSON.parse(clip(await request.text(), 20000)); } catch (_) {}
  if (!d || typeof d !== "object") return json(400, { ok: false });

  /* ---- 1) إبراهيم بيعمل لينك لدكتور مضى ---- */
  if (d.action === "create") {
    if (!same(await sha(clip(d.secret, 200)), await sha(env.DEAL_SECRET))) {
      return json(401, { ok: false, error: "كلمة السر غلط" });
    }
    const phone = normPhone(d.phone);
    if (phone.length < 10 || phone.length > 15) return json(400, { ok: false, error: "رقم الواتساب مش صحيح" });
    const plan = PLANS[d.plan];
    if (!plan) return json(400, { ok: false, error: "اختار الباقة" });
    const paid = Number(d.value);
    const value = paid > 0 && paid < 1000000 ? Math.round(paid) : plan.value;
    const body = b64e(JSON.stringify({ p: phone, n: clip(d.name, 60).trim(), k: d.plan, v: value, t: Date.now() }));
    const token = body + "." + (await sign(env.DEAL_SECRET, body));
    return json(200, { ok: true, link: self + "/thank-you.html?d=" + token, plan: plan.name, value });
  }

  /* ---- 2) الدكتور فتح اللينك ---- */
  if (d.action === "confirm") {
    const [body, sig] = clip(d.token, 2000).split(".");
    if (!body || !sig || !same(sig, await sign(env.DEAL_SECRET, body))) return json(403, { ok: false });
    let deal = null;
    try { deal = JSON.parse(b64d(body)); } catch (_) {}
    if (!deal || !PLANS[deal.k]) return json(403, { ok: false });
    if (Date.now() - deal.t > LINK_DAYS * 86400000) return json(410, { ok: false });

    const plan = PLANS[deal.k];
    const eventId = "purchase_" + sig;
    const jobs = { capi: "skipped", n8n: "skipped" };
    const work = [];

    // first = أول مرة اللينك يتفتح على الجهاز ده، عشان الحدث ما يتكررش
    if (d.first === true) {
      const hashed = await sha(deal.p);
      const user_data = { ph: [hashed], external_id: [hashed], country: [await sha("eg")] };
      const first = deal.n.split(/\s+/)[0];
      if (first) user_data.fn = [await sha(first.toLowerCase())];
      const ip = request.headers.get("CF-Connecting-IP") || "";
      const ua = clip(request.headers.get("User-Agent"), 500);
      if (ip) user_data.client_ip_address = ip;
      if (ua) user_data.client_user_agent = ua;
      if (/^fb\.\d\.\d+\./.test(d.fbp || "")) user_data.fbp = clip(d.fbp, 200);
      if (/^fb\.\d\.\d+\./.test(d.fbc || "")) user_data.fbc = clip(d.fbc, 500);

      if (env.META_CAPI_TOKEN) {
        const payload = {
          data: [{
            event_name: "Purchase",
            event_time: Math.floor(Date.now() / 1000),
            event_id: eventId,
            action_source: "website",
            event_source_url: self + "/thank-you.html",
            user_data,
            custom_data: { currency: "EGP", value: deal.v, content_name: deal.k },
          }],
          access_token: env.META_CAPI_TOKEN,
        };
        if (env.META_TEST_EVENT_CODE) payload.test_event_code = env.META_TEST_EVENT_CODE;
        work.push(
          post("https://graph.facebook.com/" + (env.META_PIXEL_ID || DEFAULT_PIXEL_ID) + "/events", payload)
            .then(async (r) => {
              jobs.capi = r.ok ? "sent" : "error_" + r.status;
              if (!r.ok) console.error("CAPI", r.status, clip(await r.text(), 500));
            })
            .catch((e) => { jobs.capi = "failed"; console.error("CAPI", e && e.name); })
        );
      }
      if (env.N8N_WEBHOOK_URL) {
        work.push(
          post(env.N8N_WEBHOOK_URL, {
            event: "Purchase", event_id: eventId, name: deal.n, phone: deal.p,
            plan: deal.k, plan_name: plan.name, value: deal.v, ts: new Date().toISOString(),
          })
            .then((r) => { jobs.n8n = r.ok ? "sent" : "error_" + r.status; })
            .catch((e) => { jobs.n8n = "failed"; console.error("n8n", e && e.name); })
        );
      }
      await Promise.all(work);
    }
    return json(200, {
      ok: true, name: deal.n, plan: plan.name, value: deal.v, event_id: eventId,
      capi: jobs.capi, n8n: jobs.n8n,
    });
  }

  return json(400, { ok: false });
}

export function onRequest() {
  return json(405, { ok: false });
}
