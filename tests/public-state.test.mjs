import assert from "node:assert/strict";
import test from "node:test";
import { estadoPublico } from "../netlify/functions/raffle-state.mjs";

test("public state retains ticket and winner lookup data but removes participant details", () => {
  const publicState = estadoPublico({
    password: "must-not-be-published",
    internalAdminNote: "private top-level data",
    nombreSorteo: "Sorteo escolar",
    config: { min: 1, max: 1000, numPremios: 1, premios: ["Premio principal"], adminOnly: "private config data" },
    boletos: [{
      id: 8,
      numeroA: "00123",
      numeroB: "00987",
      vendido: true,
      nombre: "Participante privado",
      telefono: "5551234567",
      fechaPago: "2026-03-01",
      quienRecibio: "Administración",
      privateNote: "private ticket data"
    }],
    resultadosLoteria: [{
      orden: 1,
      oficial: 123,
      last4: 123,
      last3: 123,
      candidatos: [123],
      enRango: true,
      privateNote: "private result data"
    }],
    ganadores: [{
      premioNum: 1,
      premioNombre: "Premio principal",
      numeroGanador: "00123",
      numeroOficial: 123,
      boletoId: 8,
      numeroA: "00123",
      numeroB: "00987",
      nombre: "Participante privado",
      telefono: "5551234567"
    }]
  });

  assert.equal(publicState.nombreSorteo, "Sorteo escolar");
  assert.equal(publicState.internalAdminNote, undefined);
  assert.equal(publicState.config.adminOnly, undefined);
  assert.equal(publicState.resultadosLoteria[0].privateNote, undefined);
  assert.equal(publicState.boletos[0].numeroA, "00123");
  assert.equal(publicState.boletos[0].nombre, undefined);
  assert.equal(publicState.boletos[0].telefono, undefined);
  assert.equal(publicState.boletos[0].privateNote, undefined);
  assert.equal(publicState.ganadores[0].premioNombre, "Premio principal");
  assert.equal(publicState.ganadores[0].nombre, undefined);
  assert.equal(publicState.ganadores[0].telefono, undefined);
  assert.equal(publicState.password, undefined);
});
