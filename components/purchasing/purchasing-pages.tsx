"use client";
import { receiptDiscrepancies } from "@/lib/purchasing";
import { PaymentHelp, SupplierPayments } from "@/components/projects/supplier-payments";
import { StockOrderForm } from "./stock-order-form";
import { useConfirmedAction } from "@/store/confirmed-action";
// Compras: Dashboard, Órdenes de compra (con precios por proveedor) y Alertas. Solo materiales: costo estimado,
// costo real (factura), proveedor y fechas. Nunca precio de venta, rentabilidad ni valor de la mano de obra.
import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, CalendarClock, FileText, PackageCheck, Send } from "lucide-react";
import type { PurchaseOrder } from "@/types";
import { formatCurrency, formatDate, formatNumber, formatQty } from "@/lib/formatting";
import { projectHref } from "@/lib/permissions";
import {
  ORDER_RECEIVED_LABELS,
  ORDER_STATUS_LABELS,
  orderTotal,
  isWarehouseLine,
  toBuyWithin,
} from "@/lib/purchasing";
import { parseDecimal } from "@/lib/schemas";
import { useAppStore } from "@/store/use-app-store";
import { useMaterialNeeds, usePurchasingAlerts, useToday, useLedgerBacked } from "@/store/selectors";
import { AlertItem } from "@/components/alerts/alert-item";
import { OwnHoursButton } from "@/components/shared/own-hours";
import { paidOf } from "@/lib/ledger";
import { PageHeader } from "@/components/shared/page-header";
import { CircuitPending } from "@/components/shared/pending-list";
import { EmptyState } from "@/components/shared/empty-state";
import { StatLink } from "@/components/shared/stat";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NeedPill } from "./purchasing-projects";

const STATUS_TONE: Record<PurchaseOrder["status"], "gray" | "blue" | "green"> = { draft: "gray", sent: "blue", invoiced: "green" };

export function OrderBadges({ order: o }: { order: PurchaseOrder }) {
  const ledgerBacked = useLedgerBacked();
  const ledgerPaid = useAppStore((s) => paidOf(s.ledger, o.id));
  const paid = ledgerBacked ? ledgerPaid + 0.005 >= (o.invoiceAmount ?? orderTotal(o)) && ledgerPaid > 0 : o.paid;
  return (
    <span className="flex flex-wrap gap-1.5">
      <Badge tone={STATUS_TONE[o.status]}>{ORDER_STATUS_LABELS[o.status]}</Badge>
      {(o.status === "invoiced" || ledgerPaid>0) && <Badge tone={paid ? "green" : "yellow"}>{paid ? "Pagada" : ledgerBacked && ledgerPaid > 0 ? "Pagada en parte" : "Sin pagar"}</Badge>}
      {o.status !== "draft" && <Badge tone={o.received === "yes" ? "green" : o.received === "partial" ? "yellow" : "gray"}>Recibida: {ORDER_RECEIVED_LABELS[o.received]}</Badge>}
    </span>
  );
}

export function PurchasingDashboard() {
  const today = useToday();
  const orders = useAppStore((s) => s.orders);
  const needs = useMaterialNeeds();
  const alerts = usePurchasingAlerts();
  const leadDays = useAppStore((s) => s.settings.purchaseLeadDays);
  const week = toBuyWithin(needs, today, leadDays);
  const open = orders.filter((o) => o.lines.length > 0 && (o.status === "draft" || o.received !== "yes"));


  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" subtitle={`Hoy, ${formatDate(today)}. Qué pedir, qué órdenes siguen abiertas y qué materiales faltan.`} actions={<OwnHoursButton />} />
      <CircuitPending session="compras" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatLink icon={CalendarClock} label="Para pedir esta semana" value={String(week.length)} href="#esta-semana" tone={week.length ? "warn" : undefined} />
        <StatLink icon={FileText} label="Órdenes abiertas" value={String(open.length)} href="/compras/ordenes" />
        <StatLink icon={AlertTriangle} label="Alertas de compras" value={String(alerts.length)} href="/compras/alertas" tone={alerts.length ? "warn" : undefined} />
      </div>

      <Card id="esta-semana">
        <CardHeader>
          <CardTitle>Qué hay que pedir esta semana</CardTitle>
          <p className="text-sm text-slate-500">Materiales de proyectos que arrancan en {leadDays} días o menos (o que ya arrancaron) y todavía faltan pedir.</p>
        </CardHeader>
        <CardContent>
          {week.length === 0 ? (
            <p className="text-sm text-slate-500">No hay nada urgente para pedir.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {week.map((n) => (
                <li key={`${n.projectId}-${n.lineId}`} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="min-w-0 break-words">
                    <strong>{n.description}</strong> · falta pedir {formatQty(n.toBuy, n.unit)}
                    <span className="block text-xs text-slate-500">
                      {n.projectCode} · se necesita {n.needBy < today ? `desde el ${formatDate(n.needBy)}` : `el ${formatDate(n.needBy)}`}
                    </span>
                  </span>
                  <NeedPill status={n.status} />
                </li>
              ))}
            </ul>
          )}
          <Link href="/compras/proyectos" className="mt-3 inline-block text-sm text-blue-700 hover:underline">
            Ir a Por comprar para generar la orden de compra
          </Link>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Órdenes abiertas</CardTitle>
          <p className="text-sm text-slate-500">Las que falta enviar o recibir.</p>
        </CardHeader>
        <CardContent>
          {open.length === 0 ? (
            <p className="text-sm text-slate-500">No hay órdenes abiertas.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {open.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="min-w-0 break-words">
                    <Link href="/compras/ordenes" className="font-medium text-blue-700 hover:underline">{o.number}</Link> · {o.supplier} · {formatCurrency(orderTotal(o))}
                  </span>
                  <OrderBadges order={o} />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>


    </div>
  );
}

export function PurchasingAlertsPage() {
  const alerts = usePurchasingAlerts();
  return (
    <div className="space-y-6">
      <PageHeader title="Alertas de compras" subtitle="Material que se necesita en pocos días y falta pedir según los plazos definidos por Gerencia, y compras que costaron más de lo estimado." />
      {alerts.length === 0 ? (
        <EmptyState icon={AlertTriangle} title="Sin alertas de compras" description="Cuando falte pedir algo cerca del inicio de un proyecto o una compra cueste más, aparece acá." />
      ) : (
        <div className="space-y-3">
          {alerts.map((a) => (
            <AlertItem key={a.id} alert={a} readOnly link={{ href: projectHref("compras", a.projectId), label: "Ver necesidades" }} />
          ))}
        </div>
      )}
    </div>
  );
}

type Action = { kind: "receive"; order: PurchaseOrder } | null;

export function OrdersPage() {
  // Las órdenes sin líneas (sus proyectos se borraron al restaurar la demo) no se muestran; siguen contando para el número.
  const allOrders = useAppStore((s) => s.orders);
  const orders = allOrders.filter((o) => o.lines.length > 0);
  const stock=useAppStore(s=>s.stock);
  const discrepancies=receiptDiscrepancies(allOrders,stock);
  const projects = useAppStore((s) => s.projects);
  const sendOrder = useConfirmedAction("sendOrder");
  const correctSent = useConfirmedAction("correctSentOrderLocal");
  const reverseReceipt = useConfirmedAction("reverseReceiptLocal");
  const local = useAppStore((s) => s.demoLocal);
  const [correction,setCorrection] = useState<{ orderId: string; movementId?: string } | null>(null);
  const [reason,setReason] = useState("");
  // Facturas históricas se conservan; la carga desde Compras está deshabilitada.
  const [action, setAction] = useState<Action>(null);
  const [error, setError] = useState("");
  const code = (id: string) => projects.find((p) => p.id === id)?.code ?? id;
  const [stockOpen,setStockOpen]=useState(false);
  const run = (r: { ok: boolean; error?: string }) => setError(r.ok ? "" : (r.error ?? ""));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Órdenes de compra"
        subtitle="Borrador → Enviada al proveedor (compromiso de compra). Registrar el envío no envía correos ni solicita un pago. Recepciones parciales e historial de órdenes. La compra se convierte en costo productivo al consumir o desperdiciar."
      />
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <details><summary className="cursor-pointer text-sm font-medium">Cómo se gestionan los pagos</summary><PaymentHelp /></details>
      {discrepancies.length>0&&<div role="alert" className="text-sm text-amber-800">{discrepancies.map(d=><p key={`${d.orderId}-${d.lineId}`}>{d.message}</p>)}</div>}
      {local&&<Button onClick={()=>setStockOpen(true)}>Nueva OC para depósito</Button>}
      <Dialog open={stockOpen} onOpenChange={setStockOpen}><DialogContent className="max-w-2xl overflow-hidden"><DialogHeader><DialogTitle>Nueva OC para depósito</DialogTitle><DialogDescription>Compras para stock general; recepción libre, sin proyecto.</DialogDescription></DialogHeader><StockOrderForm onDone={()=>setStockOpen(false)} onCancel={()=>setStockOpen(false)}/></DialogContent></Dialog>
      <Tabs defaultValue="ordenes">
        <TabsList>
          <TabsTrigger value="ordenes">Órdenes</TabsTrigger>
        </TabsList>
        <TabsContent value="ordenes" className="space-y-4">
          {orders.length === 0 ? (
            <EmptyState icon={FileText} title="Todavía no hay órdenes" description="Generalas desde Por comprar eligiendo los materiales." />
          ) : (
            [...orders]
              .sort((a, b) => b.number.localeCompare(a.number))
              .map((o) => (
                <Card key={o.id} role="region" aria-label={`Orden ${o.number}`}>
                  <CardHeader>
                    <CardTitle className="flex flex-wrap items-center gap-2">
                      {o.number} <span className="font-normal text-slate-600">· {o.supplier}</span> <OrderBadges order={o} />
                    </CardTitle>
                    <p className="text-sm text-slate-500">
                      {formatDate(o.date)} · total {formatCurrency(orderTotal(o))}
                      {o.invoiceNumber && ` · factura ${o.invoiceNumber} del ${formatDate(o.invoiceDate ?? o.date)} por ${formatCurrency(o.invoiceAmount ?? 0)}`}
                      {o.notes && ` · ${o.notes}`}
                    </p>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <ul className="divide-y divide-slate-100 text-sm">
                      {o.lines.map((l) => (
                        <li key={l.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                          <span className="min-w-0 break-words">
                            <strong>{isWarehouseLine(l)?"Depósito general":code(l.projectId)}</strong> · {l.materialName}
                          </span>
                          <span className="tabular text-slate-600">
                            {formatQty(l.quantity, l.unit)} × {formatCurrency(l.unitCost)} · recibido {formatNumber(l.receivedQuantity,3)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="flex flex-wrap gap-2">
                      {o.status === "draft" && (
                        <Button size="sm" onClick={async () => run(await sendOrder(o.id))}>
                          <Send /> Registrar envío al proveedor
                        </Button>
                      )}
                      {local && o.status === "sent" && o.received === "no" && <Button size="sm" variant="outline" onClick={() => { setReason(""); setCorrection({ orderId:o.id }); }}>Corregir envío</Button>}
                      {o.status !== "draft" && o.received !== "yes" && (
                        <Button size="sm" variant="outline" onClick={() => setAction({ kind: "receive", order: o })}>
                          <PackageCheck /> Recibir
                        </Button>
                      )}
                    </div>
                    <SupplierPayments orderId={o.id} embedded/>
                    {(o.statusHistory?.length || o.localReceipts?.length) ? <details className="text-xs"><summary>Historial de orden y recepciones</summary>
                      {o.statusHistory?.map((h,i) => <p key={i}>{formatDate(h.at)} · {h.by} · {ORDER_STATUS_LABELS[h.previous]} → {ORDER_STATUS_LABELS[h.next]} · {h.reason}</p>)}
                      {o.localReceipts?.map((r) => <div key={r.movementId} className="mt-2">{formatDate(r.date)} · {r.by} · {o.lines.find((l) => l.id === r.lineId)?.materialName} · {formatNumber(r.quantity,3)}
                        {r.reversedAt ? <span> · Revertida por {r.reversedBy}: {r.reason}</span> : local && <Button size="sm" variant="ghost" onClick={() => { setReason(""); setCorrection({ orderId:o.id,movementId:r.movementId }); }}>Revertir recepción</Button>}
                      </div>)}
                    </details> : null}
                  </CardContent>
                </Card>
              ))
          )}
        </TabsContent>
      </Tabs>
      <Dialog open={correction !== null} onOpenChange={(open) => !open && setCorrection(null)}><DialogContent>
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (!correction) return; const r = correction.movementId ? await reverseReceipt(correction.orderId,correction.movementId,reason) : await correctSent(correction.orderId,reason); run(r); if (r.ok) setCorrection(null); }}>
          <DialogHeader><DialogTitle>{correction?.movementId ? "Revertir recepción" : "Corregir envío"}</DialogTitle><DialogDescription>La corrección conserva el registro original y su motivo.</DialogDescription></DialogHeader>
          <Field label="Motivo" htmlFor="order-correction"><Input id="order-correction" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => setCorrection(null)}>Cancelar</Button><Button type="submit">Guardar corrección</Button></DialogFooter>
        </form>
      </DialogContent></Dialog>
      <ReceiveDialog order={action?.kind === "receive" ? action.order : null} onClose={() => setAction(null)} />
    </div>
  );
}

function ReceiveDialog({ order, onClose }: { order: PurchaseOrder | null; onClose: () => void }) {
  return (
    <Dialog open={order !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>{order && <ReceiveForm key={order.id} order={order} onClose={onClose} />}</DialogContent>
    </Dialog>
  );
}

function ReceiveForm({ order, onClose }: { order: PurchaseOrder; onClose: () => void }) {
  const receiveOrder = useConfirmedAction("receiveOrder");
  const projects = useAppStore((s) => s.projects);
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(order.lines.map((l) => [l.id, String(Math.max(0, l.quantity - l.receivedQuantity)).replace(".", ",")])));
  const [error, setError] = useState("");
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await receiveOrder(order.id, order.lines.map((l) => ({ lineId: l.id, quantity: parseDecimal(qty[l.id] ?? "") || 0 })));
        if (!r.ok) return setError(r.error);
        onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>Recibir {order.number}</DialogTitle>
        <DialogDescription>Lo recibido entra al destino indicado en cada línea: proyecto o depósito libre, con el costo real de la orden. Se puede recibir en partes, con hasta tres decimales por cantidad.</DialogDescription>
      </DialogHeader>
      {order.lines.map((l) => (
        <div key={l.id} className="grid grid-cols-[1fr_7rem] items-end gap-2 text-sm">
          <span className="min-w-0 break-words">
            <strong>{isWarehouseLine(l)?"Depósito general":projects.find((p) => p.id === l.projectId)?.code}</strong> · {l.materialName}
            <span className="block text-xs text-slate-500">pedido {formatQty(l.quantity, l.unit)} · ya recibido {formatNumber(l.receivedQuantity,3)}</span>
          </span>
          <Field label={`Llegó (${l.unit})`} htmlFor={`rcv-${l.id}`}>
            <Input id={`rcv-${l.id}`} inputMode="decimal" value={qty[l.id] ?? ""} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} />
          </Field>
        </div>
      ))}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <DialogFooter className="gap-2">
        <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
        <Button type="submit">Registrar recepción</Button>
      </DialogFooter>
    </form>
  );
}
