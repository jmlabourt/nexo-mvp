// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { computeCalculator, initialCalcState, newProductRow, productInputs } from "@/components/budget/calculator-state";
import { buildQaFiveProjects, QA_SAVED_AT } from "@/lib/demo/qa-five-projects";
import { billingStatus, confirmHandover, draftBom, publishBom, registerSalesInvoice, startBomDraft } from "@/lib/ledger";
import { expandedProjectAt, projectInterventions, type ExpansionInput } from "@/lib/project-expansion";
import { withPublishedBom } from "@/lib/bom-needs";
import { materialActualCost } from "@/lib/calculations";
import { changeStatus } from "@/lib/project-operations";
import { closeCheck, economicView, profitView } from "@/lib/tablero";
import { EMPTY_STOCK, projectHoldings } from "@/lib/stock";
import type { Ledger } from "@/types";
import { readDemo } from "@/store/demo-local";
import { useAppStore } from "@/store/use-app-store";
import { line, project } from "./helpers";

const st = useAppStore.getState;
const item = { id: "lote-prueba", name: "Exhibidores ficticios", quantity: 8, completedUnits: 0, rubros: [] };
const labor = { rubro: "carpinteria_madera" as const, hours: 15, workers: 2 };
const date = "2026-11-02";

function ok<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

it("valoriza dos categorías para un rubro sin multiplicar las horas por unidades", () => {
  const quote = initialCalcState(0);
  quote.products = [{ ...newProductRow("Reparación de prueba"), quantity: "8" }];
  const row = quote.products[0].rubros[0];
  Object.assign(row, { materials: [], hours: "11", workers: "2", staffCategoryId: "jr", additionalLabor: [{ categoryId: "sr", hours: "4" }] });
  const result = computeCalculator(quote, "", {
    projects: [], rates: [], hoursPerDay: 8, overtimeMultiplier: 1.5, salesPrice: 5000, isDemo: false, quoteDate: date,
    staffCategories: [
      { id: "jr", name: "Junior ficticio", category: "labor", hourlyCost: 100 },
      { id: "sr", name: "Senior ficticio", category: "labor", hourlyCost: 200 },
    ],
  });
  expect(result.errors).toEqual([]);
  expect(result.schedule.neededDays).toBe(0.94);
  expect(result.lines.map(({ staffCategoryId, quantity, unitCost }) => [staffCategoryId, quantity, unitCost])).toEqual([["jr", 11, 100], ["sr", 4, 200]]);
  expect(productInputs(quote)[0].rubros).toMatchObject([{ hours: 15, workers: 2 }]);
});

it("registra una ampliación, abastece, ejecuta y factura sobre la misma OT de prueba", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(QA_SAVED_AT);
  const { data } = buildQaFiveProjects();
  const operator = data.operators.find((row) => row.id === "qa-carp")!;
  const junior = { ...operator, id: "sim-junior", name: "Junior simulado" };
  data.operators.push(junior);
  data.ledger.staffCategories!.push({ id: "sim-junior", name: "Junior simulado", category: "labor", hourlyCost: 130, active: true });
  data.ledger.personnel!.push({
    employeeId: junior.id, view: "operario", enabled: true, productive: true, categoryIds: ["sim-junior"],
    enabledRubros: [labor.rubro], workDays: [1, 2, 3, 4, 5],
  });

  const initial = changeStatus(project({ items: [item], status: "quotation", salesPrice: 10000 }), "approved", { actor: "Admin ficticia", now: "2026-10-01T15:00:00Z" });
  useAppStore.setState({
    ...data, demoLocal: true, isDemo: true, currentMode: "administracion", actingOperatorId: "qa-administracion", role: "owner",
    projects: [initial], assignments: [], orders: [], stock: EMPTY_STOCK, deliveries: [], dayExceptions: [],
  });
  const current = () => st().projects[0];
  const switchMode = (mode: "administracion" | "compras" | "jefe_planta" | "operario" | "gerencia", actor = `qa-${mode}`) => useAppStore.setState({ currentMode: mode, actingOperatorId: actor });
  const material = data.ledger.materialCatalog!.find((row) => row.id === "mat-mdf")!;
  const input: ExpansionInput = {
    reference: "SIM-02", reason: "Adaptaciones adicionales simuladas", approvedOn: "2026-10-08", commercialAmount: 7000,
    addedUnits: { [item.id]: 3 },
    interventions: [
      { itemId: item.id, name: "Reparación simulada", affectedUnits: 8, unitReferences: [], rubros: [labor],
        lines: [line("materials", 4, 100, { materialId: material.id, description: material.name, unit: material.unit, rubro: labor.rubro }),
          line("labor", 15, 100, { unit: "h", rubro: labor.rubro })] },
      { itemId: item.id, name: "Refuerzo simulado", affectedUnits: 5, unitReferences: ["1", "3", "5", "6", "8"], rubros: [{ ...labor, hours: 5 }],
        lines: [line("labor", 5, 100, { unit: "h", rubro: labor.rubro })] },
    ],
  };
  ok(st().recordLedger(["administracion"], (l, ctx) => startBomDraft(l, current(), item.id, ctx)));
  expect(draftBom(st().ledger, initial.id, item.id)?.lines).toEqual([]);
  const snapshot = localStorage.getItem("blerp-demo:datos");
  const incomplete = {...input.interventions[1], rubros:[], lines:[]};
  const rejected = st().approveExpansionLocal(initial.id, {...input, interventions:[input.interventions[0],incomplete]});
  expect(rejected).toMatchObject({ok:false,error:expect.stringMatching(/líneas de costo/)});
  expect(localStorage.getItem("blerp-demo:datos")).toBe(snapshot);
  expect(current()).toEqual(initial);
  expect(projectInterventions(st().ledger,initial.id)).toEqual([]);
  ok(st().approveExpansionLocal(initial.id, input));
  expect(st().approveExpansionLocal(initial.id, input).ok).toBe(false);
  expect(current().baseline).toEqual(initial.baseline);
  expect(expandedProjectAt(current(), st().ledger, "2026-10-07").items).toMatchObject([{ quantity: 8 }]);
  expect(current().items).toMatchObject([{ quantity: 11, rubros: [{ hours: 20 }] }]);
  const [repair, reinforcement] = projectInterventions(st().ledger, initial.id);
  expect([repair.affectedUnits, reinforcement.affectedUnits]).toEqual([8, 5]);
  expect(closeCheck(current(), st().ledger, st().stock, []).blockers.join(" ")).toContain("Intervenciones pendientes");
  expect(profitView(current(), st().ledger).final).toBeNull();

  // Compras ve el adicional cuando se publica su BOM.
  expect(withPublishedBom(current(), st().ledger).budgetLines.some((row) => row.category === "materials")).toBe(false);
  const draft = draftBom(st().ledger, initial.id, item.id)!;
  ok(st().recordLedger(["administracion"], (l, ctx) => publishBom(l, draft.id, ctx)));
  const need = withPublishedBom(current(), st().ledger).budgetLines.find((row) => row.category === "materials")!;
  expect(need).toMatchObject({ quantity: 4, interventionId: repair.id });

  // Planta organiza el trabajo antes de recibir materiales.
  switchMode("jefe_planta");
  const [assignment] = ok(st().saveAssignmentsBatch("SIM-ASG", [{
    projectId: initial.id, itemId: item.id, interventionId: repair.id, operatorId: "qa-carp",
    rubro: labor.rubro, date, plannedHours: 2,
  }]));
  const [secondAssignment] = ok(st().saveAssignmentsBatch("SIM-ASG-JR", [{
    projectId: initial.id, itemId: item.id, interventionId: reinforcement.id, operatorId: junior.id,
    rubro: labor.rubro, date, plannedHours: 3,
  }]));
  switchMode("compras");
  const order = ok(st().saveOrder({ supplier: "Proveedor simulado", date, lines: [{
    projectId: initial.id, budgetLineId: need.id, materialId: material.id, materialName: material.name,
    unit: material.unit, quantity: 4, unitCost: 100,
  }] }));
  ok(st().sendOrder(order));
  const orderLine = st().orders.find((row) => row.id === order)!.lines[0].id;
  ok(st().receiveOrder(order, [{ lineId: orderLine, quantity: 2 }]));
  expect(materialActualCost(current().materialUsages)).toBe(0);
  expect(projectHoldings(st().stock, initial.id)[0].quantity).toBe(2);

  switchMode("operario", "qa-carp");
  const work = { requestId: "SIM-HOURS", projectId: initial.id, itemId: item.id, operatorId: "qa-carp", rubro: labor.rubro, date, hours: 2, assignmentId: assignment };
  ok(st().executeWorkLocal(work));
  ok(st().executeWorkLocal(work));
  expect(current().actualEntries).toMatchObject([{ interventionId: repair.id, labor: { hours: 2 } }]);

  switchMode("operario", junior.id);
  ok(st().executeWorkLocal({ ...work, requestId: "SIM-HOURS-JR", operatorId: junior.id, assignmentId: secondAssignment, hours: 3 }));
  expect(current().actualEntries[1]).toMatchObject({ interventionId: reinforcement.id, amount: 390 });

  switchMode("jefe_planta");
  ok(st().directMaterialUsage({
    projectId: initial.id, itemId: item.id, interventionId: repair.id, materialId: material.id, quantity: 2,
    source: "project", date, consumed: 1, waste: 0, leftover: 1,
  }));
  expect(materialActualCost(current().materialUsages)).toBe(100);
  expect(current().materialUsages.every((row) => row.interventionId === repair.id)).toBe(true);
  ok(st().completeInterventionLocal(initial.id, repair.id));
  ok(st().completeInterventionLocal(initial.id, reinforcement.id));
  const handover = (units: number) => ok(st().recordLedger(["jefe_planta"], (ledger, ctx) =>
    confirmHandover(ledger, current(), { date, quantities: { [item.id]: units } }, ctx)));
  ok(st().setCompletedUnits(initial.id, item.id, 5));
  handover(5);
  ok(st().setCompletedUnits(initial.id, item.id, 11));
  handover(6);
  const deliveries = st().ledger.handovers.filter((row) => row.projectId === initial.id);
  expect(deliveries).toHaveLength(2);
  expect(billingStatus(current(), st().ledger)).toMatchObject({ contracted: 17000, collected: 0, invoiced: 0 });

  switchMode("administracion");
  for (const [index, amount] of [8200, 8800].entries()) {
    ok(st().recordLedger(["administracion"], (l, ctx) => registerSalesInvoice(l, current(), {
      date, number: `SIM-FACTURA-${index}`, handoverId: deliveries[index].id, amount,
    }, ctx)));
  }
  expect(billingStatus(current(), st().ledger)).toMatchObject({ invoiced: 17000, collected: 0 });
  switchMode("gerencia");
  expect((readDemo()?.ledger as Ledger | undefined)?.contractRevisions.some((row) => row.expansion?.reference === input.reference)).toBe(true);
  expect(economicView(current(), st().ledger, QA_SAVED_AT.slice(0, 10)).econ).toMatchObject({
    salesPrice: 17000, budgetTotal: 2400, expectedProfit: 14600,
  });
  expect(profitView(current(), st().ledger).toDate).toMatchObject({ contract: 17000, partial: true, cost: current().actualEntries.reduce((sum, entry) => sum + entry.amount, 100) });
});
