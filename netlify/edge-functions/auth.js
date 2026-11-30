// Login e senha para todo o site (páginas, arquivos e /api/*).
// Variáveis de ambiente (Netlify > Site configuration > Environment variables):
//   SITE_USER, SITE_PASSWORD, SESSION_SECRET (texto longo aleatório)
const COOKIE = "if_session";
const DAY = 60 * 60 * 24;
const SHORT_AGE = DAY;       // sem marcar: 1 dia
const LONG_AGE = DAY * 90;   // "manter conectado": 90 dias
const enc = new TextEncoder();

const env = (k) => (typeof Netlify !== "undefined" ? Netlify.env.get(k) : undefined);

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}

function safeEqual(a, b) {
  const x = enc.encode(String(a)), y = enc.encode(String(b));
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
}

async function makeToken(secret, user, age) {
  const exp = Math.floor(Date.now() / 1000) + age;
  const body = `${user}.${exp}`;
  return `${b64(enc.encode(body))}.${await hmac(secret, body)}`;
}

async function validToken(secret, token) {
  if (!token || !token.includes(".")) return false;
  const [p, sig] = token.split(".");
  let body;
  try { body = atob(p.replace(/-/g, "+").replace(/_/g, "/")); } catch (e) { return false; }
  if (!safeEqual(await hmac(secret, body), sig)) return false;
  const exp = parseInt(body.split(".").pop(), 10);
  return Number.isFinite(exp) && exp > Date.now() / 1000;
}

function getCookie(req, name) {
  const m = (req.headers.get("cookie") || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]+)"));
  return m ? m[1] : "";
}

const loginPage = (err) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Entrar · Italiano Fácil</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Barlow:wght@600;800;900&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px;font-family:Inter,sans-serif;color:#f1f7f3;background-color:#0B1F16;background-image:radial-gradient(900px 600px at 12% 0%,rgba(79,169,138,.34),transparent 70%),radial-gradient(800px 500px at 92% 10%,rgba(124,154,62,.18),transparent 70%),radial-gradient(900px 700px at 80% 100%,rgba(47,107,79,.30),transparent 72%)}
.card{width:100%;max-width:380px;padding:34px 30px;border-radius:26px;background:linear-gradient(180deg,rgba(255,255,255,.07),rgba(255,255,255,.03));border:1px solid rgba(255,255,255,.1);box-shadow:0 24px 60px rgba(0,0,0,.4)}
h1{font-family:Barlow,sans-serif;font-weight:900;font-size:30px;letter-spacing:-1px;margin:0 0 4px}p{margin:0 0 22px;color:#a9c0b3;font-size:14px}
label{display:block;font-size:12px;font-weight:600;color:#a9c0b3;margin:14px 0 6px;text-transform:uppercase;letter-spacing:.06em}
input{width:100%;padding:13px 14px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(0,0,0,.25);color:#fff;font-size:15px;font-family:inherit;outline:none}
input:focus{border-color:#6edca0;box-shadow:0 0 0 3px rgba(110,220,160,.18)}
button{width:100%;margin-top:22px;padding:14px;border:0;border-radius:100px;background:linear-gradient(120deg,#4FA98A,#6fcf97);color:#06130c;font-weight:800;font-size:15px;font-family:Barlow,sans-serif;cursor:pointer}
.keep{display:flex;align-items:center;gap:8px;text-transform:none;letter-spacing:0;font-size:13px;font-weight:500;margin-top:16px}.keep input{width:auto}
.err{margin-top:16px;padding:10px 12px;border-radius:10px;background:rgba(224,82,82,.15);color:#ffb4b4;font-size:13px}
</style></head><body><form class="card" method="post" action="/login" autocomplete="on">
<h1>Italiano Fácil</h1><p>Painel de métricas · acesso restrito</p>
<label for="u">Usuário</label><input id="u" name="user" autocomplete="username" required autofocus>
<label for="p">Senha</label><input id="p" name="password" type="password" autocomplete="current-password" required>
<label class="keep"><input type="checkbox" name="keep" value="1"> Manter conectado neste computador</label>
<button type="submit">Entrar</button>${err ? `<div class="err">${err}</div>` : ""}</form></body></html>`;

const html = (body, status = 200, extra = {}) => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...extra } });

export default async (request, context) => {
  const user = env("SITE_USER"), pass = env("SITE_PASSWORD"), secret = env("SESSION_SECRET");
  if (!user || !pass || !secret || secret.length < 16) {
    return html("<h1>Acesso bloqueado</h1><p>Configure SITE_USER, SITE_PASSWORD e SESSION_SECRET no Netlify.</p>", 503);
  }
  const url = new URL(request.url);

  if (url.pathname === "/logout") {
    return new Response(null, { status: 302, headers: { location: "/", "set-cookie": `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` } });
  }

  if (url.pathname === "/login" && request.method === "POST") {
    let f; try { f = await request.formData(); } catch (e) { return html(loginPage("Requisição inválida."), 400); }
    const okU = safeEqual(f.get("user") || "", user), okP = safeEqual(f.get("password") || "", pass);
    if (okU && okP) {
      const age = f.get("keep") ? LONG_AGE : SHORT_AGE;
      const token = await makeToken(secret, user, age);
      return new Response(null, { status: 303, headers: { location: "/", "cache-control": "no-store", "set-cookie": `${COOKIE}=${token}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax` } });
    }
    await new Promise((r) => setTimeout(r, 800)); // freia tentativas de adivinhar a senha
    return html(loginPage("Usuário ou senha incorretos."), 401);
  }

  if (await validToken(secret, getCookie(request, COOKIE))) return context.next();

  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/.netlify/")) {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  }
  return html(loginPage(""), 401);
};

export const config = { path: ["/", "/index.html", "/login", "/logout", "/api/*", "/.netlify/functions/*"] };
