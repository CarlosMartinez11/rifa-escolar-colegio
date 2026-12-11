import { createHmac, timingSafeEqual } from "node:crypto";

const SESSION_COOKIE = "rifa_admin_session";
const SESSION_SECONDS = 8 * 60 * 60;

function getSecret(name) {
  return process.env[name] || "";
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function sign(payload, secret) {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function readCookie(request, name) {
  const cookieHeader = request.headers.get("cookie") || "";
  const prefix = `${name}=`;
  const entry = cookieHeader.split(";").map(value => value.trim()).find(value => value.startsWith(prefix));
  return entry ? decodeURIComponent(entry.slice(prefix.length)) : "";
}

export function validarOrigen(request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

export function validarPasswordAdmin(password) {
  const expected = getSecret("RIFA_ADMIN_PASSWORD");
  return Boolean(expected) && safeEqual(password, expected);
}

export function crearSesionAdmin() {
  const secret = getSecret("RIFA_SESSION_SECRET");
  if (!secret) throw new Error("Missing session secret");
  const payload = Buffer.from(JSON.stringify({
    role: "admin",
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS
  })).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}

export function tieneSesionAdmin(request) {
  const secret = getSecret("RIFA_SESSION_SECRET");
  const token = readCookie(request, SESSION_COOKIE);
  if (!secret || !token) return false;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return false;
  if (!safeEqual(signature, sign(payload, secret))) return false;
  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return session.role === "admin" && Number.isInteger(session.exp) && session.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

export function cookieSesionAdmin(request, token, clear = false) {
  const secure = new URL(request.url).protocol === "https:" ? " Secure;" : "";
  const age = clear ? 0 : SESSION_SECONDS;
  const value = clear ? "" : encodeURIComponent(token);
  return `${SESSION_COOKIE}=${value}; Path=/api; Max-Age=${age}; HttpOnly; SameSite=Strict;${secure}`;
}

export function respuestaJson(data, status = 200, headers = {}) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
      ...headers
    }
  });
}
