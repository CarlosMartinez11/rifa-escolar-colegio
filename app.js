"use strict";

const STORAGE_KEY = "rifa_escolar_v2";
const STATE_API = "/api/raffle-state";
const ADMIN_AUTH_API = "/api/admin-auth";

const estadoInicial = {
  nombreColegio: "Liceo Carl Ransom Rogers",
  logo: "",
  config: { min: 1, max: 2840, numPremios: 30, premios: [] },
  fechaEntrega: "",
  requisitosEntrega: "",
  avisos: "",
  restricciones: "",
  boletos: [],
  resultadosLoteria: [],
  nombreSorteo: "",
  ganadores: [],
  ajustesAsignacion: [],
  diagnosticoGanadores: []
};

let state = structuredClone(estadoInicial);
let datosLocalesPendientes = null;
let estadoRemotoETag = null;
let estadoRemotoDisponible = false;
let estadoRemotoVacio = false;
let estadoEnConflicto = false;
let etagCompartidoPendiente = null;
let cambiosFormularioPendientes = false;
let estadoCompartidoJSON = null;
let ultimoAvisoSincronizacion = "";
let comprobandoCambiosRemotos = false;
const controlesAdminDeshabilitados = new Map();
const controlesAdminOfflinePermitidos = new Set([
  "tab-boletos",
  "tab-resultados",
  "tab-ganadores",
  "tab-config",
  "cerrar-sesion"
]);

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatearNumero(numero) {
  const valor = String(numero ?? "").trim();
  return /^\d{1,5}$/.test(valor) ? valor.padStart(5, "0") : "-----";
}

function numeroValido(value) {
  return /^\d{1,5}$/.test(String(value).trim()) && Number(value) >= 0 && Number(value) <= 99999;
}

function mostrarToast(mensaje, duracion = 3200) {
  const toast = document.getElementById("toast");
  toast.textContent = mensaje;
  toast.classList.remove("hidden");
  clearTimeout(mostrarToast.timer);
  mostrarToast.timer = setTimeout(() => toast.classList.add("hidden"), duracion);
}

function normalizarEstado(data) {
  const merge = { ...structuredClone(estadoInicial), ...(data || {}) };
  delete merge.password;
  merge.config = { ...estadoInicial.config, ...(merge.config || {}) };
  merge.config.min = Number.isInteger(Number(merge.config.min)) ? Number(merge.config.min) : 1;
  merge.config.max = Number.isInteger(Number(merge.config.max)) ? Number(merge.config.max) : 2840;
  merge.config.numPremios = Math.max(1, Number(merge.config.numPremios) || 30);
  if (!Array.isArray(merge.config.premios) || merge.config.premios.length === 0) {
    merge.config.premios = Array.from({ length: merge.config.numPremios }, (_, i) => `Premio ${i + 1}`);
  }
  merge.boletos = Array.isArray(merge.boletos) ? merge.boletos.filter(b =>
    b && numeroValido(b.numeroA) && numeroValido(b.numeroB)
  ).map((b, i) => ({
    id: Number.isInteger(Number(b.id)) ? Number(b.id) : i + 1,
    numeroA: formatearNumero(b.numeroA),
    numeroB: formatearNumero(b.numeroB),
    vendido: Boolean(b.vendido),
    nombre: String(b.nombre || ""),
    telefono: String(b.telefono || ""),
    fechaPago: String(b.fechaPago || ""),
    quienRecibio: String(b.quienRecibio || "")
  })) : [];
  merge.resultadosLoteria = Array.isArray(merge.resultadosLoteria) ? merge.resultadosLoteria : [];
  merge.ganadores = Array.isArray(merge.ganadores) ? merge.ganadores : [];
  merge.diagnosticoGanadores = Array.isArray(merge.diagnosticoGanadores) ? merge.diagnosticoGanadores : [];
  merge.ajustesAsignacion = Array.isArray(merge.ajustesAsignacion) ? merge.ajustesAsignacion : [];
  merge.nombreColegio = String(merge.nombreColegio || "Liceo Carl Ransom Rogers");
  merge.logo = typeof merge.logo === "string" ? merge.logo : "";
  merge.fechaEntrega = String(merge.fechaEntrega || "");
  merge.requisitosEntrega = String(merge.requisitosEntrega || "");
  merge.avisos = String(merge.avisos || "");
  merge.restricciones = String(merge.restricciones || "");
  recalcularRangoResultados(merge);
  return merge;
}

function generarCandidatosPorRango(last4, last3, config) {
  const candidatos = [];
  if (last4 >= config.min && last4 <= config.max) {
    candidatos.push(last4);
  }
  for (let numero = last3; numero <= config.max; numero += 1000) {
    if (numero >= config.min && numero <= config.max) {
      if (!candidatos.includes(numero)) candidatos.push(numero);
    }
  }
  return candidatos;
}

function recalcularRangoResultados(target = state) {
  target.resultadosLoteria = target.resultadosLoteria.map((r, i) => {
    const oficialTexto = String(r.oficial ?? r.last4 ?? "").replace(/\D/g, "");
    const oficial = oficialTexto ? Number(oficialTexto) : 0;
    const last4 = oficial % 10000;
    const last3 = oficial % 1000;
    const coincidencias = generarCandidatosPorRango(last4, last3, target.config);
    return {
      orden: i + 1,
      oficial,
      last4,
      last3,
      candidatos: coincidencias,
      enRango: coincidencias.length > 0
    };
  });
}

function cargarEstado() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    state = normalizarEstado(saved ? JSON.parse(saved) : null);
  } catch (error) {
    console.warn("No se pudo cargar el respaldo local.", error);
    state = structuredClone(estadoInicial);
  }
}

function estadoPublicoLocal(estado) {
  return {
    nombreColegio: estado.nombreColegio,
    logo: estado.logo,
    config: {
      min: estado.config.min,
      max: estado.config.max,
      numPremios: estado.config.numPremios,
      premios: estado.config.premios
    },
    fechaEntrega: estado.fechaEntrega,
    requisitosEntrega: estado.requisitosEntrega,
    avisos: estado.avisos,
    restricciones: estado.restricciones,
    boletos: estado.boletos.map(({ id, numeroA, numeroB, vendido }) => ({ id, numeroA, numeroB, vendido })),
    resultadosLoteria: estado.resultadosLoteria.map(({
      orden, oficial, last4, last3, candidatos, enRango
    }) => ({ orden, oficial, last4, last3, candidatos, enRango })),
    nombreSorteo: estado.nombreSorteo,
    ganadores: estado.ganadores.map(({
      premioNum, premioNombre, numeroGanador, numeroOficial, boletoId, numeroA, numeroB
    }) => ({ premioNum, premioNombre, numeroGanador, numeroOficial, boletoId, numeroA, numeroB }))
  };
}

function actualizarAvisoSincronizacion(mensaje, tipo = "warning") {
  if (tipo === "success" || mensaje === ultimoAvisoSincronizacion) return;
  ultimoAvisoSincronizacion = mensaje;
  mostrarToast(mensaje);
}

function renderEstadoSincronizacionPublica() {
  renderIdentidad();
  renderInformacionEntrega();
  renderEstadoSorteo();
  renderTablaBoletos();
  renderListaGanadores();
  renderResultadoCalculo();
}

function establecerAdminSoloLectura(soloLectura) {
  const panel = document.getElementById("admin-panel");
  const controles = panel.querySelectorAll("button, input, select, textarea");
  const dialogo = document.getElementById("dialog-boleto");
  const controlesDialogo = dialogo.querySelectorAll("button, input, select, textarea");
  document.getElementById("admin-readonly-notice").classList.toggle("hidden", !soloLectura);

  [...controles, ...controlesDialogo].forEach(control => {
    if (soloLectura && !controlesAdminOfflinePermitidos.has(control.id)) {
      if (!controlesAdminDeshabilitados.has(control)) {
        controlesAdminDeshabilitados.set(control, control.disabled);
      }
      control.disabled = true;
    } else if (!soloLectura && controlesAdminDeshabilitados.has(control)) {
      control.disabled = controlesAdminDeshabilitados.get(control);
      controlesAdminDeshabilitados.delete(control);
    }
  });
  panel.dataset.soloLectura = String(soloLectura);
}

async function cargarEstadoRemoto(admin = false) {
  try {
    const respuesta = await fetch(`${STATE_API}${admin ? "?admin=1" : ""}`, {
      credentials: "same-origin",
      cache: "no-store"
    });
    if (respuesta.status === 401 && admin) {
      throw new Error("La sesión de administrador expiró. Inicia sesión de nuevo.");
    }
    if (!respuesta.ok) {
      throw new Error(`El servidor respondió ${respuesta.status}.`);
    }
    const respuestaEstado = await respuesta.json();
    estadoRemotoDisponible = true;
    estadoRemotoETag = respuesta.headers.get("etag");
    estadoRemotoVacio = Boolean(respuestaEstado.empty);
    estadoEnConflicto = false;
    if (respuestaEstado.empty) {
      if (!admin) state = estadoPublicoLocal(datosLocalesPendientes || state);
      if (admin) {
        establecerAdminSoloLectura(false);
        state = normalizarEstado(datosLocalesPendientes || estadoInicial);
        estadoCompartidoJSON = null;
        document.getElementById("cargar-cambios-compartidos").classList.add("hidden");
        document.getElementById("guardar-compartido").textContent = "Iniciar base compartida";
        actualizarAvisoSincronizacion(
          "La base compartida está vacía. Iníciala desde el dispositivo que conserva todos los datos.",
          "warning"
        );
      }
      return "empty";
    }
    if (!respuestaEstado.state || typeof respuestaEstado.state !== "object") {
      throw new Error("El servidor devolvió datos compartidos con formato inválido.");
    }
    state = normalizarEstado(respuestaEstado.state);
    if (admin) {
      establecerAdminSoloLectura(false);
      etagCompartidoPendiente = null;
      estadoCompartidoJSON = JSON.stringify(state);
      document.getElementById("guardar-compartido").textContent = "Guardar cambios";
    }
    return "loaded";
  } catch (error) {
    if (admin && /sesión de administrador expiró/i.test(error.message)) {
      sessionStorage.removeItem("rifa_admin_ok");
    } else if (admin) {
      state = normalizarEstado(datosLocalesPendientes || state);
      estadoRemotoETag = null;
      establecerAdminSoloLectura(true);
    } else if (!admin) {
      state = estadoPublicoLocal(datosLocalesPendientes || state);
    }
    estadoRemotoDisponible = false;
    console.warn("No se pudo cargar la base compartida.", error);
    if (admin && !/sesión de administrador expiró/i.test(error.message)) {
      mostrarToast(
        "Tu sesión de administrador sigue activa, pero no se pudo cargar la base compartida. El panel queda en solo lectura y muestra el respaldo de este dispositivo.",
        10000
      );
    } else {
      actualizarAvisoSincronizacion(
        admin ? error.message : "No se pudo actualizar la información compartida. Los datos podrían no estar actualizados.",
        "error"
      );
    }
    return "error";
  }
}

async function guardarEstado(permitirInicializacion = false) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    mostrarToast("No fue posible guardar un respaldo en este dispositivo.");
  }
  if (sessionStorage.getItem("rifa_admin_ok") !== "1" || !estadoRemotoDisponible || estadoEnConflicto ||
      (estadoRemotoVacio && !permitirInicializacion)) {
    actualizarAvisoSincronizacion(
      estadoEnConflicto
        ? "Hay cambios de otro administrador. Carga la versión compartida antes de seguir editando."
        : estadoRemotoVacio
          ? "La base compartida está vacía. Usa el botón superior para iniciarla."
        : "No se guardaron los cambios en la base compartida. Verifica tu conexión y vuelve a iniciar sesión.",
      "error"
    );
    if (estadoEnConflicto || !estadoRemotoDisponible) {
      document.getElementById("cargar-cambios-compartidos").classList.remove("hidden");
    }
    return false;
  }

  try {
    const respuesta = await fetch(STATE_API, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        state,
        expectedETag: estadoRemotoETag,
        createIfEmpty: permitirInicializacion
      })
    });
    if (respuesta.status === 409) {
      estadoEnConflicto = true;
      actualizarAvisoSincronizacion(
        "Otro administrador guardó cambios primero. Tu respaldo sigue en este dispositivo; carga la versión compartida antes de volver a editar.",
        "error"
      );
      document.getElementById("cargar-cambios-compartidos").classList.remove("hidden");
      return false;
    }
    if (respuesta.status === 401) {
      sessionStorage.removeItem("rifa_admin_ok");
      actualizarVistaAdmin();
      actualizarAvisoSincronizacion("La sesión expiró. Inicia sesión de nuevo; tu respaldo local se conservó.", "error");
      return false;
    }
    if (!respuesta.ok) {
      const error = await respuesta.json().catch(() => ({}));
      throw new Error(error.error || `El servidor respondió ${respuesta.status}.`);
    }
    estadoRemotoETag = respuesta.headers.get("etag");
    estadoRemotoVacio = false;
    estadoEnConflicto = false;
    estadoCompartidoJSON = JSON.stringify(state);
    cambiosFormularioPendientes = false;
    etagCompartidoPendiente = null;
    document.getElementById("cargar-cambios-compartidos").classList.add("hidden");
    return true;
  } catch (error) {
    estadoRemotoDisponible = false;
    console.warn("No se pudo guardar la base compartida.", error);
    actualizarAvisoSincronizacion(
      `No se guardó en la base compartida: ${error.message} Tu respaldo local se conservó.`,
      "error"
    );
    document.getElementById("cargar-cambios-compartidos").classList.remove("hidden");
    return false;
  }
}

async function cargarCambiosCompartidos(confirmar = true) {
  if (confirmar && !confirm("Se reemplazarán los datos de este dispositivo con la versión compartida. Los cambios locales no guardados podrían perderse. ¿Continuar?")) return;
  const cargado = await cargarEstadoRemoto(true);
  if (cargado === "loaded" || cargado === "empty") {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      console.warn("No se pudo actualizar el respaldo local.", error);
    }
    document.getElementById("cargar-cambios-compartidos").classList.add("hidden");
    estadoEnConflicto = false;
    cambiosFormularioPendientes = false;
    actualizarVistaAdmin();
    renderIdentidad();
    renderInformacionEntrega();
    renderEstadoSorteo();
    renderTablaBoletos();
    renderListaGanadores();
    renderResultadoCalculo();
    mostrarToast(cargado === "loaded"
      ? "Datos compartidos actualizados."
      : "La base compartida está vacía; se conservó la copia de este dispositivo.");
  }
}

function renderEstadoAdminCompartido() {
  renderIdentidad();
  renderInformacionEntrega();
  renderEstadoSorteo();
  renderTablaBoletos();
  renderListaGanadores();
  renderResultadoCalculo();
  cargarCamposConfiguracion();
}

async function sincronizarAdminAutomaticamente(respuestaEstado, etagNuevo) {
  if (!respuestaEstado || respuestaEstado.empty || !respuestaEstado.state || !etagNuevo) return;
  if (document.getElementById("dialog-boleto").open ||
      cambiosFormularioPendientes ||
      (estadoCompartidoJSON !== null && JSON.stringify(state) !== estadoCompartidoJSON)) {
    if (etagCompartidoPendiente !== etagNuevo) {
      etagCompartidoPendiente = etagNuevo;
      mostrarToast("Hay cambios nuevos. Guarda lo que estás editando antes de actualizar.");
    }
    return;
  }

  state = normalizarEstado(respuestaEstado.state);
  estadoRemotoETag = etagNuevo;
  estadoRemotoDisponible = true;
  establecerAdminSoloLectura(false);
  estadoRemotoVacio = false;
  estadoEnConflicto = false;
  etagCompartidoPendiente = null;
  estadoCompartidoJSON = JSON.stringify(state);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    console.warn("No se pudo actualizar el respaldo local.", error);
  }
  renderEstadoAdminCompartido();
  mostrarToast("Datos actualizados desde otro administrador.");
}

async function consultarVersionRemota(admin = false) {
  const headers = {};
  if (estadoRemotoETag) headers["If-None-Match"] = estadoRemotoETag;
  const respuesta = await fetch(`${STATE_API}${admin ? "?admin=1" : ""}`, {
    credentials: "same-origin",
    cache: "no-store",
    headers
  });
  if (respuesta.status === 401 && admin) {
    throw new Error("La sesión de administrador expiró. Inicia sesión de nuevo.");
  }
  if (respuesta.status === 304) return { unchanged: true };
  if (!respuesta.ok) throw new Error(`El servidor respondió ${respuesta.status}.`);
  const body = await respuesta.json();
  return {
    etag: respuesta.headers.get("etag"),
    empty: Boolean(body.empty),
    state: body.state
  };
}

async function guardarDesdeEncabezado() {
  const boton = document.getElementById("guardar-compartido");
  boton.disabled = true;
  try {
    if (estadoRemotoVacio) {
      if (!confirm("La base compartida está vacía. ¿Iniciarla con los datos de este dispositivo? Confirma que aquí está el respaldo completo.")) return;
      if (await guardarEstado(true)) {
        boton.textContent = "Guardar cambios";
        mostrarToast("La base compartida se inició correctamente.");
      }
      return;
    }
    if (document.getElementById("dialog-boleto").open) {
      const formulario = document.getElementById("form-boleto");
      if (formulario.reportValidity()) await guardarBoleto();
      return;
    }
    if (!document.getElementById("admin-tab-config").classList.contains("hidden")) {
      await guardarConfiguracion();
      return;
    }
    if (!document.getElementById("admin-tab-resultados").classList.contains("hidden")) {
      await guardarResultados();
      return;
    }
    if (await guardarEstado()) mostrarToast("Cambios guardados y compartidos.");
  } finally {
    boton.disabled = false;
  }
}

function mostrarSeccion(name) {
  ["consulta", "admin"].forEach(nombre => {
    document.getElementById(`section-${nombre}`).classList.add("hidden");
    document.getElementById(`nav-${nombre}`).classList.remove("active");
  });
  document.getElementById(`section-${name}`).classList.remove("hidden");
  document.getElementById(`nav-${name}`).classList.add("active");
  if (name === "resultados") renderListaGanadores();
  if (name === "admin") actualizarVistaAdmin();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function actualizarVistaAdmin() {
  const autenticado = sessionStorage.getItem("rifa_admin_ok") === "1";
  document.getElementById("admin-login").classList.toggle("hidden", autenticado);
  document.getElementById("admin-panel").classList.toggle("hidden", !autenticado);
  if (autenticado) {
    renderTablaBoletos();
    cargarCamposConfiguracion();
  }
}

function mostrarTabAdmin(tab) {
  ["boletos", "resultados", "ganadores", "config"].forEach(nombre => {
    document.getElementById(`admin-tab-${nombre}`).classList.add("hidden");
    document.getElementById(`tab-${nombre}`).classList.remove("active");
  });
  document.getElementById(`admin-tab-${tab}`).classList.remove("hidden");
  document.getElementById(`tab-${tab}`).classList.add("active");
}

function renderIdentidad() {
  document.getElementById("nombre-colegio").textContent = state.nombreColegio;
  document.title = `${state.nombreColegio} | Consulta de resultados`;
  const logo = document.getElementById("logo-colegio");
  if (state.logo) {
    logo.src = state.logo;
    logo.classList.remove("hidden");
  } else {
    logo.src = "assets/escudo-liceo.png";
    logo.classList.remove("hidden");
  }
}

function renderInformacionEntrega() {
  const contenedor = document.getElementById("informacion-entrega");
  const sorteo = String(state.nombreSorteo || "").trim();
  const fecha = state.fechaEntrega
    ? new Date(`${state.fechaEntrega}T12:00:00`).toLocaleDateString("es-MX", {
        year: "numeric",
        month: "long",
        day: "numeric"
      })
    : "";
  const requisitos = state.requisitosEntrega
    .split(/\r?\n/)
    .map(linea => linea.trim())
    .filter(Boolean);
  if (!sorteo && !fecha && !requisitos.length) {
    contenedor.classList.add("hidden");
    contenedor.innerHTML = "";
    return;
  }
  contenedor.innerHTML = `
    <h2>Información del sorteo</h2>
    ${sorteo ? `<p><strong>Sorteo:</strong> ${escapeHtml(sorteo)}</p>` : ""}
    ${fecha ? `<p><strong>Fecha:</strong> ${escapeHtml(fecha)}</p>` : ""}
    ${requisitos.length ? `<p><strong>Requisitos:</strong></p><ul>${requisitos.map(requisito => `<li>${escapeHtml(requisito)}</li>`).join("")}</ul>` : ""}
  `;
  contenedor.classList.remove("hidden");
}

function renderEstadoSorteo() {
  const estado = document.getElementById("estado-sorteo");
  estado.classList.add("hidden");
}

document.getElementById("form-login").addEventListener("submit", async event => {
  event.preventDefault();
  const input = document.getElementById("admin-password");
  try {
    const respuesta = await fetch(ADMIN_AUTH_API, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: input.value })
    });
    const datos = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) {
      mostrarToast(datos.error || "No se pudo iniciar sesión.");
      return;
    }
    sessionStorage.setItem("rifa_admin_ok", "1");
    input.value = "";
    const resultado = await cargarEstadoRemoto(true);
    actualizarVistaAdmin();
    renderIdentidad();
    renderInformacionEntrega();
    renderEstadoSorteo();
    renderTablaBoletos();
    renderListaGanadores();
    renderResultadoCalculo();
    establecerAdminSoloLectura(resultado === "error");
    if (resultado === "error") {
      mostrarToast(
        "Contraseña aceptada. La base compartida no responde; el panel queda en solo lectura y muestra el respaldo de este dispositivo.",
        10000
      );
    }
  } catch (error) {
    console.warn("No se pudo iniciar sesión con el servidor.", error);
    mostrarToast("No se pudo conectar con el acceso de administración.");
  }
});

async function cerrarSesionAdmin() {
  try {
    await fetch(ADMIN_AUTH_API, { method: "DELETE", credentials: "same-origin" });
  } catch (error) {
    console.warn("No se pudo cerrar la sesión remota.", error);
  }
  sessionStorage.removeItem("rifa_admin_ok");
  mostrarSeccion("consulta");
}

function renderTablaBoletos() {
  const tbody = document.getElementById("tabla-boletos");
  const vendidos = state.boletos.filter(b => b.vendido).length;
  document.getElementById("contador-boletos").textContent = `${state.boletos.length} boletos · ${vendidos} vendidos`;
  const consulta = document.getElementById("buscar-boletos").value.trim();
  const boletosVisibles = state.boletos
    .map((boleto, index) => ({ boleto, index }))
    .filter(({ boleto }) => {
      if (!consulta) return true;
      return [
        String(boleto.id),
        formatearNumero(boleto.id),
        formatearNumero(boleto.numeroA),
        formatearNumero(boleto.numeroB)
      ].some(numero => numero.includes(consulta));
    });
  tbody.innerHTML = boletosVisibles.length ? boletosVisibles.map(({ boleto, index }) => `
    <tr>
      <td>${escapeHtml(boleto.id)}</td>
      <td class="font-mono">${formatearNumero(boleto.numeroA)}</td>
      <td class="font-mono">${formatearNumero(boleto.numeroB)}</td>
      <td><span class="status ${boleto.vendido ? "status--sold" : "status--available"}">${boleto.vendido ? "Vendido" : "Disponible"}</span></td>
      <td>${escapeHtml(boleto.nombre || "—")}</td>
      <td>${escapeHtml(boleto.fechaPago || "—")}</td>
      <td>${escapeHtml(boleto.quienRecibio || "—")}</td>
      <td>
        <button class="button button--ghost" type="button" onclick="editarBoleto(${index})">Editar</button>
        <button class="button button--danger" type="button" onclick="eliminarBoleto(${index})">Eliminar</button>
      </td>
    </tr>
  `).join("") : `<tr><td colspan="8" class="empty-state">No se encontraron boletos para “${escapeHtml(consulta)}”.</td></tr>`;
  if (document.getElementById("admin-panel").dataset.soloLectura === "true") {
    establecerAdminSoloLectura(true);
  }
}

function limpiarBusquedaBoletos() {
  const busqueda = document.getElementById("buscar-boletos");
  busqueda.value = "";
  renderTablaBoletos();
  busqueda.focus();
}

function abrirDialogoBoleto() {
  document.getElementById("form-boleto").reset();
  document.getElementById("boleto-index").value = "";
  document.getElementById("dialog-boleto-titulo").textContent = "Agregar boleto";
  document.getElementById("boleto-vendido").checked = true;
  document.getElementById("boleto-id").value = siguienteIdBoleto();
  document.getElementById("dialog-boleto").showModal();
}

function cerrarDialogoBoleto() {
  document.getElementById("dialog-boleto").close();
}

function siguienteIdBoleto() {
  return state.boletos.length ? Math.max(...state.boletos.map(b => Number(b.id) || 0)) + 1 : 1;
}

function editarBoleto(index) {
  const b = state.boletos[index];
  if (!b) return;
  document.getElementById("boleto-index").value = index;
  document.getElementById("dialog-boleto-titulo").textContent = "Editar boleto";
  document.getElementById("boleto-id").value = b.id;
  document.getElementById("boleto-a").value = formatearNumero(b.numeroA);
  document.getElementById("boleto-b").value = formatearNumero(b.numeroB);
  document.getElementById("boleto-vendido").checked = b.vendido;
  document.getElementById("boleto-nombre").value = b.nombre;
  document.getElementById("boleto-telefono").value = b.telefono;
  document.getElementById("boleto-fecha-pago").value = b.fechaPago;
  document.getElementById("boleto-quien-recibio").value = b.quienRecibio;
  document.getElementById("dialog-boleto").showModal();
}

async function eliminarBoleto(index) {
  if (!confirm("¿Eliminar este boleto?")) return;
  state.boletos.splice(index, 1);
  state.ganadores = [];
  if (!await guardarEstado()) return;
  renderTablaBoletos();
  renderListaGanadores();
  mostrarToast("Boleto eliminado.");
}

async function guardarBoleto(event) {
  if (event) event.preventDefault();
  const indexText = document.getElementById("boleto-index").value;
  const numeroA = document.getElementById("boleto-a").value.trim();
  const numeroB = document.getElementById("boleto-b").value.trim();
  const id = Number(document.getElementById("boleto-id").value);
  if (!Number.isInteger(id) || id < 1 || !numeroValido(numeroA) || !numeroValido(numeroB)) {
    mostrarToast("Revisa el folio y los dos números de cinco cifras.");
    return;
  }
  if (state.boletos.some((b, i) => String(i) !== indexText && b.id === id)) {
    mostrarToast("Ya existe otro boleto con ese folio.");
    return;
  }
  const boleto = {
    id,
    numeroA: formatearNumero(numeroA),
    numeroB: formatearNumero(numeroB),
    vendido: document.getElementById("boleto-vendido").checked,
    nombre: document.getElementById("boleto-nombre").value.trim(),
    telefono: document.getElementById("boleto-telefono").value.trim(),
    fechaPago: document.getElementById("boleto-fecha-pago").value.trim(),
    quienRecibio: document.getElementById("boleto-quien-recibio").value.trim()
  };
  if (indexText === "") state.boletos.push(boleto);
  else state.boletos[Number(indexText)] = boleto;
  state.ganadores = [];
  if (!await guardarEstado()) return;
  renderTablaBoletos();
  cerrarDialogoBoleto();
  mostrarToast("Boleto guardado.");
}

document.getElementById("form-boleto").addEventListener("submit", guardarBoleto);

function parseCSV(texto) {
  texto = String(texto).replace(/^\uFEFF/, "");
  const delimitador = detectarDelimitadorCSV(texto);
  const filas = [];
  let fila = [], campo = "", entreComillas = false;
  for (let i = 0; i < texto.length; i++) {
    const char = texto[i];
    if (char === '"' && entreComillas && texto[i + 1] === '"') {
      campo += '"'; i++;
    } else if (char === '"' && entreComillas) {
      entreComillas = false;
    } else if (char === '"' && campo.trim() === "") {
      entreComillas = true;
    } else if (char === delimitador && !entreComillas) {
      fila.push(campo.trim()); campo = "";
    } else if ((char === "\n" || char === "\r") && !entreComillas) {
      if (char === "\r" && texto[i + 1] === "\n") i++;
      fila.push(campo.trim());
      if (fila.some(valor => valor !== "")) filas.push(fila);
      fila = []; campo = "";
    } else {
      campo += char;
    }
  }
  if (entreComillas) throw new Error("El CSV contiene una comilla sin cerrar.");
  fila.push(campo.trim());
  if (fila.some(valor => valor !== "")) filas.push(fila);
  return filas;
}

function detectarDelimitadorCSV(texto) {
  let entreComillas = false;
  const conteos = { ",": 0, ";": 0, "\t": 0 };
  for (let i = 0; i < texto.length; i++) {
    const caracter = texto[i];
    if (caracter === '"' && entreComillas && texto[i + 1] === '"') {
      i++;
    } else if (caracter === '"') {
      entreComillas = !entreComillas;
    } else if (!entreComillas && (caracter === "\n" || caracter === "\r")) {
      break;
    } else if (!entreComillas && Object.prototype.hasOwnProperty.call(conteos, caracter)) {
      conteos[caracter]++;
    }
  }
  return Object.entries(conteos).sort((a, b) => b[1] - a[1])[0][0];
}

function normalizarEncabezadoCSV(valor) {
  return String(valor)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function obtenerIndicesCSV(encabezados) {
  const alias = {
    id: ["id", "folio", "folio fisico", "id boleto", "boleto id"],
    numeroA: ["numeroa", "numero a", "num a", "numero 1", "folio a", "boleto a", "numero"],
    numeroB: ["numerob", "numero b", "num b", "numero 2", "folio b", "boleto b"],
    vendido: ["vendido", "estado", "pagado", "estatus"],
    nombre: ["nombre", "titular", "participante", "comprador", "nombre comprador"],
    telefono: ["telefono", "celular", "movil", "phone"],
    fechaPago: ["fechapago", "fecha de pago", "fecha pago", "fehca de pago", "date paid", "payment date"],
    quienRecibio: ["quienrecibio", "quien recibio", "quien recibio el pago", "recibido por", "quien cobro", "cobrado por", "received by"]
  };
  const normalizados = encabezados.map(normalizarEncabezadoCSV);
  const indices = {};
  Object.entries(alias).forEach(([campo, nombres]) => {
    const indice = normalizados.findIndex(nombre => nombres.includes(nombre));
    if (indice >= 0) indices[campo] = indice;
  });
  return indices;
}

function cargarCSVBoletos(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    let nuevos = [];
    let errores = 0;
    try {
      const bytes = new Uint8Array(reader.result);
      let texto;
      if (bytes[0] === 0xff && bytes[1] === 0xfe) {
        texto = new TextDecoder("utf-16le").decode(bytes);
      } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
        texto = new TextDecoder("utf-16be").decode(bytes);
      } else {
        try {
          texto = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        } catch {
          texto = new TextDecoder("windows-1252").decode(bytes);
        }
      }
      const filas = parseCSV(texto);
      const indices = filas.length ? obtenerIndicesCSV(filas[0]) : {};
      const tieneEncabezados = indices.numeroA !== undefined && indices.numeroB !== undefined;
      if (tieneEncabezados) filas.shift();
      const columnas = tieneEncabezados
        ? indices
        : { id: 0, numeroA: 1, numeroB: 2, vendido: 3, nombre: 4, telefono: 5, fechaPago: 6, quienRecibio: 7 };
      const ids = new Set();
      let siguienteId = 1;
      filas.forEach(parts => {
        const idTexto = columnas.id === undefined ? "" : String(parts[columnas.id] || "").trim();
        const id = idTexto ? Number(idTexto) : siguienteId;
        const numeroATexto = String(parts[columnas.numeroA] || "").trim();
        const numeroBTexto = String(parts[columnas.numeroB] || "").trim();
        const numeroA = numeroValido(numeroATexto) ? formatearNumero(numeroATexto) : "";
        const numeroB = numeroValido(numeroBTexto) ? formatearNumero(numeroBTexto) : "";
        const estadoTexto = columnas.vendido === undefined
          ? ""
          : normalizarEncabezadoCSV(parts[columnas.vendido]);
        const vendido = estadoTexto
          ? ["si", "s", "yes", "true", "1", "vendido", "pagado", "paid"].includes(estadoTexto)
          : true;
        const estadoNoVendidoValido = ["no", "n", "false", "0", "no vendido", "no pagado", "disponible", "pendiente", "unpaid"];
        if (!Number.isInteger(id) || id < 1 || !numeroA || !numeroB || ids.has(id) ||
            (estadoTexto && !vendido && !estadoNoVendidoValido.includes(estadoTexto))) {
          errores++;
          return;
        }
        ids.add(id);
        siguienteId = Math.max(siguienteId, id + 1);
        nuevos.push({
          id,
          numeroA,
          numeroB,
          vendido,
          nombre: columnas.nombre === undefined ? "" : String(parts[columnas.nombre] || ""),
          telefono: columnas.telefono === undefined ? "" : String(parts[columnas.telefono] || ""),
          fechaPago: columnas.fechaPago === undefined ? "" : String(parts[columnas.fechaPago] || "").trim(),
          quienRecibio: columnas.quienRecibio === undefined ? "" : String(parts[columnas.quienRecibio] || "").trim()
        });
      });
    } catch (error) {
      mostrarToast(error.message || "No se pudo leer el archivo CSV.");
      event.target.value = "";
      return;
    }
    if (!nuevos.length) {
      mostrarToast("No se pudo cargar ningún boleto válido.");
      event.target.value = "";
      return;
    }
    if (!confirm(`Se cargarán ${nuevos.length} boletos válidos${errores ? ` y se omitirán ${errores} filas inválidas` : ""}. ¿Continuar?`)) return;
    state.boletos = nuevos;
    state.ganadores = [];
    if (!await guardarEstado()) return;
    renderTablaBoletos();
    mostrarToast(`${nuevos.length} boletos cargados.`);
    event.target.value = "";
  };
  reader.readAsArrayBuffer(file);
}

function exportarBoletos() {
  const filas = [["id", "numeroA", "numeroB", "vendido", "nombre", "telefono", "fechaPago", "quienRecibio"]];
  state.boletos.forEach(b => filas.push([
    b.id,
    formatearNumero(b.numeroA),
    formatearNumero(b.numeroB),
    b.vendido ? "Sí" : "No",
    b.nombre || "",
    b.telefono || "",
    b.fechaPago || "",
    b.quienRecibio || ""
  ]));
  const csv = "\uFEFF" + filas.map(fila => fila.map(valor => `"${String(valor).replaceAll('"', '""')}"`).join(",")).join("\r\n");
  descargarArchivo(csv, "boletos_rifa.csv", "text/csv;charset=utf-8");
}

async function guardarResultados() {
  const texto = document.getElementById("input-resultados").value;
  const nombre = document.getElementById("nombre-sorteo").value.trim();
  const numeros = texto.split(/[\n,;\s]+/).map(valor => valor.trim()).filter(valor => /^\d+$/.test(valor));
  state.resultadosLoteria = numeros.map((valor, i) => {
    const oficial = Number(valor);
    const last4 = oficial % 10000;
    const last3 = oficial % 1000;
    const coincidencias = generarCandidatosPorRango(last4, last3, state.config);
    return {
      orden: i + 1,
      oficial,
      last4,
      last3,
      candidatos: coincidencias,
      enRango: coincidencias.length > 0
    };
  });
  state.nombreSorteo = nombre || `Sorteo ${new Date().toLocaleDateString("es-MX")}`;
  state.ganadores = [];
  recalcularRangoResultados();
  if (!await guardarEstado()) return;
  if (await calcularGanadoresAutomatico() === false) return;
  renderInformacionEntrega();
  const enRango = state.resultadosLoteria.filter(r => r.enRango).length;
  const preview = document.getElementById("preview-resultados");
  preview.innerHTML = `Se guardaron ${state.resultadosLoteria.length} números. ${enRango} tienen últimas cuatro cifras dentro del rango configurado.`;
  preview.classList.remove("hidden");
  renderEstadoSorteo();
  mostrarToast("Resultados guardados.");
}

async function calcularGanadores() {
  if (!state.resultadosLoteria.length) return mostrarToast("Primero carga los resultados oficiales.");
  const vendidos = state.boletos.filter(b => b.vendido);
  if (!vendidos.length) return mostrarToast("No hay boletos vendidos.");
  const idsUnicos = new Set(vendidos.map(b => b.id));
  if (idsUnicos.size !== vendidos.length) {
    return mostrarToast("Hay folios vendidos duplicados. Corrige los IDs antes de calcular.");
  }
  if (!confirm("¿Calcular y reemplazar la lista actual de ganadores?")) return;
  if (await calcularGanadoresAutomatico() === false) return;
}

async function calcularGanadoresAutomatico() {
  if (!state.resultadosLoteria.length) return;
  const vendidos = state.boletos.filter(b => b.vendido);
  if (!vendidos.length) {
    state.ganadores = [];
    state.diagnosticoGanadores = [];
    return;
  }
  const usados = new Set();
  const resultadosUsados = new Set();
  const ganadores = [];
  const faltantes = [];
  const ajustes = [];
  for (let i = 0; i < state.resultadosLoteria.length; i++) {
    if (ganadores.length >= state.config.numPremios) break;
    if (resultadosUsados.has(i)) continue;
    const resultado = state.resultadosLoteria[i];
    const candidatos = Array.isArray(resultado.candidatos) && resultado.candidatos.length
      ? resultado.candidatos
      : generarCandidatosPorRango(resultado.last4, resultado.last3, state.config);
    let numeroGanador = null;
    let boleto = null;
    let numeroOficialGanador = resultado.oficial;
    let indiceResultadoUsado = i;
    for (const candidato of candidatos) {
      boleto = vendidos.find(b => !usados.has(b.id) && (Number(b.numeroA) === candidato || Number(b.numeroB) === candidato));
      if (boleto) {
        numeroGanador = candidato;
        break;
      }
    }
    if (!boleto) {
      for (let j = i + 1; j < state.resultadosLoteria.length; j++) {
        if (resultadosUsados.has(j)) continue;
        const resultadoSiguiente = state.resultadosLoteria[j];
        const candidatosSiguientes = Array.isArray(resultadoSiguiente.candidatos) && resultadoSiguiente.candidatos.length
          ? resultadoSiguiente.candidatos
          : generarCandidatosPorRango(resultadoSiguiente.last4, resultadoSiguiente.last3, state.config);
        for (const candidato of candidatosSiguientes) {
          boleto = vendidos.find(b => !usados.has(b.id) && (Number(b.numeroA) === candidato || Number(b.numeroB) === candidato));
          if (boleto) {
            numeroGanador = candidato;
            numeroOficialGanador = resultadoSiguiente.oficial;
            indiceResultadoUsado = j;
            resultadosUsados.add(j);
            break;
          }
        }
        if (boleto) break;
      }
    }
    if (!boleto) {
      faltantes.push({
        oficial: resultado.oficial,
        last4: resultado.last4,
        candidatos
      });
      continue;
    }
    resultadosUsados.add(i);
    resultadosUsados.add(indiceResultadoUsado);
    usados.add(boleto.id);
    const tipoAjuste = indiceResultadoUsado !== i
      ? "Siguiente número oficial disponible"
      : numeroGanador === resultado.last4
        ? "Coincidencia directa"
        : "Alternativa por últimas tres cifras";
    ajustes.push({
      premioNum: ganadores.length + 1,
      premioNombre: state.config.premios[ganadores.length] || `Premio ${ganadores.length + 1}`,
      oficialOriginal: resultado.oficial,
      oficialUsado: numeroOficialGanador,
      numeroGanador,
      boletoId: boleto.id,
      tipo: tipoAjuste
    });
    ganadores.push({
      premioNum: ganadores.length + 1,
      premioNombre: state.config.premios[ganadores.length] || `Premio ${ganadores.length + 1}`,
      numeroGanador,
      numeroOficial: numeroOficialGanador,
      boletoId: boleto.id,
      nombre: boleto.nombre || "Sin nombre",
      telefono: boleto.telefono || "",
      numeroA: boleto.numeroA,
      numeroB: boleto.numeroB
    });
  }

  for (let i = 0; i < state.resultadosLoteria.length && ganadores.length < state.config.numPremios; i++) {
    if (resultadosUsados.has(i)) continue;
    const resultado = state.resultadosLoteria[i];
    const candidatos = Array.isArray(resultado.candidatos) && resultado.candidatos.length
      ? resultado.candidatos
      : generarCandidatosPorRango(resultado.last4, resultado.last3, state.config);

    let boleto = null;
    let numeroGanador = null;
    for (const candidato of candidatos) {
      boleto = vendidos.find(b => !usados.has(b.id) && (Number(b.numeroA) === candidato || Number(b.numeroB) === candidato));
      if (boleto) {
        numeroGanador = candidato;
        break;
      }
    }
    if (!boleto) continue;

    resultadosUsados.add(i);
    usados.add(boleto.id);
    ajustes.push({
      premioNum: ganadores.length + 1,
      premioNombre: state.config.premios[ganadores.length] || `Premio ${ganadores.length + 1}`,
      oficialOriginal: resultado.oficial,
      oficialUsado: resultado.oficial,
      numeroGanador,
      boletoId: boleto.id,
      tipo: numeroGanador === resultado.last4 ? "Coincidencia directa" : "Alternativa por últimas tres cifras"
    });
    ganadores.push({
      premioNum: ganadores.length + 1,
      premioNombre: state.config.premios[ganadores.length] || `Premio ${ganadores.length + 1}`,
      numeroGanador,
      numeroOficial: resultado.oficial,
      boletoId: boleto.id,
      nombre: boleto.nombre || "Sin nombre",
      telefono: boleto.telefono || "",
      numeroA: boleto.numeroA,
      numeroB: boleto.numeroB
    });
  }

  if (ganadores.length < state.config.numPremios) {
    const boletosDisponibles = vendidos
      .filter(b => !usados.has(b.id))
      .slice()
      .sort((a, b) => Number(a.id) - Number(b.id));
    let siguienteResultado = 0;
    for (const boleto of boletosDisponibles) {
      if (ganadores.length >= state.config.numPremios) break;
      while (
        siguienteResultado < state.resultadosLoteria.length &&
        resultadosUsados.has(siguienteResultado)
      ) {
        siguienteResultado++;
      }
      const resultado = state.resultadosLoteria[siguienteResultado];
      usados.add(boleto.id);
      siguienteResultado++;
      const numeroGanador = [Number(boleto.numeroA), Number(boleto.numeroB)]
        .find(numero => numero >= state.config.min && numero <= state.config.max) ?? boleto.numeroA;
      ajustes.push({
        premioNum: ganadores.length + 1,
        premioNombre: state.config.premios[ganadores.length] || `Premio ${ganadores.length + 1}`,
        oficialOriginal: resultado ? resultado.oficial : 0,
        oficialUsado: resultado ? resultado.oficial : 0,
        numeroGanador,
        boletoId: boleto.id,
        tipo: "Siguiente boleto vendido disponible"
      });
      ganadores.push({
        premioNum: ganadores.length + 1,
        premioNombre: state.config.premios[ganadores.length] || `Premio ${ganadores.length + 1}`,
        numeroGanador,
        numeroOficial: resultado ? resultado.oficial : 0,
        boletoId: boleto.id,
        nombre: boleto.nombre || "Sin nombre",
        telefono: boleto.telefono || "",
        numeroA: boleto.numeroA,
        numeroB: boleto.numeroB
      });
    }
  }
  state.ganadores = ganadores;
  state.diagnosticoGanadores = faltantes;
  state.ajustesAsignacion = ajustes;
  if (!await guardarEstado()) return false;
  renderResultadoCalculo();
  renderListaGanadores();
  renderEstadoSorteo();
  mostrarToast(`Se asignaron ${ganadores.length} premios.`);
  return true;
}

function renderResultadoCalculo() {
  const contenedor = document.getElementById("resultado-calculo");
  if (!state.ganadores.length) {
    contenedor.innerHTML = `<p class="muted">Aún no hay ganadores calculados. Premios configurados: ${state.config.numPremios}.</p>${renderDiagnosticoFaltantes()}`;
    return;
  }
  contenedor.innerHTML = `
    <div class="notice" style="background:#effaf3;color:#166534;margin-bottom:12px">
      <strong>${state.ganadores.length} de ${state.config.numPremios} premios asignados</strong>
    </div>
  ` + state.ganadores.map(g => `
    <div class="calculation-row">
      <div class="calculation-row__number">${g.premioNum}</div>
      <div><strong>${escapeHtml(g.premioNombre)}</strong><div class="muted">Número ${formatearNumero(g.numeroGanador)} · Boleto #${escapeHtml(g.boletoId)} · ${escapeHtml(g.nombre)}</div></div>
    </div>
  `).join("") + renderRegistroAjustes() + renderDiagnosticoFaltantes();
}

function renderRegistroAjustes() {
  if (!Array.isArray(state.ajustesAsignacion) || !state.ajustesAsignacion.length) return "";
  return `
    <div class="notice" style="margin-top:16px;background:#f8fafc;color:#334155">
      <strong>Proceso de asignación</strong>
      <div style="margin-top:10px;display:grid;gap:8px">
        ${state.ajustesAsignacion.map(a => `
          <div style="border-bottom:1px solid #e2e8f0;padding-bottom:8px">
            <strong>Premio ${a.premioNum}: ${escapeHtml(a.premioNombre)}</strong>
            <div>Tipo: ${escapeHtml(a.tipo)}</div>
            <div>Número oficial original: ${escapeHtml(a.oficialOriginal || "—")}</div>
            <div>Número oficial usado: ${escapeHtml(a.oficialUsado || "—")}</div>
            <div>Número asignado: ${formatearNumero(a.numeroGanador)} · Boleto: #${escapeHtml(a.boletoId)}</div>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

function renderDiagnosticoFaltantes() {
  if (!Array.isArray(state.diagnosticoGanadores) || !state.diagnosticoGanadores.length) return "";
  const faltan = Math.max(0, state.config.numPremios - state.ganadores.length);
  return `
    <div class="notice" style="margin-top:16px;background:#fff7ed;color:#9a4d18">
      <strong>Faltan ${faltan} premio(s).</strong>
      <div style="margin-top:8px">
        ${state.diagnosticoGanadores.map(faltante => `
          <div>Número oficial ${escapeHtml(faltante.oficial)} → probó ${faltante.candidatos.map(formatearNumero).join(", ")}</div>
        `).join("")}
      </div>
    </div>
  `;
}

async function borrarGanadores() {
  if (!state.ganadores.length) return mostrarToast("No hay ganadores para borrar.");
  if (!confirm("¿Borrar únicamente la lista calculada de ganadores?")) return;
  state.ganadores = [];
  state.ajustesAsignacion = [];
  state.diagnosticoGanadores = [];
  if (!await guardarEstado()) return;
  renderResultadoCalculo();
  renderListaGanadores();
  renderEstadoSorteo();
  mostrarToast("Lista de ganadores borrada.");
}

document.getElementById("form-consulta").addEventListener("submit", event => {
  event.preventDefault();
  consultarBoleto();
});

function lanzarConfeti() {
  const esMovil = window.matchMedia("(max-width: 760px)").matches;
  const colores = ["#2563eb", "#f6c445", "#16a34a", "#ec4899", "#f97316", "#7c3aed"];

  document.querySelectorAll(".confetti-piece").forEach(pieza => pieza.remove());
  const cantidad = esMovil ? 110 : 70;
  for (let i = 0; i < cantidad; i++) {
    const pieza = document.createElement("span");
    pieza.className = "confetti-piece";
    pieza.style.setProperty("--confetti-x", `${(Math.random() - 0.5) * (esMovil ? 240 : 520)}px`);
    pieza.style.setProperty("--confetti-delay", `${Math.random() * 0.35}s`);
    pieza.style.setProperty("--confetti-duration", `${2.2 + Math.random() * (esMovil ? 2.2 : 1.5)}s`);
    pieza.style.setProperty("--confetti-color", colores[i % colores.length]);
    pieza.style.left = `${Math.random() * 100}%`;
    pieza.style.top = `${-15 - Math.random() * 20}%`;
    pieza.style.setProperty("--confetti-size", `${6 + Math.random() * 7}px`);
    pieza.style.setProperty("--confetti-spin", `${360 + Math.random() * 720}deg`);
    document.body.appendChild(pieza);
  }
  setTimeout(() => {
    document.querySelectorAll(".confetti-piece").forEach(pieza => pieza.remove());
  }, esMovil ? 5200 : 4000);
}

function consultarBoleto() {
  const input = document.getElementById("input-folio");
  const contenedor = document.getElementById("resultado-consulta");
  const valor = input.value.trim();
  if (!/^\d{4}$/.test(valor)) {
    contenedor.innerHTML = `<div class="result-card result-card--warning"><div class="result-card__icon">⚠️</div><h2>Escribe las cuatro cifras</h2><p>El número debe contener exactamente las cuatro cifras impresas en tu boleto.</p></div>`;
    input.focus();
    input.select();
    return;
  }
  if (!numeroValido(valor)) {
    contenedor.innerHTML = `<div class="result-card result-card--warning"><div class="result-card__icon">⚠️</div><h2>Escribe un número válido</h2><p>Verifica que las cuatro cifras estén dentro del rango configurado.</p></div>`;
    return;
  }
  const numero = Number(valor);
  const boleto = state.boletos.find(b => Number(b.numeroA) === numero || Number(b.numeroB) === numero);
  if (!boleto) {
    contenedor.innerHTML = `<div class="result-card result-card--neutral"><div class="result-card__icon">🔎</div><h2>Número no encontrado</h2><p>Verifica las cifras impresas en tu boleto físico.</p></div>`;
    return;
  }
  if (!boleto.vendido) {
    contenedor.innerHTML = `<div class="result-card result-card--warning"><div class="result-card__icon">🎫</div><h2>Boleto no vendido</h2><p>Este folio no está marcado como vendido o pagado.</p></div>`;
    return;
  }
  const ganador = state.ganadores.find(g => g.boletoId === boleto.id);
  if (ganador) {
    const medalInfo = {
      1: { clase: "diamond", icono: "1", etiqueta: "Primer premio" },
      2: { clase: "gold", icono: "2", etiqueta: "Segundo premio" },
      3: { clase: "silver", icono: "3", etiqueta: "Tercer premio" },
      4: { clase: "bronze", icono: "4", etiqueta: "Cuarto premio" }
    };
    const premioEspecial = medalInfo[ganador.premioNum];
    const claseEspecial = premioEspecial ? ` celebration-${premioEspecial.clase}` : "";
    const iconoEspecial = premioEspecial ? premioEspecial.icono : "🎉";
    const etiquetaEspecial = premioEspecial ? premioEspecial.etiqueta : "Resultado ganador";
    contenedor.innerHTML = `
      <div class="winner-celebration${claseEspecial}" role="status" aria-live="assertive">
        <div class="celebration-confetti" aria-hidden="true">
          <span></span><span></span><span></span><span></span><span></span><span></span>
          <span></span><span></span><span></span><span></span><span></span><span></span>
        </div>
        <div class="celebration-badge" aria-hidden="true">
          <div class="celebration-rays"></div>
          <div class="celebration-trophy">${iconoEspecial}</div>
        </div>
        <p class="celebration-kicker">${etiquetaEspecial}</p>
        <h2>¡Felicidades, ganaste!</h2>
        <div class="celebration-prize">${escapeHtml(ganador.premioNombre)}</div>
        <div class="celebration-ticket">
          <span>Boleto ganador</span>
          <strong>${formatearNumero(ganador.numeroGanador)}</strong>
        </div>
      </div>`;
    lanzarConfeti();
    return;
  }
  if (!state.ganadores.length) {
    contenedor.innerHTML = `<div class="result-card result-card--neutral"><div class="result-card__icon">🎟️</div><h2>Boleto válido y participando</h2><p>Aún no se han publicado los resultados o no hay premios asignados.</p><div class="details"><span>Tus números: ${formatearNumero(boleto.numeroA)} y ${formatearNumero(boleto.numeroB)}</span></div></div>`;
    return;
  }
  let distancia = Infinity;
  let masCercano = null;
  [boleto.numeroA, boleto.numeroB].forEach(n => {
    state.ganadores.forEach(g => {
      const actual = Math.abs(Number(n) - Number(g.numeroGanador));
      if (actual < distancia) {
        distancia = actual;
        masCercano = g.numeroGanador;
      }
    });
  });
  let mensaje = `La diferencia con el número ganador más cercano fue de ${distancia}.`;
  if (distancia <= 5) mensaje = `¡Estuviste muy cerca! Solo ${distancia} número${distancia === 1 ? "" : "s"} de diferencia.`;
  else if (distancia <= 20) mensaje = `Estuviste relativamente cerca (${distancia} números de diferencia).`;
  contenedor.innerHTML = `<div class="result-card ${distancia <= 5 ? "result-card--close" : "result-card--neutral"}"><div class="result-card__icon">${distancia <= 5 ? "😅" : "🎫"}</div><h2>No resultaste ganador esta vez</h2><p>${mensaje}</p><div class="details"><span>Tus números: ${formatearNumero(boleto.numeroA)} y ${formatearNumero(boleto.numeroB)}</span><span>Número más cercano: ${formatearNumero(masCercano)}</span></div></div>`;
}

function renderListaGanadores() {
  const contenedor = document.getElementById("lista-ganadores");
  const info = document.getElementById("info-sorteo");
  if (!contenedor || !info) return;
  if (!state.ganadores.length) {
    contenedor.innerHTML = `<p class="muted" style="text-align:center;padding:40px 0">Los resultados se publicarán después del sorteo oficial.</p>`;
    info.textContent = state.nombreSorteo ? `Sorteo: ${state.nombreSorteo}` : "Aún no se han cargado resultados.";
    return;
  }
  info.textContent = state.nombreSorteo || "Resultados publicados";
  contenedor.innerHTML = state.ganadores.map(g => `
    <article class="winner-row">
      <div class="winner-row__number">${g.premioNum}</div>
      <div><h3>${escapeHtml(g.premioNombre)}</h3><p>Boleto ganador: ${formatearNumero(g.numeroGanador)}</p></div>
    </article>
  `).join("");
}

function cargarCamposConfiguracion() {
  document.getElementById("cfg-nombre").value = state.nombreColegio;
  document.getElementById("cfg-min").value = state.config.min;
  document.getElementById("cfg-max").value = state.config.max;
  document.getElementById("cfg-premios").value = state.config.numPremios;
  document.getElementById("cfg-lista-premios").value = state.config.premios.join("\n");
  document.getElementById("cfg-fecha-entrega").value = state.fechaEntrega;
  document.getElementById("cfg-requisitos-entrega").value = state.requisitosEntrega;
  document.getElementById("cfg-avisos").value = state.avisos;
  document.getElementById("cfg-restricciones").value = state.restricciones;
  document.getElementById("nombre-sorteo").value = state.nombreSorteo;
  document.getElementById("input-resultados").value = state.resultadosLoteria.map(r => r.oficial).join("\n");
  renderResultadoCalculo();
}

document.getElementById("file-logo").addEventListener("change", event => {
  const file = event.target.files[0];
  if (!file) return;
  if (file.size > 1024 * 1024) {
    event.target.value = "";
    return mostrarToast("El logo debe pesar menos de 1 MB.");
  }
  const reader = new FileReader();
  reader.onload = () => {
    state.logo = String(reader.result);
    renderIdentidad();
    mostrarToast("Logo preparado. Guarda la configuración.");
  };
  reader.readAsDataURL(file);
});

async function guardarConfiguracion() {
  const min = Number(document.getElementById("cfg-min").value);
  const max = Number(document.getElementById("cfg-max").value);
  const numPremios = Number(document.getElementById("cfg-premios").value);
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max > 99999 || min > max) {
    return mostrarToast("El rango de números no es válido.");
  }
  if (!Number.isInteger(numPremios) || numPremios < 1 || numPremios > 500) {
    return mostrarToast("La cantidad de premios no es válida.");
  }
  const lista = document.getElementById("cfg-lista-premios").value.split("\n").map(v => v.trim()).filter(Boolean);
  state.nombreColegio = document.getElementById("cfg-nombre").value.trim() || "Liceo Carl Ransom Rogers";
  state.config = { min, max, numPremios, premios: lista.length ? lista : Array.from({ length: numPremios }, (_, i) => `Premio ${i + 1}`) };
  state.fechaEntrega = document.getElementById("cfg-fecha-entrega").value;
  state.requisitosEntrega = document.getElementById("cfg-requisitos-entrega").value.trim();
  state.avisos = document.getElementById("cfg-avisos").value.trim();
  state.restricciones = document.getElementById("cfg-restricciones").value.trim();
  recalcularRangoResultados();
  state.ganadores = [];
  if (!await guardarEstado()) return;
  await calcularGanadoresAutomatico();
  renderIdentidad();
  renderInformacionEntrega();
  renderEstadoSorteo();
  mostrarToast("Configuración guardada.");
}

function exportarTodo() {
  descargarArchivo(JSON.stringify(state, null, 2), "rifa_respaldo.json", "application/json");
}

function importarTodo(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const data = JSON.parse(String(reader.result));
      if (!data || typeof data !== "object") throw new Error("Formato inválido");
      if (!confirm("Esta acción reemplazará los datos actuales con el respaldo. ¿Continuar?")) return;
      state = normalizarEstado(data);
      if (!await guardarEstado()) return;
      renderIdentidad();
      renderInformacionEntrega();
      renderEstadoSorteo();
      cargarCamposConfiguracion();
      renderTablaBoletos();
      renderListaGanadores();
      mostrarToast("Respaldo importado correctamente.");
    } catch (error) {
      mostrarToast("El archivo JSON no tiene un formato válido.");
    } finally {
      event.target.value = "";
    }
  };
  reader.readAsText(file, "UTF-8");
}

async function resetearTodo() {
  if (!confirm("¿Eliminar todos los boletos, resultados, ganadores y configuración?")) return;
  localStorage.removeItem(STORAGE_KEY);
  state = structuredClone(estadoInicial);
  if (await guardarEstado()) location.reload();
}

function descargarArchivo(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function imprimirExpediente() {
  if (!state.ganadores.length) {
    mostrarToast("Calcula los ganadores antes de generar el expediente.");
    return;
  }
  const contenedor = document.getElementById("print-dossier");
  const fechaEntrega = state.fechaEntrega
    ? new Date(`${state.fechaEntrega}T12:00:00`).toLocaleDateString("es-MX", {
        year: "numeric",
        month: "long",
        day: "numeric"
      })
    : "Por definir";
  const lista = texto => String(texto || "")
    .split(/\r?\n/)
    .map(linea => linea.trim())
    .filter(Boolean)
    .map(linea => `<li>${escapeHtml(linea)}</li>`)
    .join("");
  const filasGanadores = state.ganadores.map(ganador => {
    const boleto = state.boletos.find(item => item.id === ganador.boletoId);
    return `
      <tr>
        <td>${escapeHtml(ganador.premioNum)}</td>
        <td>${escapeHtml(ganador.premioNombre)}</td>
        <td>${formatearNumero(ganador.numeroGanador)}</td>
        <td>${boleto ? `${formatearNumero(boleto.numeroA)} / ${formatearNumero(boleto.numeroB)}` : `${formatearNumero(ganador.numeroA)} / ${formatearNumero(ganador.numeroB)}`}</td>
        <td>#${escapeHtml(ganador.boletoId)}</td>
        <td>${escapeHtml(boleto?.nombre || ganador.nombre || "Sin nombre")}</td>
        <td>${escapeHtml(ganador.telefono || boleto?.telefono || "—")}</td>
        <td>${ganador.numeroOficial ? formatearNumero(ganador.numeroOficial) : "—"}</td>
      </tr>
    `;
  }).join("");
  const filasParticipantes = state.boletos
    .filter(boleto => boleto.vendido)
    .slice()
    .sort((a, b) => Number(a.id) - Number(b.id))
    .map(boleto => `
      <tr>
        <td>#${escapeHtml(boleto.id)}</td>
        <td>${formatearNumero(boleto.numeroA)} / ${formatearNumero(boleto.numeroB)}</td>
        <td>${escapeHtml(boleto.nombre || "Sin nombre")}</td>
        <td>${escapeHtml(boleto.telefono || "—")}</td>
        <td>${escapeHtml(boleto.fechaPago || "—")}</td>
        <td>${escapeHtml(boleto.quienRecibio || "—")}</td>
      </tr>
    `).join("");
  const recibos = state.ganadores.map(ganador => {
    const boleto = state.boletos.find(item => item.id === ganador.boletoId);
    return `
      <section class="receipt-page">
        <h2>Constancia individual de recepción</h2>
        <p><strong>${escapeHtml(state.nombreColegio)}</strong> · ${escapeHtml(state.nombreSorteo || "Rifa escolar")}</p>
        <p>Se hace constar la entrega del premio <strong>${escapeHtml(ganador.premioNombre)}</strong> a:</p>
        <p class="receipt-name">${escapeHtml(boleto?.nombre || ganador.nombre || "Sin nombre")}</p>
        <p>Teléfono: ${escapeHtml(ganador.telefono || boleto?.telefono || "—")} · Boleto #${escapeHtml(ganador.boletoId)}</p>
        <p>Número ganador: <strong>${formatearNumero(ganador.numeroGanador)}</strong></p>
        <p>Números impresos del boleto: <strong>${boleto ? `${formatearNumero(boleto.numeroA)} y ${formatearNumero(boleto.numeroB)}` : `${formatearNumero(ganador.numeroA)} y ${formatearNumero(ganador.numeroB)}`}</strong></p>
        <p>Fecha de entrega programada: ${escapeHtml(fechaEntrega)}</p>
        <p>La persona ganadora declara recibir el premio descrito a su entera satisfacción.</p>
        <div class="receipt-signatures"><div>Firma de quien recibe</div><div>Nombre y firma de quien entrega</div></div>
        <p class="receipt-date">Fecha de recepción: __________________________________</p>
      </section>
    `;
  }).join("");
  contenedor.innerHTML = `
    <header class="dossier-header">
      <h1>Expediente de la rifa escolar</h1>
      <p>${escapeHtml(state.nombreColegio)} · ${escapeHtml(state.nombreSorteo || "Sorteo sin nombre")}</p>
      <p>Generado: ${escapeHtml(new Date().toLocaleDateString("es-MX"))} · Entrega: ${escapeHtml(fechaEntrega)}</p>
    </header>
    <h2>Ganadores y premios</h2>
    <table class="dossier-table">
      <thead><tr><th>Premio</th><th>Descripción</th><th>Núm. ganador</th><th>Números del boleto</th><th>Folio</th><th>Participante</th><th>Teléfono</th><th>Núm. oficial</th></tr></thead>
      <tbody>${filasGanadores}</tbody>
    </table>
    <h2>Participantes con boleto vendido</h2>
    <table class="dossier-table">
      <thead><tr><th>Folio</th><th>Números</th><th>Participante</th><th>Teléfono</th><th>Fecha de pago</th><th>Quién recibió el pago</th></tr></thead>
      <tbody>${filasParticipantes || "<tr><td colspan='4'>No hay participantes registrados.</td></tr>"}</tbody>
    </table>
    <h2>Avisos y condiciones</h2>
    <ul>${lista(state.avisos) || "<li>Sin avisos adicionales.</li>"}</ul>
    <h2>Restricciones</h2>
    <ul>${lista(state.restricciones) || "<li>Sin restricciones adicionales.</li>"}</ul>
    <h2>Requisitos para recibir el premio</h2>
    <p>Fecha de entrega programada: ${escapeHtml(fechaEntrega)}</p>
    <ul>${lista(state.requisitosEntrega) || "<li>Presentar el boleto ganador e identificación oficial.</li>"}</ul>
    <h2>Reglas de asignación</h2>
    <ul>
      <li>Solo participan boletos vendidos y pagados.</li>
      <li>Se utilizan las últimas cuatro cifras de los resultados oficiales y, cuando aplica, las últimas tres cifras en bloques de mil.</li>
      <li>Cada boleto puede recibir un solo premio; los números de boleto se manejan como cadenas de cinco dígitos, incluidos ceros iniciales.</li>
      <li>${state.ajustesAsignacion.some(ajuste => ajuste.tipo === "Siguiente boleto vendido disponible") ? "Los lugares restantes se asignaron al siguiente boleto vendido disponible, en orden y sin repetir boletos." : "No se aplicó asignación por siguiente boleto vendido disponible."}</li>
    </ul>
    ${recibos}
  `;
  document.body.classList.add("imprimiendo-expediente");
  window.addEventListener("afterprint", () => document.body.classList.remove("imprimiendo-expediente"), { once: true });
  window.print();
}

async function init() {
  cargarEstado();
  datosLocalesPendientes = structuredClone(state);
  await cargarEstadoRemoto();

  if (sessionStorage.getItem("rifa_admin_ok") === "1") {
    try {
      const sesion = await fetch(ADMIN_AUTH_API, { credentials: "same-origin", cache: "no-store" });
      if (sesion.ok) {
        const estadoAdmin = await cargarEstadoRemoto(true);
        if (estadoAdmin === "error") {
          establecerAdminSoloLectura(true);
        }
      } else {
        sessionStorage.removeItem("rifa_admin_ok");
        state = estadoPublicoLocal(datosLocalesPendientes);
      }
    } catch (error) {
      console.warn("No se pudo restaurar la sesión de administración.", error);
      sessionStorage.removeItem("rifa_admin_ok");
      state = estadoPublicoLocal(datosLocalesPendientes);
    }
  }

  renderIdentidad();
  renderInformacionEntrega();
  renderEstadoSorteo();
  renderTablaBoletos();
  renderListaGanadores();
  renderResultadoCalculo();
  mostrarSeccion("consulta");

  document.getElementById("admin-panel").addEventListener("input", event => {
    if (event.target.id !== "buscar-boletos" && event.target.type !== "file") {
      cambiosFormularioPendientes = true;
    }
  });

  const inputFolio = document.getElementById("input-folio");
  inputFolio.addEventListener("input", () => {
    inputFolio.value = inputFolio.value.replace(/\D/g, "").slice(0, 4);
  });

  setInterval(async () => {
    if (comprobandoCambiosRemotos) return;
    comprobandoCambiosRemotos = true;
    const autenticado = sessionStorage.getItem("rifa_admin_ok") === "1";
    try {
      const version = await consultarVersionRemota(autenticado);
      if (autenticado) {
        if (version.empty) {
          estadoRemotoDisponible = true;
          estadoRemotoVacio = true;
          estadoRemotoETag = null;
          establecerAdminSoloLectura(false);
          document.getElementById("guardar-compartido").textContent = "Iniciar base compartida";
        } else if (!version.unchanged) {
          await sincronizarAdminAutomaticamente(version, version.etag);
        }
      } else if (!version.unchanged && version.state) {
        state = normalizarEstado(version.state);
        estadoRemotoETag = version.etag;
        estadoRemotoDisponible = true;
        estadoRemotoVacio = false;
        renderEstadoSincronizacionPublica();
        mostrarToast("Resultados actualizados.");
      }
    } catch (error) {
      if (autenticado && /sesión de administrador expiró/i.test(error.message)) {
        sessionStorage.removeItem("rifa_admin_ok");
        actualizarVistaAdmin();
        await cargarEstadoRemoto();
        renderEstadoSincronizacionPublica();
      } else {
        console.warn("No se pudo comprobar si hay cambios compartidos.", error);
        if (autenticado) {
          estadoRemotoDisponible = false;
          estadoRemotoETag = null;
          establecerAdminSoloLectura(true);
          mostrarToast(
            "La sesión sigue activa, pero no se pudo consultar la base compartida. El panel queda en solo lectura.",
            8000
          );
        } else {
          actualizarAvisoSincronizacion(
            "No se pudo actualizar la información compartida. Los datos podrían no estar actualizados.",
            "error"
          );
        }
      }
    } finally {
      comprobandoCambiosRemotos = false;
    }
  }, 5000);
}

init();
