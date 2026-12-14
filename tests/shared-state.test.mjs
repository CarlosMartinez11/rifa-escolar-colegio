import assert from "node:assert/strict";
import test from "node:test";
import { guardarEstadoConRevision } from "../netlify/lib/shared-state.mjs";

function createStore() {
  const entries = new Map();
  let version = 0;
  return {
    async getWithMetadata(key) {
      await Promise.resolve();
      const entry = entries.get(key);
      return entry ? { data: JSON.parse(entry.data), etag: entry.etag } : null;
    },
    async set(key, data, options) {
      const current = entries.get(key);
      if (options.onlyIfNew && current) return { modified: false };
      if (options.onlyIfMatch && options.onlyIfMatch !== current?.etag) return { modified: false };
      const etag = `"revision-${++version}"`;
      entries.set(key, { data, etag });
      return { modified: true, etag };
    }
  };
}

test("initial state creation requires an empty-base condition", async () => {
  const store = createStore();
  const saved = await guardarEstadoConRevision(store, "state", '{"boletos":[]}', null, true);
  assert.equal(saved.status, "saved");

  const staleCreate = await guardarEstadoConRevision(store, "state", '{"boletos":[1]}', null, true);
  assert.deepEqual(staleCreate, { status: "conflict", etag: saved.etag });
});

test("concurrent saves with the same ETag allow one write and reject the stale write", async () => {
  const store = createStore();
  const initial = await guardarEstadoConRevision(store, "state", '{"boletos":[]}', null, true);
  const outcomes = await Promise.all([
    guardarEstadoConRevision(store, "state", '{"boletos":[1]}', initial.etag, false),
    guardarEstadoConRevision(store, "state", '{"boletos":[2]}', initial.etag, false)
  ]);

  assert.equal(outcomes.filter(result => result.status === "saved").length, 1);
  assert.equal(outcomes.filter(result => result.status === "conflict").length, 1);
});
