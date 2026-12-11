import {
  cookieSesionAdmin,
  crearSesionAdmin,
  respuestaJson,
  tieneSesionAdmin,
  validarOrigen,
  validarPasswordAdmin
} from "../lib/admin-session.mjs";

export default async function handler(request) {
  if (!validarOrigen(request)) return respuestaJson({ error: "Origen no permitido." }, 403);

  if (request.method === "GET") {
    return tieneSesionAdmin(request)
      ? respuestaJson({ authenticated: true })
      : respuestaJson({ authenticated: false }, 401);
  }

  if (request.method === "DELETE") {
    return respuestaJson({ authenticated: false }, 200, {
      "Set-Cookie": cookieSesionAdmin(request, "", true)
    });
  }

  if (request.method !== "POST") {
    return respuestaJson({ error: "Método no permitido." }, 405, { Allow: "GET, POST, DELETE" });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return respuestaJson({ error: "Solicitud inválida." }, 400);
  }

  if (typeof body.password !== "string" || body.password.length > 256) {
    return respuestaJson({ error: "Escribe la contraseña de administración." }, 400);
  }
  if (!process.env.RIFA_ADMIN_PASSWORD || !process.env.RIFA_SESSION_SECRET) {
    return respuestaJson({ error: "La autenticación de administración no está configurada." }, 503);
  }
  if (!validarPasswordAdmin(body.password)) {
    return respuestaJson({ error: "Contraseña incorrecta." }, 401);
  }

  return respuestaJson({ authenticated: true }, 200, {
    "Set-Cookie": cookieSesionAdmin(request, crearSesionAdmin())
  });
}
