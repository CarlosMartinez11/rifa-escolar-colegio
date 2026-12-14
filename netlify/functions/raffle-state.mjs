import { getStore } from "@netlify/blobs";
import { respuestaJson, tieneSesionAdmin, validarOrigen } from "../lib/admin-session.mjs";
import { guardarEstadoConRevision } from "../lib/shared-state.mjs";

const STORE_NAME = "rifa-compartida";
const STATE_KEY = "estado-principal";
const MAX_STATE_BYTES = 8 * 1024 * 1024;

function getStateStore() {
  return getStore(STORE_NAME, { consistency: "strong" });
}

export function estadoPublico(state) {
  return {
    nombreColegio: state.nombreColegio,
    logo: state.logo,
    config: state.config ? {
      min: state.config.min,
      max: state.config.max,
      numPremios: state.config.numPremios,
      premios: Array.isArray(state.config.premios) ? state.config.premios : []
    } : undefined,
    fechaEntrega: state.fechaEntrega,
    requisitosEntrega: state.requisitosEntrega,
    avisos: state.avisos,
    restricciones: state.restricciones,
    boletos: Array.isArray(state.boletos)
      ? state.boletos.filter(boleto => boleto && typeof boleto === "object")
        .map(({ id, numeroA, numeroB, vendido }) => ({ id, numeroA, numeroB, vendido }))
      : [],
    resultadosLoteria: Array.isArray(state.resultadosLoteria)
      ? state.resultadosLoteria.filter(resultado => resultado && typeof resultado === "object")
        .map(({ orden, oficial, last4, last3, candidatos, enRango }) => ({
          orden, oficial, last4, last3, candidatos, enRango
        }))
      : [],
    nombreSorteo: state.nombreSorteo,
    ganadores: Array.isArray(state.ganadores)
      ? state.ganadores.filter(ganador => ganador && typeof ganador === "object")
        .map(({
        premioNum,
        premioNombre,
        numeroGanador,
        numeroOficial,
        boletoId,
        numeroA,
        numeroB
      }) => ({
        premioNum,
        premioNombre,
        numeroGanador,
        numeroOficial,
        boletoId,
        numeroA,
        numeroB
      }))
      : []
  };
}

function etagHeaders(etag) {
  return etag ? { ETag: etag } : {};
}

function resumenContextoBlobs() {
  const rawContext = globalThis.netlifyBlobsContext || process.env.NETLIFY_BLOBS_CONTEXT;
  let context = rawContext;
  if (typeof rawContext === "string") {
    try {
      context = JSON.parse(Buffer.from(rawContext, "base64").toString("utf8"));
    } catch {
      context = null;
    }
  }
  return {
    configured: Boolean(rawContext),
    hasSiteId: Boolean(context?.siteID),
    hasToken: Boolean(context?.token)
  };
}

export async function diagnoseStateStore(request, store) {
  if (!validarOrigen(request)) return respuestaJson({ error: "Origen no permitido." }, 403);
  if (!tieneSesionAdmin(request)) {
    return respuestaJson({ error: "Se requiere iniciar sesión como administrador." }, 401);
  }

  const blobsContext = resumenContextoBlobs();
  try {
    const metadata = await (store || getStateStore()).getMetadata(STATE_KEY, {
      consistency: "strong"
    });
    return respuestaJson({
      runtime: process.version,
      blobsContext,
      storeReachable: true,
      stateExists: Boolean(metadata?.etag)
    });
  } catch (error) {
    console.error("Failed to inspect shared raffle store.", error);
    return respuestaJson({
      runtime: process.version,
      blobsContext,
      storeReachable: false
    }, 503);
  }
}

export async function getState(request, store = getStateStore()) {
  const isAdmin = new URL(request.url).searchParams.get("admin") === "1";
  if (isAdmin && !tieneSesionAdmin(request)) {
    return respuestaJson({ error: "Se requiere iniciar sesión como administrador." }, 401);
  }

  const requestedETag = request.headers.get("if-none-match");
  if (requestedETag) {
    const metadata = await store.getMetadata(STATE_KEY, { consistency: "strong" });
    if (metadata?.etag && requestedETag === metadata.etag) {
      return new Response(null, {
        status: 304,
        headers: {
          "Cache-Control": "no-store",
          "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
          "X-Content-Type-Options": "nosniff",
          ETag: metadata.etag
        }
      });
    }
  }

  const entry = await store.getWithMetadata(STATE_KEY, {
    type: "json",
    consistency: "strong"
  });
  if (!entry?.data) {
    return respuestaJson({ state: null, empty: true });
  }
  return respuestaJson({
    state: isAdmin ? entry.data : estadoPublico(entry.data)
  }, 200, etagHeaders(entry.etag));
}

export async function saveState(request, store = getStateStore()) {
  if (!validarOrigen(request)) return respuestaJson({ error: "Origen no permitido." }, 403);
  if (!tieneSesionAdmin(request)) {
    return respuestaJson({ error: "La sesión de administrador expiró. Inicia sesión de nuevo." }, 401);
  }

  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > MAX_STATE_BYTES) {
    return respuestaJson({ error: "El respaldo excede el tamaño permitido." }, 413);
  }

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return respuestaJson({ error: "El estado recibido no tiene formato JSON válido." }, 400);
  }
  const state = body && body.state;
  if (!state || typeof state !== "object" || Array.isArray(state) ||
      !Array.isArray(state.boletos) || !Array.isArray(state.ganadores)) {
    return respuestaJson({ error: "El estado debe incluir las listas de boletos y ganadores." }, 400);
  }
  const expectedETag = body.expectedETag === undefined
    ? request.headers.get("if-match")
    : body.expectedETag;
  const createIfEmpty = body.createIfEmpty === undefined
    ? request.headers.get("if-none-match") === "*"
    : body.createIfEmpty;
  if ((expectedETag !== null && typeof expectedETag !== "string") ||
      typeof createIfEmpty !== "boolean") {
    return respuestaJson({ error: "La versión del estado no es válida." }, 400);
  }

  delete state.password;
  const serializedState = JSON.stringify(state);
  const result = await guardarEstadoConRevision(
    store,
    STATE_KEY,
    serializedState,
    expectedETag,
    createIfEmpty
  );
  if (result.status === "conflict") {
    return respuestaJson(
      { error: "Otro administrador guardó cambios primero. Carga la versión compartida antes de volver a editar." },
      409,
      etagHeaders(result.etag)
    );
  }

  return respuestaJson({ saved: true }, 200, etagHeaders(result.etag));
}

export default async function handler(request) {
  if (request.method === "GET") {
    try {
      if (new URL(request.url).searchParams.get("diagnostics") === "1") {
        return await diagnoseStateStore(request);
      }
      return await getState(request);
    } catch (error) {
      console.error("Failed to read shared raffle state.", error);
      return respuestaJson({ error: "No se pudo leer la base compartida." }, 503);
    }
  }

  if (request.method === "POST") {
    try {
      return await saveState(request);
    } catch (error) {
      console.error("Failed to save shared raffle state.", error);
      return respuestaJson({ error: "No se pudo guardar en la base compartida." }, 503);
    }
  }

  return respuestaJson({ error: "Método no permitido." }, 405, { Allow: "GET, POST" });
}
