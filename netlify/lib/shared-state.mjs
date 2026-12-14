export async function guardarEstadoConRevision(store, key, serializedState, expectedETag, createIfEmpty) {
  const current = await store.getWithMetadata(key, {
    type: "json",
    consistency: "strong"
  });
  if (current?.data) {
    if (!expectedETag || expectedETag !== current.etag) {
      return { status: "conflict", etag: current.etag };
    }
  } else if (!createIfEmpty) {
    return { status: "conflict", etag: null };
  }

  const result = await store.set(key, serializedState, current?.data
    ? { onlyIfMatch: expectedETag, metadata: { updatedAt: new Date().toISOString() } }
    : { onlyIfNew: true, metadata: { updatedAt: new Date().toISOString() } });
  if (!result.modified) {
    const latest = await store.getWithMetadata(key, {
      type: "json",
      consistency: "strong"
    });
    return { status: "conflict", etag: latest?.etag || null };
  }
  return { status: "saved", etag: result.etag };
}
