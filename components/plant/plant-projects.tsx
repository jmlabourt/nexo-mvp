"use client";
import { OperationalStage } from "@/components/projects/operational-actions";
import { ExternalWorkSection } from "./external-work";
import { ProductionMaterials } from "./production-materials";
import { actualStart, withExternalHours } from "@/lib/frontend-work";
import { useConfirmedAction } from "@/store/confirmed-action";
// Jefe de planta → Proyectos (Lote 6): por producto, su estado y el contador de unidades terminadas (lo carga el
// Jefe de planta); por rubro, horas estimadas, operarios pedidos/asignados y horas cargadas; por operario,
// "cumplió / se pasó X h". Semáforo de entrega del proyecto. Sin importes.
// Jefe de planta → Proyectos (Lote 6): por producto, su estado y el contador de unidades terminadas (lo carga el
// Jefe de planta); por rubro, horas estimadas, operarios pedidos/asignados y horas cargadas; por operario,
// "cumplió / se pasó X h". Semáforo de entrega del proyecto. Sin importes.
import { useRef, useState } from "react";
import { ClipboardList, Minus, Plus, UserPlus } from "lucide-react";
import type { Project, ProjectItem } from "@/types";
import { projectInterventions } from "@/lib/project-expansion";
import { createId } from "@/lib/activity";
import { formatDate, formatNumber } from "@/lib/formatting";
import { isAssignable, productRubroHours, thresholdOf, VERDICT_LABELS, type OperatorWork } from "@/lib/plant";
import { projectProduction } from "@/lib/production";
import { rubroLabel } from "@/lib/rubros";
import { useAppStore } from "@/store/use-app-store";
import { useToday, useLedgerBacked } from "@/store/selectors";

import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { AssignmentDialog, type AssignmentDraft } from "./assignment-dialog";
import { ProjectMaterials } from "./plant-materials";
import { allUnitsDone, deliveryDecision } from "@/lib/circuit";

import { AttachmentList } from "@/components/shared/attachments";
import { PendingAction } from "@/components/shared/data-origin";
import { availableToHandOver, confirmHandover, handoversOf } from "@/lib/ledger";

/** Planta confirma las unidades efectivamente entregadas, con su fecha y responsable. */
function HandoverCard({ project }: { project: Project }) {
  const today = useToday();
  const ledger = useAppStore((s) => s.ledger);
  const demoLocal = useAppStore((s) => s.demoLocal);
  const record = useAppStore((s) => s.recordLedger);
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState("");
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const requestId = useRef<string | undefined>(undefined);
  const handovers = handoversOf(ledger, project.id);
  const available = project.items.map((item) => ({ item, quantity: availableToHandOver(handovers, item) })).filter(({ quantity }) => quantity > 0);
  const canRecord = available.length > 0 && (demoLocal || allUnitsDone(project));
  if (!canRecord && !handovers.length) return null;

  return (
    <section className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm">
      <p className="font-medium text-emerald-900">Entregas al cliente</p>
      {handovers.map((handover) => (
        <p key={handover.id} className="text-emerald-900">
          {formatDate(handover.date)} · {handover.by}
          {handover.quantities
            ? ` · ${Object.entries(handover.quantities).map(([id, quantity]) => `${quantity} × ${project.items.find((item) => item.id === id)?.name ?? id}`).join(", ")}`
            : " · Entrega completa"}
          {handover.notes ? ` · ${handover.notes}` : ""}
        </p>
      ))}
      {canRecord && (
        <form
          aria-label="Entrega real al cliente"
          className="space-y-2"
          onChange={() => { requestId.current = undefined; }}
          onSubmit={(e) => {
            e.preventDefault();
            const lines = Object.fromEntries(Object.entries(quantities)
              .filter(([, quantity]) => quantity !== "")
              .map(([id, quantity]) => [id, Number(quantity)]));
            requestId.current ??= createId("ent");
            const id = requestId.current;
            const r = record(["jefe_planta", "gerencia"], (l, ctx, state) => {
              const current = state.projects.find((p) => p.id === project.id);
              if (!current) throw new Error("El proyecto ya no está disponible.");
              return confirmHandover(l, current, { date, notes, quantities: state.demoLocal ? lines : undefined, requestId: id }, ctx);
            });
            setError(r.ok ? "" : r.error);
            if (r.ok) { setQuantities({}); setNotes(""); }
          }}
        >
          <div className="flex flex-wrap items-end gap-2">
            {demoLocal && available.map(({ item, quantity }) => (
              <label key={item.id} className="text-xs font-medium text-slate-700">
                {item.name} · {quantity} disponibles
                <Input className="mt-1 w-32" type="number" min={1} max={quantity} step={1} value={quantities[item.id] ?? ""} onChange={(e) => setQuantities({ ...quantities, [item.id]: e.target.value })} />
              </label>
            ))}
            <label className="text-xs font-medium text-slate-700">
              Fecha de entrega
              <Input className="mt-1 w-40" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label className="min-w-48 flex-1 text-xs font-medium text-slate-700">
              Observaciones (opcional)
              <Input className="mt-1" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Recibió…, remito…" />
            </label>
            <Button type="submit" size="sm">Confirmar entrega al cliente</Button>
          </div>
          {error && <p role="alert" className="text-red-700">{error}</p>}
        </form>
      )}
    </section>
  );
}

export function PlantProjectsPage() {
  const projects = useAppStore((s) => s.projects);
  const [draft, setDraft] = useState<AssignmentDraft | null>(null);
  const list = projects.filter((p) => !p.isClosed && p.status !== "quotation").sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  return (
    <div className="space-y-4">
      <PageHeader title="Proyectos" subtitle="Por producto: unidades terminadas, rubros, horas estimadas y cargadas, y cómo le fue a cada operario. Entrega de material y cierre del día. Sin importes." />
      {list.length === 0 ? (
        <EmptyState icon={ClipboardList} title="No hay proyectos en curso" description="Cuando se apruebe un proyecto, aparece acá." />
      ) : (
        list.map((p) => <ProjectCard key={p.id} project={p} onAssign={setDraft} />)
      )}
      <ExternalWorkSection />
      <AssignmentDialog draft={draft} onClose={() => setDraft(null)} />
    </div>
  );
}

export function ProjectCard({ project: p, onAssign, todayOnly = false }: { project: Project; onAssign: (d: AssignmentDraft) => void; todayOnly?: boolean }) {
  const ledgerBacked = useLedgerBacked();
  const today = useToday();
  const assignments = useAppStore((s) => s.assignments);
  const settings = useAppStore((s) => s.settings);
  const operators = useAppStore((s) => s.operators);
  const production = projectProduction(p);
  const ledger = useAppStore((s) => s.ledger);
  const interventions = projectInterventions(ledger, p.id);
  const completeIntervention = useAppStore((s) => s.completeInterventionLocal);
  const [interventionError, setInterventionError] = useState("");
  const report = withExternalHours([p],ledger)[0];
  const rows = productRubroHours(report, assignments, thresholdOf(settings), today);
  const name = (id: string) => operators.find((o) => o.id === id)?.name ?? "Operario";

  if (todayOnly) return <Card>
    <CardHeader><CardTitle>{p.code} · {p.name}</CardTitle></CardHeader>
    <CardContent className="space-y-4"><OperationalStage project={p}/>
      {p.items.map((item) => <section key={item.id} className="rounded-lg border border-slate-200 p-3">
        <h3 className="font-semibold">{item.name} × {item.quantity}</h3>
        <UnitsTodayCounter project={p} item={item} />
        {item.rubros.map((r) => <div key={r.rubro} className="mt-3 border-l-2 border-blue-200 pl-2"><h4 className="text-xs font-medium">{rubroLabel(r.rubro)}</h4><ProductionMaterials project={p} itemId={item.id} rubro={r.rubro} compact /></div>)}
        <ProductionMaterials project={p} itemId={item.id} compact />
      </section>)}
      <ProjectMaterials project={p} simple />
    </CardContent>
  </Card>;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <span className="text-slate-500">{p.code}</span> {p.name}
        </CardTitle>
        <p className="text-xs text-slate-600">Cliente: {p.client} · Inicio previsto: {formatDate(p.startDate)} · Inicio real: {actualStart(p,ledger) ? formatDate(actualStart(p,ledger)!) : "Sin trabajo productivo registrado"}</p>
      </CardHeader>
      <CardContent className="space-y-4"><OperationalStage project={p}/>
        {production.products.length === 0 ? (
          <p className="text-sm text-slate-500">El proyecto todavía no tiene productos cargados (los carga el Administrativo).</p>
        ) : (
          production.products.map(({ item, status }) => (
            <section key={item.id} aria-label={item.name} className="rounded-lg border border-slate-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                  {item.name} <span className="font-normal text-slate-500">× {item.quantity}</span>
                </h3>
                <UnitsCounter project={p} item={item} />
              </div>
              {p.attachments.some((a) => a.itemId === item.id) && (
                <div className="mt-2 text-sm">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Planos y archivos</span>
                  <AttachmentList attachments={p.attachments.filter((a) => a.itemId === item.id)} projectId={p.id} canRemove={false} />
                </div>
              )}
              <details className="mt-2"><summary className="cursor-pointer text-xs">Detalle de horas y asignaciones</summary><ul className="mt-2 divide-y divide-slate-100">
                {rows
                  .filter((r) => r.itemId === item.id)
                  .map((r) => {
                    const assigned = r.operators.filter((o) => assignments.some((a) => a.projectId === p.id && a.itemId === item.id && a.rubro === r.rubro && a.operatorId === o.operatorId)).length;
                    const missing = r.workers - assigned;
                    return (
                      <li key={r.rubro} className="space-y-1.5 py-2 text-sm">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <strong className="text-slate-900">{rubroLabel(r.rubro)}</strong>
                          <span className="tabular text-slate-600">Horas cotizadas totales: {formatNumber(r.estimated)} h</span>
                          <span className={cn("tabular", r.flagged ? "font-semibold text-red-700" : "text-slate-600")}>
                            Horas trabajadas hasta hoy: {formatNumber(r.actual)} h{r.flagged && ` (+${formatNumber(r.over)} h)`}
                          </span>
                          <span className={cn("tabular", missing > 0 ? "font-semibold text-amber-800" : "text-slate-600")}>
                            operarios {assigned}/{r.workers}
                          </span>
                          {missing > 0 && isAssignable(p) && status !== "done" && (
                            <Button size="sm" variant="outline" onClick={() => onAssign({ projectId: p.id, itemId: item.id, rubro: r.rubro, date: today })}>
                              <UserPlus /> Asignar
                            </Button>
                          )}
                        </div>
                        <p className="text-xs text-slate-600">{r.actual > r.estimated ? `Sobreconsumo: ${formatNumber(r.actual-r.estimated)} h` : `Horas pendientes estimadas: ${formatNumber(Math.max(0,r.estimated-r.actual))} h`} · Horas registradas hoy: {formatNumber(r.records.filter((e) => e.date === today).reduce((s,e) => s+e.hours,0))} h</p>
                        {r.operators.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {r.operators.map((o) => (
                              <OperatorChip key={o.operatorId} name={name(o.operatorId)} work={o} />
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
              </ul></details>
              <ProductionMaterials project={p} itemId={item.id} allRubros />
            </section>
          ))
        )}
        {interventions.length > 0 && <section className="space-y-2 rounded-md border p-3">
          <h3 className="font-medium">Intervenciones aprobadas</h3>
          {interventions.map((work) => (
            <div key={work.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span>{work.name} · {work.affectedUnits} unidades{work.unitReferences.length ? ` · ${work.unitReferences.join(", ")}` : ""}</span>
              {p.completedInterventions?.[work.id]
                ? <span>Terminada el {formatDate(p.completedInterventions[work.id].date)}</span>
                : <>
                  {work.rubros.map((r) => <Button key={r.rubro} type="button" size="sm" variant="outline"
                    onClick={() => onAssign({ projectId: p.id, itemId: work.itemId, rubro: r.rubro, date: today, interventionId: work.id })}>Asignar {rubroLabel(r.rubro)}</Button>)}
                  <Button type="button" size="sm" onClick={() => {
                    const result = completeIntervention(p.id, work.id);
                    setInterventionError(result.ok ? "" : result.error);
                  }}>Confirmar terminada</Button>
                </>}
            </div>
          ))}
          {interventionError && <p role="alert">{interventionError}</p>}
        </section>}
        {ledgerBacked && !p.isClosed && <HandoverCard project={p} />}
        {!ledgerBacked && p.status === "production" && allUnitsDone(p) && !deliveryDecision(p) && (
          <section aria-label="¿Se terminó este proyecto?" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm">
            <p className="font-medium text-emerald-900">Todas las unidades están terminadas. ¿Se terminó este proyecto?</p>
            <div className="mt-2">
              <PendingAction
                label="Sí, avisar a Administración"
                reason="La respuesta del Jefe se guarda cuando el backend lo habilite. Administración ya lo ve como listo porque todas las unidades están terminadas."
              />
            </div>
          </section>
        )}
        {report.actualEntries.some((e) => e.labor && !e.itemId) && <section className="rounded border p-3 text-sm"><h3 className="font-semibold">Horas de proyecto/rubro sin atribuir a mueble</h3>{report.actualEntries.filter((e) => e.labor && !e.itemId).map((e) => <p key={e.id}>{formatDate(e.date)} · {e.rubro ? rubroLabel(e.rubro) : "Sin rubro"} · {formatNumber(e.labor!.hours)} h</p>)}</section>}
        <ProjectMaterials project={p} />
      </CardContent>
    </Card>
  );
}

/** "Operario: 44 de 30 h · se pasó 14 h". */
function OperatorChip({ name, work: o }: { name: string; work: OperatorWork }) {
  const tone = o.verdict === "over" ? "red" : o.verdict === "met" ? "green" : o.verdict === "short" ? "yellow" : "gray";
  const detail =
    o.verdict === "over"
      ? `se pasó ${formatNumber(o.diff)} h`
      : o.verdict === "short"
        ? `le faltaron ${formatNumber(-o.diff)} h`
        : o.verdict === "met"
          ? "cumplió"
          : VERDICT_LABELS.not_started.toLowerCase();
  return (
    <Badge tone={tone} title={`Previstas en sus asignaciones: ${formatNumber(o.planned)} h · cargadas: ${formatNumber(o.actual)} h${o.upcoming ? ` · por venir: ${formatNumber(o.upcoming)} h` : ""}`}>
      {name}: {formatNumber(o.actual)} de {formatNumber(o.planned)} h · {detail}
      {o.upcoming > 0 && ` · +${formatNumber(o.upcoming)} h asignadas`}
    </Badge>
  );
}

/** Contador de unidades terminadas (ej. 40/100). Solo Jefe de planta (o Administrativo). */
export function UnitsCounter({ project, item }: { project: Project; item: ProjectItem }) {
  const setCompletedUnits = useConfirmedAction("setCompletedUnits");
  const [value, setValue] = useState(String(item.completedUnits));
  const [error, setError] = useState("");
  const save = async (n: number) => {
    const r = await setCompletedUnits(project.id, item.id, n);
    if (!r.ok) return setError(r.error);
    setError("");
    setValue(String(n));
  };
  const id = `units-${item.id}`;
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-1.5">
        <label htmlFor={id} className="text-xs font-medium text-slate-600">Unidades terminadas acumuladas</label>
        <Button size="icon" variant="outline" aria-label={`Una unidad menos de ${item.name}`} disabled={item.completedUnits <= 0} onClick={() => save(item.completedUnits - 1)}>
          <Minus />
        </Button>
        <Input
          id={id}
          inputMode="numeric"
          className="w-16 text-center tabular"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={() => {
            const n = Number(value);
            if (n !== item.completedUnits) save(n);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
        />
        <span className="text-sm tabular text-slate-600">/ {item.quantity}</span>
        <Button size="icon" variant="outline" aria-label={`Una unidad más de ${item.name}`} disabled={item.completedUnits >= item.quantity} onClick={() => save(item.completedUnits + 1)}>
          <Plus />
        </Button>
      </div>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

/** Daily input updates the existing furniture total; its audit trail supplies today's figure. */
function UnitsTodayCounter({ project, item }: { project: Project; item: ProjectItem }) {
  const today = useToday();
  const local = useAppStore((s) => s.demoLocal);
  const save = useConfirmedAction("setCompletedUnits");
  const [units,setUnits] = useState("");
  const [error,setError] = useState("");
  const entries = item.unitsHistory?.filter((h) => h.date === today) ?? [];
  if (!local) return <UnitsCounter project={project} item={item} />;
  return <form className="mt-2 flex flex-wrap gap-2 items-end" onSubmit={async (e) => {
    e.preventDefault();const delta = Number(units);
    if (!units || !Number.isInteger(delta) || delta <= 0) return setError("Indicá unidades completas mayores a cero.");
    const result = await save(project.id,item.id,item.completedUnits + delta);
    setError(result.ok ? "" : result.error);if (result.ok) setUnits("");
  }}>
    <label className="text-xs font-medium text-slate-600">Unidades terminadas hoy<Input className="mt-1 w-24 text-center tabular" inputMode="numeric" value={units} onChange={(e) => setUnits(e.target.value)} /></label>
    <Button size="sm" type="submit">Guardar unidades</Button>
    <span className="text-xs text-slate-500">{entries.length ? `${entries.reduce((s,h) => s+h.next-h.previous,0)} registradas hoy` : "Sin registro diario"} · {item.completedUnits}/{item.quantity} acumuladas</span>
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
  </form>;
}
