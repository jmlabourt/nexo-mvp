import { expect, it } from "vitest";
import { EMPTY_LEDGER } from "@/lib/ledger";
import { buildClosureSnapshot } from "@/lib/closure-snapshot";
import { closeCheck, profitView } from "@/lib/tablero";
import { demoData } from "@/store/use-app-store";
import { line, project, usage } from "./helpers";

it("mantiene provisional el resultado si hay material cotizado y no hay observación real", () => {
  const p = project({ budgetLines: [line("materials", 2, 50)] });
  const { stock } = demoData();
  const warnings = closeCheck(p, EMPTY_LEDGER, { ...stock, lots: [], movements: [] }, []).warnings;
  expect(warnings).toContain("Falta registrar el costo real de materiales.");
  const closed = { ...p, isClosed: true, status: "completed" as const };
  const ledger = { ...EMPTY_LEDGER, closures: [{ projectId: p.id, date: "2026-02-01", by: "G", pendingCosts: [] }] };
  expect(profitView(closed, ledger)).toMatchObject({ final: null, toDate: { partial: true } });
  expect(profitView({ ...closed, materialUsages: [usage({ quantityConsumed: 1, unitCost: 0 })] }, ledger).final).not.toBeNull();
});

it("distingue el costo cargado del final en el resumen congelado", () => {
  const p = project({ isClosed: true, status: "completed", budgetLines: [line("materials", 2, 50)] });
  const snapshot = buildClosureSnapshot(p);
  expect(snapshot.final_margin).toBeNull();
  expect(snapshot.summary_text).toMatch(/costo real parcial/i);
  expect(snapshot.pending_costs).toContain("Falta registrar el costo real de materiales.");
});
