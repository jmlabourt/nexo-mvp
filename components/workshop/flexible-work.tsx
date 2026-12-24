"use client";
import { useRef, useState } from "react";
import type { Operator, RubroId, WorkAssignment } from "@/types";
import { useAppStore } from "@/store/use-app-store";
import { useToday } from "@/store/selectors";
import { createId } from "@/lib/activity";
import { generalAllocations } from "@/lib/frontend-work";
import { employeeCost, laborCategories } from "@/lib/personnel";
import { projectInterventions } from "@/lib/project-expansion";
import { registerInternalHours } from "@/lib/ledger";
import { rubroLabel } from "@/lib/rubros";
import { parseDecimal } from "@/lib/schemas";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";

export function FlexibleWork({ operator, assignment, onSaved }: { operator: Operator; assignment?: WorkAssignment; onSaved: (message: string) => void }) {
  const all = useAppStore((s) => s.projects);
  const local = useAppStore((s) => s.demoLocal);
  const today = useToday();
  const ledger = useAppStore((s) => s.ledger);
  const costHistory = useAppStore((s) => s.priceHistory);
  const categories = laborCategories(ledger,operator.id);
  const [form,setForm] = useState({ projectId: assignment?.projectId ?? "", itemId: assignment?.itemId ?? (assignment&&all.find(p=>p.id===assignment.projectId)?.items.filter(i=>i.rubros.some(r=>r.rubro===assignment.rubro)).length===1?all.find(p=>p.id===assignment.projectId)!.items.find(i=>i.rubros.some(r=>r.rubro===assignment.rubro))!.id:""), generalItem:false,rubro: assignment?.rubro ?? "", hours: "",categoryId:"" });
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const request = useRef<string | null>(null);
  const projects = all.filter((p) => !p.isClosed && ["approved","purchasing","production","installation"].includes(p.status));
  const p = projects.find((p) => p.id === form.projectId);
  const work = assignment?.interventionId ? projectInterventions(ledger, assignment.projectId).find((row) => row.id === assignment.interventionId) : undefined;
  const item = p?.items.find((i) => i.id === form.itemId);
  const rubros = (item?.rubros ?? p?.items.flatMap((i) => i.rubros) ?? []).filter((r,i,all) => all.findIndex((x) => x.rubro === r.rubro) === i && (!operator.enabledRubros || operator.enabledRubros.includes(r.rubro)));
  if (!local) return <p className="text-xs text-slate-500">Cambiar la imputación o registrar trabajo sin asignación requiere integración del backend. Podés registrar la asignación original.</p>;
  return <form className="space-y-3 rounded border border-slate-200 p-3" onSubmit={(e) => {
    e.preventDefault(); if (busy) return; setBusy(true);
    const st = useAppStore.getState(); const hours = parseDecimal(form.hours);
    request.current ??= createId("exec");
    const result = form.projectId === "internal" ? st.recordLedger(["operario"],(l,ctx) => {
      const actual = all.flatMap((p) => p.actualEntries).filter((e) => e.operatorId === operator.id && e.date === today).reduce((s,e) => s+(e.labor?.hours ?? 0),0);
      const internal = l.internalHours.filter((h) => h.employeeId === operator.id && h.date === today).reduce((s,h) => s+h.hours,0);
      if (actual+internal+hours > 24) throw new Error("La suma de horas reales del día supera las 24 h.");
      const valued = employeeCost(l,operator,today,form.categoryId || undefined,costHistory);
      const rate = valued.hourlyCost;
      const next = registerInternalHours(l,{ employeeId: operator.id, date: today, hours, hourlyCost: rate, task: "Trabajo interno general" },ctx);
      const row = next.internalHours.at(-1)!;
      return { ...next, internalHours: next.internalHours.map((h) => h.id === row.id ? { ...h, categoryId: valued.categoryId,categoryName:l.staffCategories?.find(c=>c.id===valued.categoryId)?.name,costCategory:valued.category, allocations: generalAllocations(all,today,Math.round(hours*rate*100)/100) } : h) };
    }) : st.executeWorkLocal({ requestId: request.current, categoryId:form.categoryId || undefined, operatorId: operator.id, projectId: form.projectId, itemId: form.itemId || undefined, rubro: form.rubro as RubroId, date: assignment?.date ?? today, hours, assignmentId: assignment?.id });
    setBusy(false); setError(result.ok ? "" : result.error);
    if (result.ok) { request.current = null; setForm({ ...form,hours:"" }); onSaved("Horas reales registradas una sola vez. La planificación original se conserva."); }
  }}>
    {work && <p className="text-sm">Intervención asignada: {work.name}</p>}
    <p className="text-xs text-slate-600">{assignment ? `Planificado: ${assignment.plannedHours} h. Registrá lo que realmente trabajaste.` : "Agregá otro trabajo válido o trabajo interno general."}</p>
    <label className="block text-sm">Proyecto<Select required value={form.projectId} onChange={(e) => {const selected=projects.find(p=>p.id===e.target.value);setForm({ ...form,projectId:e.target.value,itemId:selected?.items.length===1?selected.items[0].id:"",generalItem:false,rubro:"" });}}><option value="">Elegí…</option><option value="internal">Trabajo interno general</option><optgroup label="Proyectos">{projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</optgroup></Select></label>
    {p && <><label className="block text-sm">Mueble (opcional)<Select value={form.itemId} onChange={(e) => setForm({ ...form,itemId:e.target.value,generalItem:e.target.value==="",rubro:"" })}><option value="">Trabajo general / sin mueble identificado</option>{p.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select></label><label className="block text-sm">Rubro<Select required value={form.rubro} onChange={(e) => {const candidates=p.items.filter(i=>i.rubros.some(r=>r.rubro===e.target.value));setForm({ ...form,rubro:e.target.value,itemId:form.generalItem?"":form.itemId||(candidates.length===1?candidates[0].id:"") });}}><option value="">Elegí…</option>{rubros.map((r) => <option key={r.rubro} value={r.rubro}>{rubroLabel(r.rubro)}</option>)}</Select></label></>}
    {categories.length > 1 && <label className="block text-sm">Categoría laboral<Select value={form.categoryId} onChange={(e) => setForm({ ...form,categoryId:e.target.value })}><option value="">Elegí…</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></label>}
    <label className="block text-sm">Horas reales<Input required inputMode="decimal" value={form.hours} onChange={(e) => setForm({ ...form,hours:e.target.value })} /></label>
    <Button type="submit" disabled={busy || !form.projectId}>Guardar mis horas</Button>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </form>;
}
