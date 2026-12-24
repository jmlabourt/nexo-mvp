// ─────────────────────────────────────────────────────────────
// Blerp — Modelo de dominio
// Estas entidades son independientes de la UI y de la persistencia.
// Hoy se guardan en localStorage (Zustand persist); el mismo modelo
// puede servirse luego desde una API/base de datos.
// ─────────────────────────────────────────────────────────────

export type ProjectStatus =
  | "quotation"
  | "approved"
  | "purchasing"
  | "production"
  | "installation"
  | "completed";

/**
 * Categorías de reporte (Lote 4). Se derivan de los rubros de la cotización y son las mismas en todas las pantallas.
 * Las siete anteriores se normalizan al leer (ver normalizeCategory).
 */
export type BudgetCategory = "materials" | "labor" | "design" | "admin" | "transport" | "financial" | "contingency";

/** Rubros (sectores) del catálogo cerrado de la cotización. */
export type RubroId =
  | "carpinteria_madera"
  | "carpinteria_metalica"
  | "plasticos"
  | "vidrios"
  | "instalacion_electrica"
  | "pintura"
  | "herrajes"
  | "graficas"
  | "insumos"
  | "transporte"
  | "embalaje"
  | "montaje"
  | "imprevistos";

/**
 * Tipo de un costo real (no material). Los valores coinciden con la base de datos.
 * "finishing" y el uso de máquinas ("other" con categoría Máquinas) solo existen en registros viejos.
 */
export type ActualEntryType =
  | "labor"
  | "outsourcing"
  | "finishing"
  | "logistics"
  | "installation"
  | "unexpected"
  | "other";

export type MaterialSource = "purchased_for_project" | "existing_stock" | "reused_leftover";

/** Cómo se determinó el costo unitario de un consumo (trazabilidad, evita caja negra). */
export type UnitCostOrigin = "manual" | "purchase" | "budget" | "catalog" | "reusable_pool";

export type AlertLevel = "info" | "warning" | "critical";

/**
 * Salud de un proyecto en curso (los finalizados no llevan chip):
 * risk = al menos una alerta Crítica abierta · attention = alertas de Atención y ninguna Crítica
 * · healthy = hay datos y no hay alertas · no_data = todavía no hay consumos ni costos.
 */
export type EconomicHealth = "no_data" | "healthy" | "attention" | "risk";

export interface BudgetLine {
  interventionId?: string;
  staffCategoryId?: string;
  staffCategoryName?: string;
  rateValidFrom?: string;
  rateQuotedOn?: string;
  quotationItem?: string;
  quotationItemKey?: string;
  quotationItemId?: string;
  id: string;
  /** Read-only BOM projection: historical need IDs, never written back to orders. */
  historicalNeedIds?: string[];
  category: BudgetCategory;
  description: string;
  /** Solo para líneas de materiales: vincula con el catálogo para reconciliar. */
  materialId?: string;
  /** null = monto directo (no aplica cantidad). */
  quantity: number | null;
  unit: string;
  /** Si quantity es null, unitCost representa el monto directo. */
  unitCost: number;
  total: number;
  notes?: string;
  /** Rubro de la cotización. Vacío solo en líneas anteriores al Lote 4 sin rubro reconocible. */
  rubro?: RubroId;
  /** Horas: tipo de hora cuya tarifa se usó. La tarifa queda congelada en unitCost. */
  hourRateId?: string;
  /** Operario asignado. El Cotizador ya no lo usa (Lote 4); queda para que el jefe de planta asigne (Lote 5). */
  operatorId?: string;
  /** "overtime" = horas extra: unitCost ya es tarifa × multiplicador. */
  hourType?: "normal" | "overtime";
  /** Mano de obra: jornada (horas por día) usada al cotizar, congelada con la tarifa. */
  hoursPerDay?: number;
  /** Multiplicador usado en las horas extra (trazabilidad del importe). */
  overtimeMultiplier?: number;
  /** Mano de obra: cuántos operarios pidió el Cotizador para el rubro (Lote 5B). */
  workers?: number;
}

/**
 * Cómo se valúan las horas reales: con el costo de cada operario o con la tarifa general de Mano de obra.
 * Hipótesis a confirmar con el cliente: el modelo admite las dos (por defecto, la del operario, como hasta ahora).
 */
export type LaborValuation = "operator" | "general";

/** Costos de la empresa que solo ve Administrativo (el resto de los roles nunca los recibe). */
export interface CostSettings {
  /** Horas extra = tarifa por hora × este multiplicador. */
  overtimeMultiplier: number;
  /** Gasto financiero: % sobre el precio de venta (a confirmar con el cliente). */
  financialPct: number;
  /** Jornada del operario, en horas por día (Configuración). */
  hoursPerDay: number;
  laborValuation: LaborValuation;
}

/** Qué valor tiene historial con vigencia. */
export type PriceKind = "hour_rate" | "overtime_multiplier" | "operator_cost" | "material_price";

/**
 * Un valor con "vigente desde" (Lote 5A). Un cambio es un registro nuevo: el historial solo crece.
 * subjectId: tipo de hora (labor/design/admin), "default" (multiplicador), id del operario o id del material.
 */
export interface PriceRecord {
  id: string;
  kind: PriceKind;
  subjectId: string;
  value: number;
  /** yyyy-mm-dd */
  validFrom: string;
  createdAt: string;
  createdBy: string;
}

/** Corrección auditada de un valor congelado (proyecto aprobado o cerrado). */
export interface ValueCorrection {
  id: string;
  projectId: string;
  target: "sales_price" | "budget_line";
  lineId?: string;
  field: "sales_price" | "quantity" | "unit_cost";
  /** "Precio de venta" o la descripción de la línea. */
  description: string;
  oldValue: number | null;
  newValue: number;
  reason: string;
  correctedBy: string;
  correctedAt: string;
}

/** Categorías de reporte que pueden tener horas. */
export type HourCategory = Extract<BudgetCategory, "labor" | "design" | "admin">;

/**
 * Tipo de hora con su tarifa (Configuración). Es una lista: se pueden sumar tipos sin cambiar el modelo.
 * `category` dice en qué categoría de reporte caen sus horas.
 */
export interface HourRate {
  id: string;
  name: string;
  hourlyRate: number;
  category: HourCategory;
}

/** Estado de una orden de compra (Lote 6). Pagada y Recibida van aparte. */
export type OrderStatus = "draft" | "sent" | "invoiced";
export type OrderReceived = "no" | "partial" | "yes";

/** Línea de una orden: un material de una línea del costo presupuestado de un proyecto, con el costo real conseguido. */
export interface PurchaseOrderLine {
  /** En reposición de depósito no existen proyecto ni necesidad: ambos IDs quedan vacíos. */
  destination?: "warehouse";
  id: string;
  projectId: string;
  /** Línea de materiales del presupuesto que cubre. */
  budgetLineId: string;
  materialId?: string;
  materialName: string;
  unit: string;
  quantity: number;
  /** Costo unitario real conseguido (la negociación queda afuera del sistema). */
  unitCost: number;
  receivedQuantity: number;
  note?: string;
}

/** Orden de compra (registro manual: sin mail ni banco). */
export interface PurchaseOrder {
  /** Auditoría frontend local: no reconstruir recepciones históricas sin evidencia. */
  localReceipts?: Array<{ movementId: string; lineId: string; lotId: string; quantity: number; date: string; by: string; reversedAt?: string; reversedBy?: string; reason?: string }>;
  statusHistory?: Array<{ previous: OrderStatus; next: OrderStatus; at: string; by: string; reason: string }>;

  id: string;
  /** Correlativo de la empresa: OC-0001. */
  number: string;
  supplier: string;
  date: string;
  status: OrderStatus;
  invoiceNumber?: string;
  invoiceAmount?: number;
  invoiceDate?: string;
  /** Información financiera: no cambia el costo. */
  paid: boolean;
  received: OrderReceived;
  notes?: string;
  lines: PurchaseOrderLine[];
  createdBy: string;
  createdAt: string;
}

export interface PurchaseEntry {
  id: string;
  projectId: string;
  materialId?: string;
  materialName: string;
  quantity: number;
  unit: string;
  unitCost: number;
  total: number;
  supplier?: string;
  date: string; // ISO yyyy-mm-dd
  notes?: string;
  createdBy: string;
  createdAt: string; // ISO datetime
}

export interface MaterialUsageEntry {
  interventionId?: string;
  id: string;
  projectId: string;
  materialId: string;
  materialName: string;
  date: string;
  quantityConsumed: number;
  wasteQuantity: number;
  reusableLeftoverQuantity: number;
  unit: string;
  unitCost: number;
  unitCostOrigin: UnitCostOrigin;
  source: MaterialSource;
  /** Si source = reused_leftover, qué ítem del pool se usó. */
  reusableMaterialId?: string;
  /** Lote de stock del que salió el material (ledger). */
  lotId?: string;
  /** Mueble del proyecto al que se imputa (vacío = general del proyecto). */
  itemId?: string;
  notes?: string;
  createdBy: string;
  createdAt: string;
}

export interface LaborDetail {
  role: string;
  workerName?: string;
  hours: number;
  /** Se congela al registrar: cambiar la tarifa del operario no altera el historial. */
  hourlyCost: number;
}

export interface ActualEntry {
  /** Categoría cotizada. null identifica trabajo adicional y undefined un vínculo sin especificar. */
  budgetCategoryId?: string | null;
  interventionId?: string;
  /** Rectificación monetaria explícita de otro costo; nunca material físico ni horas. */
  costAdjustment?: {
    originId:string; eventId:string; kind:"correction"|"reduction"|"cancellation";
    side:"reversal"|"replacement"|"net"; reason:string; reference?:string; effectiveDate:string;
    previous:OtherCostValue; next:OtherCostValue;
  };
  categoryId?: string;
  corrections?: Array<{
    id?: string; sourceEntryId?: string; hourlyCost?: number;
    previous: { date: string; projectId: string; itemId?: string; rubro?: RubroId; hours: number; amount: number; assignmentId?: string; budgetCategoryId?: string | null };
    next: { date: string; projectId: string; itemId?: string; rubro?: RubroId; hours: number; amount: number; assignmentId?: string; budgetCategoryId?: string | null };
    allocations?: Array<{ entryId:string;projectId:string;assignmentId:string;itemId?:string;rubro:RubroId;date:string;hours:number;amount:number }>;
    reason: string; by: string; at: string;
  }>;
  id: string;
  projectId: string;
  date: string;
  type: ActualEntryType;
  category: BudgetCategory;
  description: string;
  amount: number;
  supplier?: string;
  labor?: LaborDetail;
  /** Operario (tabla de operarios) que hizo las horas. */
  operatorId?: string;
  /** Etapa en la que se trabajó. */
  stage?: ProjectStatus;
  /** Mueble del proyecto al que se imputa (vacío = general del proyecto). */
  itemId?: string;
  /** Horas: rubro del proyecto en el que se trabajó (Lote 5B). */
  rubro?: RubroId;
  /** Horas: asignación del jefe de planta que se confirmó o corrigió. */
  assignmentId?: string;
  notes?: string;
  createdBy: string;
  createdAt: string;
}

export interface OtherCostValue {
  date:string; amount:number; type:Exclude<ActualEntryType,"labor">; category:BudgetCategory;
  description:string; supplier?:string; itemId?:string; notes?:string;
}

/**
 * Asignación del Jefe de planta (Lote 5B): qué operario trabaja en qué proyecto y rubro un día, y cuántas horas
 * se prevén. Sin importes.
 */
export interface WorkAssignment {
  /** Categoría cotizada. null identifica trabajo adicional y undefined un vínculo sin especificar. */
  budgetCategoryId?: string | null;
  interventionId?: string;
  overloadReason?: string;
  /** Identidad del alta múltiple local para reintentos sin duplicaciones. */
  batchId?: string;
  hourKind?: "labor" | "design" | "admin";
  id: string;
  projectId: string;
  /** Producto del proyecto (Lote 6). Solo las asignaciones anteriores pueden no tenerlo. */
  itemId?: string;
  rubro: RubroId;
  operatorId: string;
  /** yyyy-mm-dd */
  date: string;
  plannedHours: number;
  notes?: string;
  createdBy: string;
  createdAt: string;
}

export type ActivityKind =
  | "created"
  | "status"
  | "budget"
  | "purchase"
  | "usage"
  | "cost"
  | "leftover"
  | "deviation"
  | "progress"
  | "stock"
  | "stage"
  | "closed"
  /** Circuito comercial (subestados de En cotización): renegociación de precio y no aprobado, con su motivo. */
  | "negotiation"
  | "rejected"
  /** Administración define la entrega de un proyecto listo (retiro, flete e instalación o finalizar). */
  | "delivery";

export interface ActivityEvent {
  id: string;
  at: string;
  actor: string;
  kind: ActivityKind;
  message: string;
}

export interface QuotationParameters {
  materialsTargetPct:number;
  laborTargetPct:number;
  financialPct:number;
  deadlineDays:number|null;
}

export interface Project {
  completedInterventions?: Record<string, { date: string; by: string; at: string }>;
  productionDecision?:{date:string;reason:string;by:string;at:string};
  procurementNotifiedAt?:string;
  quotationParameters?: QuotationParameters;
  id: string;
  code: string;
  name: string;
  client: string;
  projectType: string;
  description: string;
  status: ProjectStatus;
  startDate: string;
  dueDate: string;
  createdAt: string;
  updatedAt: string;
  salesPrice: number;
  owner: string;
  budgetLines: BudgetLine[];
  actualEntries: ActualEntry[];
  materialUsages: MaterialUsageEntry[];
  purchaseEntries: PurchaseEntry[];
  activity: ActivityEvent[];
  isClosed: boolean;
  closedAt?: string;
  /** Operarios asignados al proyecto (ids de la tabla de operarios). */
  assignedOperatorIds: string[];
  /** Muebles / ítems del proyecto. Vacío = proyecto de un solo bloque. */
  items: ProjectItem[];
  /** Bitácora por etapa (compras, producción, instalación). */
  stageLogs: StageLog[];
  /** Archivos adjuntos (proyecto, mueble o etapa). */
  attachments: Attachment[];
  /** Presupuesto aprobado original. Se captura una sola vez y no se pisa. */
  baseline?: ProjectBaseline;
  /**
   * Estado de materiales calculado por la base (Lote 6). Solo lo trae el Jefe de planta, que no recibe costos ni órdenes;
   * los demás roles lo derivan de las necesidades (materialsState).
   */
  materialsState?: "none" | "on_the_way" | "complete" | null;
}

/** Rubro que necesita un producto (Lote 6): horas estimadas para toda la cantidad y operarios que pide (sin nombre). */
export interface ProductRubro {
  rubro: RubroId;
  hours: number;
  workers: number;
}

/** Producto del proyecto (ej. "Mesa × 10"). Antes "mueble": es el mismo registro (project_items). */
export interface ProjectItem {
  quotationName?:string;
  quotationKey?: string;
  /** Auditoría local de unidades: no reconstruir fechas de totales históricos. */
  unitsHistory?: Array<{ date:string; previous:number; next:number; by:string; at:string }>;
  id: string;
  name: string;
  description?: string;
  quantity: number;
  /** Rubros que necesita, con horas estimadas y operarios pedidos (los define el Administrativo). */
  rubros: ProductRubro[];
  /** Unidades terminadas: las carga SOLO el Jefe de planta (o un Administrativo). */
  completedUnits: number;
}

/** Estado de un producto (y, derivado de sus productos, el de producción del proyecto). */
export type ProductionStatus = "pending" | "in_production" | "done";

export interface ProjectBaseline {
  quotationParameters?: QuotationParameters;
  items?: ProjectItem[];
  capturedAt: string;
  capturedBy: string;
  salesPrice: number;
  dueDate: string;
  budgetTotal: number;
  lines: BudgetLine[];
}

export type StageKey = "purchasing" | "production" | "installation";

export interface StageLog {
  id: string;
  projectId: string;
  stage: StageKey;
  date: string;
  kind: "note" | "incident";
  text: string;
  responsible?: string;
  itemId?: string;
  createdBy: string;
  createdAt: string;
}

export interface Attachment {
  id: string;
  projectId: string;
  itemId?: string;
  stage?: StageKey;
  stageLogId?: string;
  name: string;
  mimeType: string;
  size: number;
  /** Ruta dentro del bucket de Supabase Storage. */
  storagePath: string;
  uploadedBy: string;
  uploadedAt: string;
}

export interface Operator {
  id: string;
  name: string;
  role: string;
  hourlyCost: number;
  /** false = dado de baja (baja lógica). Sus horas y costos se conservan. */
  active: boolean;
  /** Fecha de la baja. Vacío si está activo. */
  deactivatedAt?: string;
  /** Usuario (auth) vinculado, si el operario entra al sistema. */
  userId?: string;
  email?: string;
  createdAt: string;
  /** Días de la semana que trabaja (0 = domingo … 6 = sábado). Sin dato: lunes a viernes (Lote 6 · Fase 3). */
  workDays?: number[];
  /** Configuración habitual por persona; nunca se edita desde Planta. */
  hoursPerDay?: number;
  enabledRubros?: RubroId[];
  productive?: boolean;
}

/** Excepción de un día puntual: "trabaja este sábado (4 h)" o "no viene el viernes". La edita el Jefe de planta. */
export interface DayException {
  operatorId: string;
  date: string;
  works: boolean;
  /** Si trabaja: horas de ese día. Sin dato: la jornada de Configuración. */
  hours?: number;
  note?: string;
  createdBy: string;
  createdAt: string;
}

/**
 * Entrega de material del Jefe de planta a un producto (y un operario): solo cantidades (docs/PLANTA_MATERIALES.md).
 * No es costo: lo es lo que el cierre del día registra como consumo o desperdicio.
 */
export interface MaterialDelivery {
  id: string;
  projectId: string;
  itemId?: string;
  operatorId?: string;
  materialId: string;
  materialName: string;
  unit: string;
  quantity: number;
  /** De dónde salió: el depósito (stock libre) o lo ya asignado al proyecto. */
  source: "warehouse" | "project";
  date: string;
  /** Cierre del día que la cerró (sin cerrar = sigue en planta). */
  closedAt?: string;
  closeId?: string;
  consumed?: number;
  waste?: number;
  leftover?: number;
  createdBy: string;
  createdAt: string;
}

export interface MaterialRequest {
  id: string;
  projectId: string;
  materialId: string;
  materialName: string;
  quantity: number;
  unit: string;
  note?: string;
  requestedBy: string;
  status: "open" | "resolved" | "cancelled";
  createdAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

// ── Stock (ledger) ────────────────────────────────────────────

/** Dónde está físicamente (o contablemente) una cantidad de material. */
export type Place =
  | { type: "supplier" }
  | { type: "warehouse" }
  | { type: "project"; projectId: string }
  | { type: "consumed"; projectId: string }
  | { type: "waste"; projectId: string }
  | { type: "converted" };

export type MovementKind =
  | "purchase_in"
  | "opening"
  | "assign"
  | "release"
  | "transfer"
  | "consume"
  | "waste"
  | "to_leftover"
  | "leftover_in"
  | "supplier_return"
  | "adjustment";

/** Medidas opcionales de un sobrante (solo se piden según el tipo de material). */
export interface LeftoverDims {
  lengthMm?: number;
  widthMm?: number;
  thicknessMm?: number;
  finish?: string;
}

export interface StockLot {
  orderId?: string;
  orderLineId?: string;
  id: string;
  materialId: string;
  materialName: string;
  unit: string;
  /** Costo unitario del lote: viaja con el material aunque se use en otro proyecto. */
  unitCost: number;
  kind: "purchase" | "leftover" | "opening";
  supplier?: string;
  purchaseEntryId?: string;
  /** Proyecto para el que se compró / del que sobró. */
  originProjectId?: string;
  originProjectName?: string;
  parentLotId?: string;
  location?: string;
  dims?: LeftoverDims;
  notes?: string;
  createdBy: string;
  createdAt: string;
}

export interface StockMovement {
  reversalOf?: string;
  id: string;
  lotId: string;
  kind: MovementKind;
  quantity: number;
  from: Place;
  to: Place;
  date: string;
  /** Proyecto al que se imputa (consumo / desperdicio). */
  projectId?: string;
  itemId?: string;
  /** En to_leftover: lote hijo que recibe la cantidad. */
  intoLotId?: string;
  /** Agrupa los movimientos de una misma acción (ej.: las dos patas de un sobrante). */
  groupId?: string;
  note?: string;
  createdBy: string;
  createdAt: string;
}

export interface ReusableMaterial {
  id: string;
  materialId: string;
  materialName: string;
  quantity: number;
  unit: string;
  unitCost: number;
  originProjectId: string;
  originProjectName: string;
  createdAt: string;
}

export interface CatalogMaterial {
  id: string;
  name: string;
  unit: string;
  /** Costo de referencia (último conocido). Solo se usa si no hay compra ni presupuesto. */
  referenceCost: number;
  /** Clasificación heredada opcional; no condiciona el uso del material. */
  rubro?: RubroId;
}

export interface AlertSettings {
  categoryWarningPct: number;
  categoryCriticalPct: number;
  marginWarningPp: number;
  marginCriticalPp: number;
  daysWithoutRecords: number;
  dueSoonDays: number;
  /** Alerta si pasó este % del plazo y el proyecto todavía no llegó a Producción. */
  deadlineNoProductionPct: number;
  /** Desvío de horas (Lote 5B, supuesto a ajustar): alerta si las horas reales superan las previstas en este %… */
  hoursDeviationPct: number;
  /** …o en estas horas, lo que ocurra primero. */
  hoursDeviationHours: number;
  /** Compras (Lote 5C, supuesto a ajustar): avisa el material sin comprar que se necesita en estos días o menos. */
  purchaseLeadDays: number;
}

export type AlertKind =
  | "category"
  | "margin"
  | "stale"
  | "due"
  | "reconciliation"
  | "staffing"
  | "hours"
  | "overload"
  | "unassigned"
  | "purchase_due"
  | "purchase_cost"
  /** Compras/Administrativo: pedido en una orden y sin recibir, para una obra que arranca pronto o ya arrancó. */
  | "material_arrival"
  /** Jefe de planta (sin importes): la obra arranca pronto o ya arrancó y el material no está completo. */
  | "material_missing"
  /** Administrativo: material entregado en planta y sin cierre del día (no se sabe cuánto se consumió). */
  | "delivery_open"
  /** Administrativo: resumen con costo de un cierre del día del Jefe de planta. */
  | "day_close"
  /** Compras y Gerencia: Diseño cambió la cantidad de materiales respecto de la cotización. */
  | "design_change";

export interface Alert {
  /** Determinístico: permite marcarla como resuelta. Incluye el nivel para que un agravamiento reaparezca. */
  id: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  kind: AlertKind;
  level: AlertLevel;
  title: string;
  message: string;
  /** Cuánto cuesta, en pesos (solo Administrativo y Compras; nunca Jefe de planta ni Operario). */
  impactAmount?: number;
  /** El costo en puntos de margen sobre el precio de venta (solo Administrativo). */
  impactPoints?: number;
  expectedMargin?: number;
  projectedMargin?: number;
  /** Qué revisar: dónde se resuelve. */
  action?: string;
  /** De dónde sale (registros de horas, asignaciones): la alerta se puede rastrear hasta ellos. */
  records?: string[];
  /**
   * Clave con la que se marca como resuelta: alerta + sus datos (título e importe).
   * Queda resuelta hasta que cambie el dato: si cambia (más horas, otro monto), la alerta vuelve.
   */
  resolutionKey: string;
}

export interface DemoUser {
  name: string;
  role: string;
}

/** Rol del usuario dentro de la empresa. owner/member = Gestión; operator = Taller. */
/**
 * Rol de la cuenta en la base. owner/member = Administrativo (owner es quien creó la empresa),
 * compras = Compras, jefe_planta = Jefe de planta, operator = Operario. Ver lib/permissions.ts.
 */
export type AppRole = "owner" | "member" | "comercial" | "compras" | "jefe_planta" | "operator";

// ─────────────────────────────────────────────────────────────
// Contratos de las cinco sesiones que TODAVÍA NO TIENEN persistencia en la base (ver PENDIENTES_BACKEND.md).
// La interfaz los usa con "Datos de ejemplo" (marcados) o sin datos; nunca simula un guardado.
// ─────────────────────────────────────────────────────────────

/** Factura al cliente (o cuota prevista). Facturación ≠ precio de venta ≠ cobro. */
export interface ClientInvoice {
  id: string;
  projectId: string;
  /** "issued" = facturada · "planned" = prevista (todavía no se facturó). */
  status: "issued" | "planned";
  /** Fecha de la factura (o la prevista). */
  date: string;
  /** Importe sin IVA (la misma base que el precio de venta). */
  amount: number;
  number?: string;
  /** Vencimiento del cobro. */
  dueDate?: string;
  /** Fecha en que se cobró (sin dato = no se cobró). */
  collectedAt?: string;
  concept?: string;
}

/** Cómo va la negociación de una cotización. */
export type NegotiationStatus = "sent" | "negotiating" | "waiting_client";

/** Información comercial de una cotización (o de una oportunidad sin proyecto todavía). */
export interface Opportunity {
  id: string;
  /** Proyecto en Cotización, si existe. */
  projectId?: string;
  ref: string;
  client: string;
  name: string;
  /** Importe cotizado (sin IVA). */
  amount: number;
  expectedApprovalDate?: string;
  startDate?: string;
  dueDate?: string;
  /** 0 a 100. null = sin estimar (nunca se inventa). */
  probability: number | null;
  negotiation: NegotiationStatus;
  /** Horas presupuestadas por rubro de trabajo (nombre del rubro → horas). */
  hoursByRubro: Record<string, number>;
}

/** Capacidad de un rubro de trabajo (Configuración de Gerencia). */
export interface RubroCapacity {
  members?: Array<{ hoursPerDay: number; workDays: number[] }>;
  rubro: string;
  employees: number;
  hoursPerDay: number;
  /** Días de la semana (0 = domingo … 6 = sábado). */
  workDays: number[];
}

/** Parámetros de Gerencia sin persistencia todavía. */
export interface ManagementParams {
  /** Inflación mensual estimada, en %. */
  inflationMonthlyPct: number;
  /** Formato del código de proyecto: {prefijo}{numero}_{cliente}_{nombre}. */
  projectCodePattern: string;
  projectCodePrefix: string;
  /** Rubros de trabajo de la empresa (texto libre). */
  workRubros: Array<{ name: string; active: boolean }>;
  /** Puesto del operario → rubro de trabajo (para no contar dos veces a quien trabaja en varios rubros). */
  roleToRubro: Record<string, string>;
}

/** Cliente (la tabla existe en la base; su lectura y edición desde la app están pendientes). */
export interface ClientRecord {
  id: string;
  name: string;
  contact?: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  active: boolean;
}

/** Proveedor (directorio compartido Administración ↔ Compras). */
export interface SupplierRecord {
  id: string;
  name: string;
  contact?: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  catalogUrl?: string;
}

/** Estado de los planos de un mueble (Diseño). No reemplaza las etapas del mueble. */
export type DesignStatus = "preparing" | "sent" | "waiting_approval" | "approved";

/** Etapas de un mueble: pueden estar varias activas a la vez. */
export type FurnitureStage = "design" | "purchasing" | "production" | "installation" | "done";

/** Línea de la lista de materiales (BOM) de un mueble. */
export interface BomLine {
  material: string;
  spec?: string;
  quantity: number;
  unit: string;
  notes?: string;
}

/** Lo que Diseño agrega a cada mueble (sin persistencia todavía). */
export interface FurnitureDesign {
  itemId: string;
  designStatus: DesignStatus;
  stages: FurnitureStage[];
  bom: BomLine[];
  bomStatus: "draft" | "ready";
  notes?: string;
}

/** Rechazo comercial de una cotización: queda el motivo; no es un estado más del proyecto. */
export interface CommercialRejection {
  projectId: string;
  date: string;
  reason: string;
}

// ─────────────────────────────────────────────────────────────
// Registros de la demo integral (contratos del frontend). En el modo demostración se guardan en el navegador; la
// persistencia real en la base es del equipo de backend (PENDIENTES_BACKEND.md). Todos los importes son sin IVA.
// ─────────────────────────────────────────────────────────────

/** Factura de venta emitida al cliente (la registra Administración). Facturado ≠ cobrado. */
export interface SalesInvoice {
  handoverId?: string;
  dueDate?:string;
  condition?:string;
  milestoneId?:string;
  cancelled?:boolean;
  id: string;
  projectId: string;
  number: string;
  /** Fecha de emisión: define el mes de facturación. */
  date: string;
  amount: number;
  notes?: string;
  createdBy: string;
  createdAt: string;
}

/** Cobro real (fecha de ingreso). Sin factura = anticipo/seña; después se puede aplicar a una factura sin duplicarse. */
export interface Collection {
  id: string;
  projectId: string;
  /** Factura a la que se aplica; vacío = anticipo todavía sin factura. */
  invoiceId?: string;
  date: string;
  amount: number;
  notes?: string;
  createdBy: string;
  createdAt: string;
}

/**
 * Pago a un proveedor, registrado por Administración sobre la obligación vinculada en la orden de compra.
 * Un pago no es ingreso ni un costo nuevo: el costo del material ya está en el proyecto.
 */
export interface SupplierPayment {
  paymentRequestId?:string;
  id: string;
  orderId: string;
  date: string;
  amount: number;
  reference: string;
  by: string;
  at: string;
}

/** Cambio del monto contratado vigente (Administración, con motivo). El monto original aprobado no se pisa. */
export interface ProjectIntervention {
  id: string;
  itemId: string;
  name: string;
  affectedUnits: number;
  unitReferences: string[];
  rubros: ProductRubro[];
  lines: BudgetLine[];
}

export interface ApprovedExpansion {
  originalApprovedOn?: string;
  reference: string;
  approvedOn: string;
  addedUnits: Record<string, number>;
  interventions: ProjectIntervention[];
}

export interface ContractRevision {
  expansion?: ApprovedExpansion;
  id: string;
  projectId: string;
  previous: number;
  next: number;
  reason: string;
  by: string;
  at: string;
}

/** Un cobro previsto (seña, cuota o saldo). */
export interface ScheduledPayment {
  id: string;
  label: string;
  amount: number;
  /** Fecha prevista de cobro. */
  date: string;
}

/** Condiciones de pago pactadas en la cotización (se usan para el gasto financiero y lo previsto de facturar). */
export interface PaymentTerms {
  projectId: string;
  /** Días después de la entrega en que paga el cliente (pago único). */
  daysAfterDelivery: number;
  /** Seña / cuotas con importe y fecha. Vacío = pago único del total a `daysAfterDelivery` de la entrega. */
  schedule: ScheduledPayment[];
}

/** Línea de un BOM versionado. `budgetLineId` la vincula con la línea de materiales cotizada del mismo mueble. */
export interface BomVersionLine {
  id: string;
  material: string;
  materialId?: string;
  spec?: string;
  quantity: number;
  unit: string;
  budgetLineId?: string;
}

/** BOM de un mueble. Solo la versión publicada alimenta Compras y Planta; publicar otra no pisa lo anterior. */
export interface BomVersion {
  id: string;
  projectId: string;
  itemId: string;
  version: number;
  status: "draft" | "published";
  lines: BomVersionLine[];
  notes?: string;
  createdBy: string;
  createdAt: string;
  publishedAt?: string;
}

/** Entrega real al cliente (la confirma el Jefe de planta). Distinta de la entrega interna de materiales. */
export interface ClientHandover {
  id: string;
  projectId: string;
  date: string;
  by: string;
  /** Cantidades entregadas por ítem. Una entrega histórica sin cantidades cubría el proyecto completo. */
  quantities?: Record<string, number>;
  notes?: string;
}

/**
 * Horas propias de Administración, Compras o el Jefe de planta. Con `projectId` se imputan a esa OT (costo = horas ×
 * costo por hora vigente, congelado al cargar); sin proyecto son "Trabajo interno" y no van a ninguna OT.
 */
export interface InternalHours {
  categoryName?: string;
  costCategory?: HourCategory;
  categoryId?: string;
  itemId?: string;
  corrections?: Array<{ previous: { date: string; hours: number; allocations?: Array<{ projectId:string;amount:number }> }; next: { date:string;hours:number;allocations?: Array<{ projectId:string;amount:number }> }; by:string;at:string;reason:string }>;
  id: string;
  /** Persona que trabajó (nombre de la sesión en la demo). */
  employeeId: string;
  projectId?: string;
  date: string;
  hours: number;
  task: string;
  /** Costo por hora vigente al cargar (solo horas de proyecto). */
  hourlyCost?: number;
  createdAt: string;
  /** Distribución monetaria congelada al registrar, sin crear horas productivas. */
  allocations?: Array<{ projectId: string; amount: number }>;
}

/** Rubro del catálogo de la empresa (Gerencia lo crea, renombra o desactiva; los demás lo eligen). */
export interface RubroCatalogEntry {
  id: string;
  name: string;
  active: boolean;
}

/** Tarifa con vigencia: por rubro, o excepción de una persona (la excepción prevalece). */
export interface RateRecord {
  id: string;
  /** "rubro" + id del rubro, o "employee" + id del empleado. */
  scope: "rubro" | "employee";
  subjectId: string;
  hourlyRate: number;
  validFrom: string;
  createdBy: string;
  createdAt: string;
}

/** Cliente del directorio (alta y edición en la demo). */
export interface ClientEntry extends ClientRecord {
  previousNames?: string[];
  createdAt: string;
}

/** Proveedor del directorio compartido (alta y edición en la demo). */
export interface SupplierEntry extends SupplierRecord {
  previousNames?: string[];
  website?: string;
  active: boolean;
  createdAt: string;
}

/** Cierre de un proyecto por Gerencia. `pendingCosts` = avisos al cerrar ("Cerrado con costos pendientes"). */
export interface ProjectClosure {
  projectId: string;
  date: string;
  by: string;
  pendingCosts: string[];
}

/** Costo general de la empresa (alquiler, servicios…): informativo, no se imputa a ningún proyecto. */
export interface GeneralCost {
  id: string;
  name: string;
  monthlyAmount: number;
}

/** Todos los registros nuevos de la demo integral, en un solo lugar. */
/** Registros frontend para integrar después, sin alterar contratos del backend. */
export interface ExternalWork {
  status?:"commissioned"|"completed";
  completedDate?:string;
  completedBy?:string;
  completedAt?:string;
  id: string;
  kind: "hourly" | "workshop";
  projectId: string;
  itemId?: string;
  rubro: RubroId;
  date: string;
  description: string;
  supplier?: string;
  hours?: number;
  estimatedCost?: number;
  confirmedCost?: number;
  confirmedBy?: string;
  confirmedAt?: string;
  costHistory?: Array<{ previous?: number; next: number; by: string; at: string; reason?: string }>;
  createdBy: string;
  createdAt: string;
}
export interface FrontendPersonnel {
  views?: Array<"gerencia" | "administracion" | "compras" | "jefe_planta" | "operario">;
  workDays?: number[];
  employeeId: string;
  enabled: boolean;
  view: "gerencia" | "administracion" | "compras" | "jefe_planta" | "operario";
  hoursPerDay?: number;
  enabledRubros?: RubroId[];
  productive?: boolean;
  categoryIds?: string[];
  contact?: string;
  phone?: string;
  joinedOn?: string;
  accessEnabledOn?: string;
}
export interface PaymentRequest {
  cancelled?:{at:string;by:string;reason:string;remaining:number};
  id:string; orderId:string; amount:number; date:string; reason:string;
  by:string; at:string;
  banking?:{ instrument:"transfer"|"echeq"; issuedOn:string; reference:string; dueOn?:string };
}
export interface FinancialCorrection {
  id:string; entity:"invoice"|"collection"|"payment"|"banking"; targetId:string;
  before:unknown; after:unknown; reason:string; by:string; at:string;
}
export interface CapacityPlan {
  id:string; rubro:RubroId; from:string; to:string; workers:number; hoursPerWorker:number;
  note:string; by:string; at:string;
}
export interface Ledger {
  paymentRequests?:PaymentRequest[];
  financialCorrections?:FinancialCorrection[];
  capacityPlans?:CapacityPlan[];
  quoteDefaults?: { materialsTargetPct:number; laborTargetPct:number };
  materialCatalog?: Array<CatalogMaterial & { active?: boolean; validFrom: string }>;
  /** Extensiones frontend locales; no se envían al backend. */
  externalWork?: ExternalWork[];
  projectNomenclature?: { pattern: string; prefix: string; nextNumber: number };
  staffCategories?: Array<{ kind?:"operator"; id: string; name: string; category: HourCategory; hourlyCost: number; legacyHourlyCost?:number; active?: boolean; rates?: Array<{ validFrom:string; hourlyCost:number; by:string; at:string }> }>;
  capacityBase?: Record<string, number>;
  capacityAdjustments?: Array<{ id: string; rubro?: RubroId; date: string; hours: number; note: string; by: string; at: string }>;
  externalRates?: Array<{ rubro: RubroId; hourlyCost: number; validFrom: string; by: string; at: string }>;
  personnel?: FrontendPersonnel[];
  salesInvoices: SalesInvoice[];
  collections: Collection[];
  supplierPayments: SupplierPayment[];
  contractRevisions: ContractRevision[];
  paymentTerms: PaymentTerms[];
  boms: BomVersion[];
  handovers: ClientHandover[];
  internalHours: InternalHours[];
  closures: ProjectClosure[];
  generalCosts: GeneralCost[];
  rubroCatalog: RubroCatalogEntry[];
  rates: RateRecord[];
  clients: ClientEntry[];
  suppliers: SupplierEntry[];
  /** Tasa mensual de gasto financiero (%), editable por Gerencia. Interés simple, mes de 30 días. */
  financialMonthlyRatePct: number;
}
