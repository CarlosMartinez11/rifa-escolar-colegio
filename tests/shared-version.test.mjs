import assert from "node:assert/strict";
import test from "node:test";
import { diagnoseStateStore, getState } from "../netlify/functions/raffle-state.mjs";
import { cookieSesionAdmin, crearSesionAdmin } from "../netlify/lib/admin-session.mjs";

const originalSecret = process.env.RIFA_SESSION_SECRET;

test("unchanged ETags return 304 without reading the full state", async () => {
  const request = new Request("https://example.test/api/raffle-state", {
    headers: { "If-None-Match": '"raffle-v2"' }
  });
  let stateRead = false;
  const store = {
    async getMetadata() {
      return { etag: '"raffle-v2"' };
    },
    async getWithMetadata() {
      stateRead = true;
      return null;
    }
  };

  const response = await getState(request, store);
  assert.equal(response.status, 304);
  assert.equal(response.headers.get("etag"), '"raffle-v2"');
  assert.equal(await response.text(), "");
  assert.equal(stateRead, false);
});

test("a changed ETag returns the new state", async () => {
  const request = new Request("https://example.test/api/raffle-state", {
    headers: { "If-None-Match": '"raffle-v1"' }
  });
  const store = {
    async getMetadata() {
      return { etag: '"raffle-v2"' };
    },
    async getWithMetadata() {
      return {
        data: { nombreSorteo: "Sorteo actualizado", boletos: [], ganadores: [] },
        etag: '"raffle-v2"'
      };
    }
  };

  const response = await getState(request, store);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("etag"), '"raffle-v2"');
  assert.equal((await response.json()).state.nombreSorteo, "Sorteo actualizado");
});

test("conditional admin reads still require an authenticated session", async () => {
  process.env.RIFA_SESSION_SECRET = "test-version-session-secret";
  const request = new Request("https://example.test/api/raffle-state?admin=1", {
    headers: { "If-None-Match": '"raffle-v2"' }
  });
  let metadataRead = false;
  const store = {
    async getMetadata() {
      metadataRead = true;
      return { etag: '"raffle-v2"' };
    }
  };
  const unauthorized = await getState(request, store);
  assert.equal(unauthorized.status, 401);
  assert.equal(metadataRead, false);

  const cookie = cookieSesionAdmin(
    new Request("https://example.test/api/raffle-state"),
    crearSesionAdmin()
  ).split(";")[0];
  const authorized = new Request(request.url, {
    headers: { "If-None-Match": '"raffle-v2"', Cookie: cookie }
  });
  const response = await getState(authorized, store);
  assert.equal(response.status, 304);
});

test("store diagnostics require admin authentication and only return metadata", async () => {
  process.env.RIFA_SESSION_SECRET = "test-diagnostics-session-secret";
  let metadataRead = false;
  const store = {
    async getMetadata() {
      metadataRead = true;
      return null;
    }
  };
  const request = new Request("https://example.test/api/raffle-state?diagnostics=1");
  const unauthorized = await diagnoseStateStore(request, store);
  assert.equal(unauthorized.status, 401);
  assert.equal(metadataRead, false);

  const cookie = cookieSesionAdmin(
    new Request("https://example.test/api/raffle-state"),
    crearSesionAdmin()
  ).split(";")[0];
  const authorized = new Request(request.url, {
    headers: { Origin: "https://example.test", Cookie: cookie }
  });
  const response = await diagnoseStateStore(authorized, store);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    runtime: process.version,
    blobsContext: { configured: false, hasSiteId: false, hasToken: false },
    storeReachable: true,
    stateExists: false
  });
});

test.after(() => {
  if (originalSecret === undefined) delete process.env.RIFA_SESSION_SECRET;
  else process.env.RIFA_SESSION_SECRET = originalSecret;
});
