import { describe, expect, it } from "vitest";
import { billingStatus, confirmHandover, EMPTY_LEDGER, handoverOf, reviseContract } from "@/lib/ledger";
import type { Project } from "@/types";

const ctx = { actor: "Planta", now: "2026-11-20T12:00:00.000Z" };
const project = {
  id: "reparacion",
  status: "production",
  salesPrice: 1000,
  items: [{ id: "lote", name: "Mesas", quantity: 11, completedUnits: 5 }],
} as Project;

describe("entregas parciales", () => {
  it("registra dos entregas sobre la misma OT sin emitir facturas ni cobrar", () => {
    const contract = reviseContract(EMPTY_LEDGER, { ...project, items: [{ ...project.items[0], quantity: 8 }] }, 1600, "Tres unidades adicionales", ctx);
    const first = { date: "2026-10-08", quantities: { lote: 5 } };
    const partial = confirmHandover(contract, project, first, ctx);
    expect(handoverOf(partial, project)).toBeNull();
    expect(() => confirmHandover(partial, project, first, ctx)).toThrow();
    const finished = { ...project, items: [{ ...project.items[0], completedUnits: 11 }] };
    const complete = confirmHandover(partial, finished, { date: "2026-11-13", quantities: { lote: 6 } }, ctx);
    expect(complete.handovers).toHaveLength(2);
    expect(handoverOf(complete, finished)?.date).toBe("2026-11-13");
    expect(billingStatus(finished, complete)).toMatchObject({ contracted: 1600, invoiced: 0, collected: 0 });
  });

  it("rechaza cantidades superiores al avance, fechas inválidas y entregas de otro lote", () => {
    const invalid: Array<Parameters<typeof confirmHandover>[2]> = [
      { date: "2026-10-08", quantities: { lote: 6 } },
      { date: "2026-10-08", quantities: { otro: 1 } },
      { date: "2026-02-30", quantities: { lote: 1 } },
    ];
    for (const input of invalid) {
      expect(() => confirmHandover(EMPTY_LEDGER, project, input, ctx)).toThrow();
    }
  });
});
