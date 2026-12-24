"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { isRubroId } from "@/lib/rubros";
import { budgetLineTotal } from "@/lib/calculations";
import { documentedApproval } from "@/lib/project-expansion";
import type { Project, RubroId } from "@/types";
import { useAppStore } from "@/store/use-app-store";
import { useToday } from "@/store/selectors";
import { computeCalculator, initialCalcState, newProductRow, productInputs, type ProductRow } from "@/components/budget/calculator-state";
import { RubroSection } from "@/components/budget/rubro-section";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { formatCurrency, formatDate } from "@/lib/formatting";
import { parseDecimal } from "@/lib/schemas";

interface WorkDraft {
  itemId: string;
  units: string;
  references: string;
  quote: ProductRow;
}

// Solo entradas editables. Al recuperar se recalculan importes y tarifas con el catálogo actual.
const text = z.string();
const draftSchema = z.object({
  reference: text, reason: text, approvedOn: text, originalApprovedOn: text, amount: text,
  added: z.record(text, text),
  works: z.array(z.object({
    itemId: text, units: text, references: text,
    quote: z.object({
      key: text, name: text, quantity: text,
      rubros: z.array(z.object({
        key: text, rubro: z.custom<RubroId>(isRubroId), hours: text, workers: text,
        staffCategoryId: text.optional(),
        additionalLabor: z.array(z.object({ categoryId: text, hours: text })).optional(),
        materials: z.array(z.object({
          materialId: text.optional(), key: text, name: text, unit: text, quantity: text, unitCost: text, wastePct: text,
        })).optional(),
      })).length(1),
    }),
  })),
});

function readDraft(key: string, project: Project) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    const draft = draftSchema.parse(JSON.parse(raw));
    const ids = new Set(project.items.map(item => item.id));
    if (draft.works.every(w => ids.has(w.itemId)) && Object.keys(draft.added).every(id => ids.has(id))) return draft;
  } catch { /* No borrar el borrador si no se pudo recuperar. */ }
  return null;
}

export function ProjectExpansionForm({ project }: { project: Project }) {
  const actor = useAppStore(s => s.actingOperatorId ?? s.userId ?? s.userName);
  const key = JSON.stringify(["blerp-expansion-v1", actor, project.id, project.baseline?.capturedAt]);
  return <ExpansionEditor key={key} storageKey={key} project={project} />;
}

function ExpansionEditor({ project, storageKey }: { project: Project; storageKey: string }) {
  const today = useToday();
  const approve = useAppStore((s) => s.approveExpansionLocal);
  const rates = useAppStore((s) => s.hourRates);
  const staffCategories = useAppStore((s) => s.ledger.staffCategories);
  const { hoursPerDay, overtimeMultiplier } = useAppStore((s) => s.costSettings);
  const known = useAppStore(s => documentedApproval(s.ledger, project.id));
  const captured = project.baseline?.capturedAt.slice(0, 10) ?? "";
  const [draft] = useState(() => readDraft(storageKey, project));
  const [replaceDraft, setReplaceDraft] = useState(false);
  const unreadable = draft === null && !replaceDraft;
  const [works, setWorks] = useState<WorkDraft[]>(draft?.works ?? []);
  const [added, setAdded] = useState<Record<string, string>>(draft?.added ?? {});
  const [reference, setReference] = useState(draft?.reference ?? "");
  const [reason, setReason] = useState(draft?.reason ?? "");
  const [approvedOn, setApprovedOn] = useState(draft?.approvedOn ?? today);
  const [originalApprovedOn, setOriginalApprovedOn] = useState(draft?.originalApprovedOn ?? "");
  const [amount, setAmount] = useState(draft?.amount ?? "");
  const historical = !!approvedOn && approvedOn < captured;
  const [storageWarning, setStorageWarning] = useState(false);
  useEffect(() => {
    if (unreadable) return;
    try {
      if (works.length || Object.keys(added).length || reference || reason || amount || approvedOn !== today || originalApprovedOn) {
        sessionStorage.setItem(storageKey, JSON.stringify({ works, added, reference, reason, amount, approvedOn, originalApprovedOn }));
      } else sessionStorage.removeItem(storageKey);
    } catch { queueMicrotask(() => setStorageWarning(true)); }
  }, [unreadable, storageKey, works, added, reference, reason, amount, approvedOn, originalApprovedOn, today]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [unitsOnly, setUnitsOnly] = useState(false);
  const products = works.map((work) => ({ ...work.quote, quantity: work.units }));
  const calc = computeCalculator({ ...initialCalcState(0), products }, project.projectType, {
    projects: [], rates, staffCategories: staffCategories ?? [], hoursPerDay, overtimeMultiplier,
    salesPrice: 0, isDemo: false, quoteDate: approvedOn,
  });
  const linesByWork = works.map(work => calc.lines.filter(line => line.quotationItemKey === work.quote.key));
  const cost = Math.round(calc.lines.reduce((sum, line) => sum + budgetLineTotal(line), 0) * 100) / 100;
  const update = (index: number, patch: Partial<WorkDraft>) => setWorks(works.map((work, i) => i === index ? { ...work, ...patch } : work));

  return (
    <details className="space-y-2 rounded-md border border-slate-200 p-3">
      <summary className="cursor-pointer font-medium">Registrar ampliación aprobada</summary>
      {unreadable && <div role="alert">
        No se pudo recuperar el borrador completo. Revisá las intervenciones antes de volver a cargar la ampliación.
        <Button type="button" variant="outline" onClick={() => setReplaceDraft(true)}>Descartar borrador incompatible y empezar de nuevo</Button>
      </div>}
      {storageWarning && <p role="alert">No se puede conservar el borrador al recargar esta pestaña.</p>}
      {draft && !saved && <p role="status">Borrador recuperado en esta pestaña. Revisá los costos antes de guardar.</p>}
      <form hidden={unreadable} className="space-y-4 pt-3" onChange={() => { setSaved(""); setError(""); setUnitsOnly(false); }} onSubmit={(event) => {
        event.preventDefault();
        if (unreadable) return;
        setSaved("");
        const invalid = calc.errors[0] ?? calc.productsError;
        if (invalid) { setError(invalid); return; }
        const incompleteMaterial = products.some(product => product.rubros.some(rubro => rubro.materials?.some(m => {
          const started = m.materialId || m.name.trim() || m.unitCost.trim() || m.quantity !== "1" || m.wastePct !== "0";
          return started && (!m.name.trim() || !(parseDecimal(m.quantity) > 0) || !m.unitCost.trim() ||
            !(parseDecimal(m.unitCost) >= 0) || !(parseDecimal(m.wastePct || "0") >= 0));
        })));
        if (incompleteMaterial) {
          setError("Completá o quitá los materiales incompletos de la intervención antes de guardar.");
          return;
        }
        if (new Set(works.map(w => w.quote.key)).size !== works.length ||
            linesByWork.some(lines => !lines.length) || linesByWork.flat().length !== calc.lines.length) {
          setError("No se pudieron vincular todos los costos con sus intervenciones. Revisá el detalle antes de guardar.");
          return;
        }
        const result = approve(project.id, {
          reference, reason, approvedOn, originalApprovedOn: historical && !known ? originalApprovedOn : undefined, commercialAmount: parseDecimal(amount),
          addedUnits: Object.fromEntries(Object.entries(added).filter(([, units]) => units !== "").map(([id, units]) => [id, Number(units)])),
          unitsOnlyConfirmed: !works.length && unitsOnly,
          interventions: works.map((work, index) => ({
            itemId: work.itemId, name: work.quote.name, affectedUnits: Number(work.units),
            unitReferences: work.references.split(","),
            rubros: productInputs({ products: [{ ...work.quote, quantity: work.units }] })[0]?.rubros ?? [],
            lines: linesByWork[index],
          })),
        });
        setError(result.ok ? "" : result.error);
        if (result.ok) {
          setApprovedOn(today);
          setOriginalApprovedOn("");
          setWorks([]);
          setAdded({});
          setReference("");
          setReason("");
          setAmount("");
          setUnitsOnly(false);
          setSaved(works.length
            ? `Ampliación registrada con ${works.length} ${works.length === 1 ? "intervención" : "intervenciones"} y ${formatCurrency(cost)} de costo presupuestado.`
            : "Ampliación registrada solo con unidades, sin intervenciones ni costos adicionales.");
        }
      }}>
        <div className="grid gap-2 sm:grid-cols-2">
          <label>Referencia de la aprobación<Input value={reference} onChange={(e) => setReference(e.target.value)} required /></label>
          <label>Fecha de aprobación<Input type="date" value={approvedOn} max={today} onChange={(e) => { setApprovedOn(e.target.value); setError(""); }} required /></label>
          {historical && !known && <label>Fecha documentada de aprobación original
            <Input type="date" required max={approvedOn} value={originalApprovedOn} onChange={e => { setOriginalApprovedOn(e.target.value); setError(""); }} />
            <span className="text-sm">El presupuesto se registró en Blerp el {formatDate(captured)}. Ingresá la fecha en que el cliente lo aceptó.</span>
          </label>}
          {historical && known && <p>Aprobación original documentada el {formatDate(known)}</p>}
          <label>Importe adicional sin IVA<Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required /></label>
          <label>Motivo del adicional<Input value={reason} onChange={(e) => setReason(e.target.value)} required /></label>
        </div>
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend>Unidades físicas incorporadas</legend>
          {project.items.map((item) => <label key={item.id}>{item.name}<Input type="number" min={0} step={1} value={added[item.id] ?? ""} onChange={(e) => setAdded({ ...added, [item.id]: e.target.value })} /></label>)}
        </fieldset>
        {(calc.errors[0] || calc.productsError) && <p role="status">{calc.errors[0] ?? calc.productsError}</p>}
        {works.map((work, index) => {
          const rubro = work.quote.rubros[0];
          return <section key={work.quote.key} className="space-y-2 rounded border p-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <label>Intervención<Input required value={work.quote.name} onChange={(e) => update(index, { quote: { ...work.quote, name: e.target.value } })} /></label>
              <label>Mueble afectado<Select value={work.itemId} onChange={(e) => update(index, { itemId: e.target.value })}>
                {project.items.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
              </Select></label>
              <label>Unidades afectadas<Input type="number" min={1} value={work.units} onChange={(e) => update(index, { units: e.target.value })} required /></label>
              <label>Referencias de unidades (opcional, separadas por comas)<Input value={work.references} onChange={(e) => update(index, { references: e.target.value })} /></label>
            </div>
            <RubroSection quoteDate={calc.quoteDate} row={rubro} owner={work.quote.name || "la intervención"} result={calc.products.find((p) => p.key === work.quote.key)?.rubros[0]}
              usedRubros={[]} onChange={(patch) => update(index, { quote: { ...work.quote, rubros: [{ ...rubro, ...patch }] } })}
              canRemove={false} onRemove={() => {}} />
            <Button type="button" variant="ghost" onClick={() => setWorks(works.filter((_, i) => i !== index))}>Quitar intervención</Button>
          </section>;
        })}
        {!works.length && Object.values(added).some(value => Number(value) > 0) && (
          <label className="block text-sm">
            <input type="checkbox" checked={unitsOnly} onChange={e => { e.stopPropagation(); setUnitsOnly(e.target.checked); setError(""); }} />
            {" "}Confirmo que solo se incorporan unidades, sin intervenciones ni costos adicionales.
          </label>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {project.items.length > 0 && <Button type="button" variant="outline" onClick={() => { setSaved(""); setError(""); setUnitsOnly(false); setWorks([...works, { itemId: project.items[0].id, units: "1", references: "", quote: newProductRow() }]); }}>Agregar intervención</Button>}
          <span className="text-sm">Intervenciones: {works.length} · Costo presupuestado del adicional {calc.errors.length || calc.productsError ? "pendiente" : formatCurrency(cost)}</span>
          <Button type="submit">Guardar ampliación aprobada</Button>
        </div>
        {error && <p role="alert">{error}</p>}
        {saved && <p role="status">{saved}</p>}
      </form>
    </details>
  );
}
