import type { Ledger, Project, ProjectIntervention } from "@/types";
import { createId, activity } from "./activity";
import { currentContract, deliveredUnits, handoversOf, quotedMaterialsOf, type LedgerCtx } from "./ledger";
import { DomainError, makeBudgetLine, type BudgetLineInput } from "./project-operations";

export interface ExpansionInput {
  reference: string;
  reason: string;
  approvedOn: string;
  originalApprovedOn?: string;
  commercialAmount: number;
  unitsOnlyConfirmed?: boolean;
  addedUnits: Record<string, number>;
  interventions: Array<Omit<ProjectIntervention, "id" | "lines"> & { lines: BudgetLineInput[] }>;
}

export function projectInterventions(ledger: Pick<Ledger, "contractRevisions">, projectId: string): ProjectIntervention[] {
  return ledger.contractRevisions.filter((revision) => revision.projectId === projectId)
    .flatMap((revision) => revision.expansion?.interventions ?? []);
}

function validDay(value: string) {
  const day = new Date(value);
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

export function documentedApproval(ledger: Pick<Ledger, "contractRevisions">, projectId: string) {
  return ledger.contractRevisions.find(r => r.projectId === projectId && r.expansion?.originalApprovedOn)?.expansion?.originalApprovedOn;
}

export function approveExpansion(project: Project, ledger: Ledger, input: ExpansionInput, ctx: LedgerCtx) {
  if (!project.baseline || project.isClosed || project.status === "quotation") throw new DomainError("La ampliación requiere un proyecto aprobado y abierto.");
  const reference = input.reference.trim();
  const reason = input.reason.trim();
  if (!reference) throw new DomainError("Indicá la referencia de la ampliación.");
  if (reason.length < 3) throw new DomainError("Indicá un motivo de al menos tres caracteres.");
  if (!validDay(input.approvedOn) || input.approvedOn > ctx.now.slice(0, 10)) {
    throw new DomainError("La fecha de aprobación de la ampliación debe ser válida y no puede ser futura.");
  }
  const captured = project.baseline.capturedAt.slice(0, 10);
  const known = documentedApproval(ledger, project.id);
  const originalApprovedOn = known ?? input.originalApprovedOn;
  if (known && input.originalApprovedOn && known !== input.originalApprovedOn) {
    throw new DomainError("La fecha original no coincide con la aprobación ya documentada.");
  }
  if (input.approvedOn < captured && !originalApprovedOn) {
    throw new DomainError("La ampliación es anterior al registro en Blerp. Indicá la fecha documentada de aprobación original.");
  }
  if (originalApprovedOn && (!validDay(originalApprovedOn) || originalApprovedOn > captured || originalApprovedOn > input.approvedOn)) {
    throw new DomainError("La aprobación original debe ser válida y no puede ser posterior a la ampliación ni al registro en Blerp.");
  }
  if (ledger.contractRevisions.some((r) => r.projectId === project.id && r.expansion?.reference.toLowerCase() === reference.toLowerCase())) {
    throw new DomainError("Ya se registró una ampliación con esa referencia.");
  }
  if (!Number.isFinite(input.commercialAmount) || input.commercialAmount < 0) throw new DomainError("Indicá el importe incremental aprobado.");
  if (!input.interventions.length && !Object.values(input.addedUnits).some((n) => n > 0)) throw new DomainError("Indicá las unidades incorporadas o los trabajos que se aprueban.");
  if (!input.interventions.length && !input.unitsOnlyConfirmed) {
    throw new DomainError("Agregá las intervenciones o confirmá que la ampliación solo incorpora unidades sin costos adicionales.");
  }
  const handovers = handoversOf(ledger, project.id);
  for (const [id, quantity] of Object.entries(input.addedUnits)) {
    if (!project.items.some((i) => i.id === id) || !Number.isSafeInteger(quantity) || quantity < 0) throw new DomainError("Las unidades incorporadas deben pertenecer a un mueble existente.");
    if (quantity && handovers.some((h) => !h.quantities)) throw new DomainError("La entrega histórica completa requiere conciliación antes de ampliar sus unidades.");
  }
  const interventions = input.interventions.map((work): ProjectIntervention => {
    const item = project.items.find((i) => i.id === work.itemId);
    const name = work.name.trim();
    const unitReferences = work.unitReferences.map((value) => value.trim()).filter(Boolean);
    if (!item || !name || !Number.isInteger(work.affectedUnits) || work.affectedUnits <= 0
      || work.affectedUnits > item.quantity + (input.addedUnits[item.id] ?? 0) - deliveredUnits(handovers, item)
      || new Set(unitReferences).size !== unitReferences.length
      || (unitReferences.length > 0 && unitReferences.length !== work.affectedUnits)) {
      throw new DomainError("Revisá las unidades de la intervención. Deben estar en el alcance pendiente de entrega.");
    }
    if (!work.lines.length) throw new DomainError("Cada intervención debe tener líneas de costo presupuestadas.");
    if (work.rubros.some((r) => !Number.isFinite(r.hours) || r.hours <= 0 || !Number.isInteger(r.workers) || r.workers < 1)
      || work.lines.some((line) => !line.description.trim() || !Number.isFinite(line.unitCost) || line.unitCost < 0
        || (line.quantity !== null && (!Number.isFinite(line.quantity) || line.quantity <= 0)))) {
      throw new DomainError("Revisá las horas, materiales e importes de la intervención.");
    }
    const labor = work.lines.filter((line) => line.category === "labor");
    if (labor.some((line) => line.unit !== "h" || line.quantity === null || !work.rubros.some((r) => r.rubro === line.rubro))
      || work.rubros.some((r) => !labor.some(line => line.rubro === r.rubro) || Math.abs(r.hours - labor.filter((line) => line.rubro === r.rubro).reduce((sum, line) => sum + (line.quantity ?? 0), 0)) > 0.02)) {
      throw new DomainError("Las horas planificadas deben coincidir con las horas valorizadas por rubro.");
    }
    const id = createId("int");
    const lines = work.lines.map((line) => ({ ...makeBudgetLine({ ...line, quotationItemId: item.id }), interventionId: id }));
    if (lines.some(line => !Number.isFinite(line.total))) throw new DomainError("El costo de la intervención no es válido.");
    return { ...work, id, name, unitReferences, rubros: work.rubros.map((r) => ({ ...r })), lines };
  });
  const items = project.items.map((item) => {
    const rubros = item.rubros.map((rubro) => ({ ...rubro }));
    for (const work of interventions.filter((work) => work.itemId === item.id)) {
      for (const additional of work.rubros) {
        const base = rubros.find((rubro) => rubro.rubro === additional.rubro);
        if (base) {
          base.hours = Math.round((base.hours + additional.hours) * 100) / 100;
          base.workers = Math.max(base.workers, additional.workers);
        } else {
          rubros.push({ ...additional });
        }
      }
    }
    return { ...item, quantity: item.quantity + (input.addedUnits[item.id] ?? 0), rubros };
  });
  const lines = interventions.flatMap((work) => work.lines);
  const previous = currentContract(project, ledger);
  const revision = {
    id: createId("ctr"), projectId: project.id, previous,
    next: Math.round((previous + input.commercialAmount) * 100) / 100,
    reason, at: ctx.now, by: ctx.actor,
    expansion: { reference, ...(originalApprovedOn ? { originalApprovedOn } : {}), approvedOn: input.approvedOn, addedUnits: { ...input.addedUnits }, interventions },
  };
  const updated = {
    ...project, items, budgetLines: [...project.budgetLines, ...lines], updatedAt: ctx.now,
    activity: [activity("budget", ctx.actor, `Ampliación aprobada: ${reference}.`, ctx.now), ...project.activity],
  };
  const boms = ledger.boms.map((bom) => {
    if (bom.projectId !== project.id || bom.status !== "draft") return bom;
    const item = updated.items.find((row) => row.id === bom.itemId);
    if (!item) return bom;
    const added = quotedMaterialsOf({ budgetLines: lines, items: updated.items }, item.name, item.id);
    return added.length ? { ...bom, lines: [...bom.lines, ...added] } : bom;
  });
  return { project: updated, ledger: { ...ledger, boms, contractRevisions: [...ledger.contractRevisions, revision] } };
}

/** Reconstructs the quote scope at a reporting cutoff without touching the operational project. */
export function expandedProjectAt(project: Project, ledger: Pick<Ledger, "contractRevisions">, cutoff: string): Project {
  const later = ledger.contractRevisions.flatMap((revision) =>
    revision.projectId === project.id && revision.expansion && revision.at.slice(0, 10) > cutoff ? [revision.expansion] : []);
  if (!later.length) return project;
  const excluded = new Set(later.flatMap((expansion) => expansion.interventions.map((work) => work.id)));
  return {
    ...project,
    budgetLines: project.budgetLines.filter((line) => !line.interventionId || !excluded.has(line.interventionId)),
    items: project.items.map((item) => {
      const quantity = item.quantity - later.reduce((sum, expansion) => sum + (expansion.addedUnits[item.id] ?? 0), 0);
      const laterRubros = later.flatMap((expansion) => expansion.interventions.filter((work) => work.itemId === item.id).flatMap((work) => work.rubros));
      return {
        ...item, quantity, completedUnits: Math.min(item.completedUnits, quantity),
        rubros: item.rubros.flatMap((rubro) => {
          const hours = Math.round((rubro.hours - laterRubros.filter((r) => r.rubro === rubro.rubro).reduce((sum, r) => sum + r.hours, 0)) * 100) / 100;
          return hours > 0 ? [{ ...rubro, hours }] : [];
        }),
      };
    }),
  };
}
