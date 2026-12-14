import assert from "node:assert/strict";
import test from "node:test";
import { saveState } from "../netlify/functions/raffle-state.mjs";
import { cookieSesionAdmin, crearSesionAdmin } from "../netlify/lib/admin-session.mjs";

const originalSecret = process.env.RIFA_SESSION_SECRET;

function createStore() {
  let entry = null;
  let revision = 0;
  return {
    async getWithMetadata() {
      await Promise.resolve();
      return entry ? { data: JSON.parse(entry.data), etag: entry.etag } : null;
    },
    async set(_key, data, options) {
      if (options.onlyIfNew && entry) return { modified: false };
      if (options.onlyIfMatch && options.onlyIfMatch !== entry?.etag) return { modified: false };
      const etag = `"test-${++revision}"`;
      entry = { data, etag };
      return { modified: true, etag };
    }
  };
}

function makeRequest(body, extraHeaders = {}) {
  const url = "https://example.test/api/raffle-state";
  const cookie = cookieSesionAdmin(new Request(url), crearSesionAdmin()).split(";")[0];
  return new Request(url, {
    method: "POST",
    headers: {
      Origin: "https://example.test",
      Cookie: cookie,
      "Content-Type": "application/json",
      ...extraHeaders
    },
    body: JSON.stringify(body)
  });
}

test("authenticated initialization succeeds with an explicit create-if-empty body flag", async () => {
  process.env.RIFA_SESSION_SECRET = "test-state-write-session-secret";
  const store = createStore();
  const request = makeRequest({
    state: { boletos: [], ganadores: [] },
    expectedETag: null,
    createIfEmpty: true
  });

  const response = await saveState(request, store);
  assert.equal(response.status, 200);
  assert.ok(response.headers.get("etag"));
});

test("legacy ETag headers still work and stale initialization remains rejected", async () => {
  process.env.RIFA_SESSION_SECRET = "test-state-write-session-secret";
  const store = createStore();
  const initial = await saveState(
    makeRequest({ state: { boletos: [], ganadores: [] } }, { "If-None-Match": "*" }),
    store
  );
  assert.equal(initial.status, 200);

  const stale = await saveState(
    makeRequest({
      state: { boletos: [{ id: 1 }], ganadores: [] },
      expectedETag: null,
      createIfEmpty: true
    }),
    store
  );
  assert.equal(stale.status, 409);
});

test.after(() => {
  if (originalSecret === undefined) delete process.env.RIFA_SESSION_SECRET;
  else process.env.RIFA_SESSION_SECRET = originalSecret;
});
