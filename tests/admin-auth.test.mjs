import assert from "node:assert/strict";
import test from "node:test";
import authHandler from "../netlify/functions/admin-auth.mjs";
import { cookieSesionAdmin, crearSesionAdmin, tieneSesionAdmin } from "../netlify/lib/admin-session.mjs";

const originalPassword = process.env.RIFA_ADMIN_PASSWORD;
const originalSecret = process.env.RIFA_SESSION_SECRET;

test("admin sessions are signed and reject modified tokens", () => {
  process.env.RIFA_SESSION_SECRET = "test-only-session-secret";
  const request = new Request("https://example.test/api/raffle-state");
  const cookie = cookieSesionAdmin(request, crearSesionAdmin()).split(";")[0];
  const authenticatedRequest = new Request(request.url, { headers: { Cookie: cookie } });
  assert.equal(tieneSesionAdmin(authenticatedRequest), true);

  const tamperedCookie = cookie.replace(/.$/, cookie.endsWith("a") ? "b" : "a");
  const tamperedRequest = new Request(request.url, { headers: { Cookie: tamperedCookie } });
  assert.equal(tieneSesionAdmin(tamperedRequest), false);
});

test("admin login only issues a session for the configured password", async () => {
  process.env.RIFA_ADMIN_PASSWORD = "test-only-admin-password";
  process.env.RIFA_SESSION_SECRET = "test-only-session-secret";
  const makeRequest = password => new Request("https://example.test/api/admin-auth", {
    method: "POST",
    headers: { Origin: "https://example.test", "Content-Type": "application/json" },
    body: JSON.stringify({ password })
  });

  const rejected = await authHandler(makeRequest("incorrect"));
  assert.equal(rejected.status, 401);

  const accepted = await authHandler(makeRequest("test-only-admin-password"));
  assert.equal(accepted.status, 200);
  assert.match(accepted.headers.get("set-cookie"), /HttpOnly/);
});

test.after(() => {
  if (originalPassword === undefined) delete process.env.RIFA_ADMIN_PASSWORD;
  else process.env.RIFA_ADMIN_PASSWORD = originalPassword;
  if (originalSecret === undefined) delete process.env.RIFA_SESSION_SECRET;
  else process.env.RIFA_SESSION_SECRET = originalSecret;
});
