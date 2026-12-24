// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {cleanup,render,screen,fireEvent} from "@testing-library/react";
import type {Ledger,Operator,Project} from "@/types";
import {project,line} from "./helpers";
import {useAppStore} from "@/store/use-app-store";
import {EMPTY_LEDGER,registerInternalHours} from "@/lib/ledger";
import {categoryCostAt,employeeCost,saveStaffCategory} from "@/lib/personnel";
import {economicView,profitView,ledgerAtDate} from "@/lib/tablero";
import {actualByCategory,laborCostDetails,projectEconomics,staffCostRecords} from "@/lib/calculations";
import {computeCalculator,initialCalcState,newProductRow,quoteActionBlocker,productInputs} from "@/components/budget/calculator-state";
import {DEFAULT_HOUR_RATES,DEFAULT_SETTINGS} from "@/lib/constants";
import {DEFAULT_COST_SETTINGS} from "@/lib/supabase/workspace";
import {commercialQuotePdf,commercialQuoteOf} from "@/lib/commercial-quote";
import {createProject,changeStatus} from "@/lib/project-operations";
import {costRows} from "@/lib/gerencia";
import {EMPTY_STOCK} from "@/lib/stock";
vi.mock("next/navigation",()=>({useRouter:()=>({push:vi.fn(),replace:vi.fn()}),usePathname:()=>"/quotes",useSearchParams:()=>new URLSearchParams()}));
const {QuotePage}=await import("@/components/quotes/quote-page");
const {StaffCategoriesSettings}=await import("@/components/settings/frontend-production");
const {DeviationSection}=await import("@/components/projects/deviation-section");
const {HoursTab}=await import("@/components/projects/hours-tab");
const {AssignmentDialog}=await import("@/components/plant/assignment-dialog");
const {AdminDashboard}=await import("@/components/admin/admin-dashboard");
const {QuoteWorkspace}=await import("@/components/budget/quote-workspace");
const day="2026-11-05",now=day+"T15:00:00.000Z",context={actor:"Gerencia aislada",now,role:"owner" as const};
const categories:NonNullable<Ledger["staffCategories"]>=[{id:"craft",name:"Operario",category:"labor",hourlyCost:10000,rates:[{validFrom:"2026-11-01",hourlyCost:10000,by:"G",at:"2026-11-01T12:00:00Z"}]},{id:"sales",name:"Comercial",category:"admin",hourlyCost:8000}];
const diego:Operator={id:"diego",name:"Diego Sosa",role:"No define tarifa",active:true,productive:true,hourlyCost:99999,enabledRubros:["carpinteria_madera"],workDays:[0,1,2,3,4,5,6],createdAt:now};
const juan:Operator={...diego,id:"juan",name:"Juan Pérez",productive:false,hourlyCost:99999};
function ledger():Ledger{return {...EMPTY_LEDGER,financialMonthlyRatePct:0,staffCategories:structuredClone(categories),personnel:[{employeeId:"diego",view:"operario",enabled:true,productive:true,categoryIds:["craft"],enabledRubros:["carpinteria_madera"],workDays:[0,1,2,3,4,5,6]},{employeeId:"juan",view:"administracion",enabled:true,productive:false,categoryIds:["sales"]}],rubroCatalog:[{id:"carpinteria_madera",name:"Carpintería madera",active:true}],rates:[{id:"exception",scope:"employee",subjectId:"diego",hourlyRate:12500,validFrom:"2026-11-01",createdBy:"Gerencia",createdAt:now}]};}
const item={id:"i",name:"Mueble 1",quantity:1,completedUnits:0,rubros:[{rubro:"carpinteria_madera" as const,hours:10,workers:1}]};
/** Reproducción aislada de las cifras comunicadas; no lee ni modifica OT1060 del navegador. */
function oldQuote():Project {
 const lines=[line("labor",10,19000,{id:"old-labor",rubro:"carpinteria_madera",unit:"h",hourRateId:"old-configuration"}),line("admin",5,8000,{id:"old-commercial",rubro:"carpinteria_madera",unit:"h",hourRateId:"sales",description:"Carpintería madera: comercial",quotationItemId:"i"}),line("financial",null,17293,{id:"old-finance"})];
 return project({code:"OT1060-fixture",name:"Prueba aislada",client:"Cliente ficticio",startDate:day,dueDate:"2026-12-05",items:[item],salesPrice:345865,assignedOperatorIds:["diego"],budgetLines:lines,baseline:{capturedAt:now,capturedBy:"A",items:[structuredClone(item)],lines:structuredClone(lines),salesPrice:345865,dueDate:"2026-12-05",budgetTotal:247293}});
}
const st=()=>useAppStore.getState();const mode=(currentMode:"gerencia"|"administracion"|"compras"|"jefe_planta"|"operario",actingOperatorId:string|null=null)=>useAppStore.setState({currentMode,actingOperatorId});
function ok<T>(r:{ok:true;value:T}|{ok:false;error:string}):T{if(!r.ok)throw Error(r.error);return r.value;}
function quote(){const s=initialCalcState(0);s.products=[newProductRow("Mesa")];s.products[0].rubros[0].hours="10";s.products[0].rubros[0].materials=[];s.staffHours=[{categoryId:"sales",hours:"5"}];return s;}
const calc=(state=quote(),cats=categories,date=day)=>computeCalculator(state,"",{projects:[],rates:DEFAULT_HOUR_RATES,overtimeMultiplier:1.5,hoursPerDay:8,salesPrice:345865,isDemo:false,staffCategories:cats,quoteDate:date});
beforeEach(()=>{vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(now);localStorage.clear();useAppStore.setState({demoLocal:true,isDemo:true,organizationId:null,role:"owner",currentMode:"gerencia",userName:"Gerencia aislada",userId:null,userEmail:"",actingOperatorId:null,projects:[oldQuote()],operators:[diego,juan],ledger:ledger(),assignments:[],orders:[],stock:EMPTY_STOCK,dayExceptions:[],deliveries:[],requests:[],reviewedHoursKeys:[],resolvedAlertIds:[],settings:{...DEFAULT_SETTINGS},hourRates:DEFAULT_HOUR_RATES,costSettings:{...DEFAULT_COST_SETTINGS},priceHistory:[],syncStatus:"idle",syncError:null});});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.useRealTimers();});

describe("Categorías libres, vigencia e identidad de tarifa",()=>{
 it("múltiples productivas y no operarias con nombres libres; no cambia clasificación histórica",()=>{let l=saveStaffCategory(ledger(),{name:"Oficial especial",category:"labor",hourlyCost:12000,validFrom:day},context);l=saveStaffCategory(l,{name:"Comercial técnica",category:"admin",hourlyCost:7000,validFrom:day},context);expect(l.staffCategories!.filter(c=>c.category==="labor")).toHaveLength(2);const c=l.staffCategories!.at(-1)!;expect(()=>saveStaffCategory(l,{id:c.id,name:"Cambio",category:"labor",hourlyCost:1,validFrom:day},context)).toThrow(/naturaleza/);expect(()=>saveStaffCategory(l,{name:"Comercial",category:"admin",hourlyCost:1,validFrom:day},context)).toThrow(/Ya existe/);});
 it("Diego usa excepción 12.500; Juan hereda 8.000 sin tomar 99.999 legado",()=>{expect(employeeCost(ledger(),diego,day)).toMatchObject({hourlyCost:12500,categoryId:"craft"});expect(employeeCost(ledger(),juan,day)).toMatchObject({hourlyCost:8000,categoryId:"sales"});});
 it("excepción futura no adelanta su vigencia; antes de categoría válida no inventa reserva",()=>{const l=ledger();l.rates=l.rates.map(r=>({...r,validFrom:"2026-12-01"}));expect(employeeCost(l,diego,day).hourlyCost).toBe(10000);expect(employeeCost(l,diego,"2026-12-01").hourlyCost).toBe(12500);expect(()=>employeeCost(l,diego,"2026-10-31")).toThrow(/tarifa/);});
 it("actualizar categoría conserva tarifa anterior y permite programar la nueva sin alterar horas capturadas",()=>{const l=saveStaffCategory(ledger(),{id:"sales",name:"Comercial",category:"admin",hourlyCost:9000,validFrom:"2026-12-01"},context);expect(categoryCostAt(l.staffCategories!.find(c=>c.id==="sales")!,day)).toBe(8000);expect(categoryCostAt(l.staffCategories!.find(c=>c.id==="sales")!,"2026-12-01")).toBe(9000);});
 it("empleado con múltiples categorías exige elección explícita",()=>{const l={...ledger(),personnel:ledger().personnel!.map(p=>p.employeeId==="juan"?{...p,categoryIds:["sales","craft"]}:p)};expect(()=>employeeCost(l,juan,day)).toThrow(/Elegí/);expect(employeeCost(l,juan,day,"sales").hourlyCost).toBe(8000);});
 it("UI permite configurar una segunda categoría productiva y vigencia",()=>{render(<StaffCategoriesSettings/>);fireEvent.change(screen.getByLabelText("Categoría"),{target:{value:"Oficial técnico"}});fireEvent.change(screen.getByLabelText("¿Corresponde a trabajo de operarios?"),{target:{value:"yes"}});fireEvent.change(screen.getByLabelText("Costo por hora"),{target:{value:"11000"}});fireEvent.click(screen.getByRole("button",{name:"Agregar categoría"}));expect(st().ledger.staffCategories!.at(-1)).toMatchObject({name:"Oficial técnico",category:"labor"});});
});
describe("Cotizador: categoría de rubro y partida no operaria única por proyecto",()=>{
 it("10 h × categoría 10.000 = 100.000; 5 h Comercial × 8.000 = 40.000 fuera de muebles",()=>{const c=calc();expect(c.errors).toEqual([]);expect(c.lines.find(l=>l.category==="labor")).toMatchObject({quantity:10,unitCost:10000,staffCategoryId:"craft",rateQuotedOn:day});const commercial=c.lines.find(l=>l.staffCategoryId==="sales")!;expect(commercial).toMatchObject({quantity:5,unitCost:8000,staffCategoryName:"Comercial"});expect(commercial.quotationItem).toBeUndefined();expect(commercial.rubro).toBeUndefined();expect(c.total).toBe(140000);expect(c.products[0].total).toBe(100000);expect(c.breakdown.labor.admin).toBe(40000);expect(c.breakdown.labor.safetyMargin).toBe(0);});
 it("horas-persona totales no se multiplican por operarios ni muebles",()=>{const s=quote();s.products[0].quantity="8";s.products[0].rubros[0].workers="2";s.products.push({...newProductRow("Silla"),rubros:[{...s.products[0].rubros[0],key:"other"}]});const c=calc(s);expect(c.total).toBe(240000);expect(c.lines.filter(l=>l.staffCategoryId==="sales")).toHaveLength(1);expect(c.lines.filter(l=>l.category==="labor").reduce((sum,l)=>sum+(l.quantity??0),0)).toBe(20);});
 it("múltiples categorías productivas no eligen primera ni promedio",()=>{const cats=[...categories,{id:"other",name:"Oficial",category:"labor" as const,hourlyCost:20000}],s=quote();expect(quoteActionBlocker(calc(s,cats),345865)).toMatch(/Elegí una categoría productiva/);s.products[0].rubros[0].staffCategoryId="other";expect(calc(s,cats).lines.find(l=>l.category==="labor")!.unitCost).toBe(20000);});
 it("categoría sin vigencia no toma 19.000 de Configuración",()=>{const c=calc(quote(),categories,"2026-10-31");expect(c.errors.join(" ")).toMatch(/tarifa vigente/);expect(quoteActionBlocker(c,345865)).toBeTruthy();});
 it.each(["hola","NaN","Infinity","-2","1000001"])("horas no operarias inválidas %s bloquean la cotización",value=>{const s=quote();s.staffHours![0].hours=value;expect(quoteActionBlocker(calc(s),345865)).toMatch(/horas numéricas/);});
 it.each(["hola","-3","Infinity"])("horas productivas inválidas %s no se aceptan como cero",value=>{const s=quote();s.products[0].rubros[0].hours=value;expect(quoteActionBlocker(calc(s),345865)).toMatch(/horas numéricas/);});
 it("coma decimal y cero son válidos; categoría repetida se rechaza",()=>{const s=quote();s.staffHours![0].hours="1,5";expect(calc(s).total).toBe(112000);s.staffHours![0].hours="0";expect(calc(s).total).toBe(100000);s.staffHours!.push({categoryId:"sales",hours:"1"});expect(quoteActionBlocker(calc(s),345865)).toMatch(/una sola vez/);});
 it("conversión y aprobación conservan nombre, cantidad y snapshot de tarifa sin duplicaciones",()=>{const s=quote(),c=calc(s);const p=createProject({code:"OT-fixture-new",name:"Cotización nueva",client:"Ficticio",projectType:"Local comercial",startDate:day,dueDate:"2026-12-05",description:"",owner:"Gestora ficticia",salesPrice:345865,budgetLines:c.lines,items:productInputs(s)},context);const approved=changeStatus(p,"approved",context);expect(approved.baseline?.budgetTotal).toBe(140000);expect(approved.baseline?.items?.[0].name).toBe("Mesa");expect(approved.baseline?.lines.filter(l=>l.staffCategoryId==="sales")).toHaveLength(1);expect(approved.baseline?.lines.find(l=>l.staffCategoryId==="craft")).toMatchObject({unitCost:10000,rateQuotedOn:day});expect(oldQuote().baseline!.budgetTotal).toBe(247293);});
 it("UI separa horas de proyecto, etiqueta nombres y permite editar mueble y descargar",()=>{mode("administracion");render(<QuotePage/>);expect(screen.getByLabelText("Nombre del mueble 1")).toBeInTheDocument();expect(screen.getByText("Horas de personal no operario del proyecto")).toBeInTheDocument();expect(screen.getByLabelText("Agregar categoría no operaria al proyecto")).toBeInTheDocument();expect(screen.getByRole("button",{name:"Descargar cotización"})).toBeDisabled();expect(screen.queryByText("Trabajo no operativo")).not.toBeInTheDocument();});
});
function recordRealHours(){mode("operario","diego");ok(st().executeWorkLocal({requestId:"real-1",operatorId:"diego",projectId:"p",itemId:"i",rubro:"carpinteria_madera",date:day,hours:1}));mode("administracion","juan");ok(st().recordLedger(["administracion"],(l,c)=>{const next=registerInternalHours(l,{employeeId:"juan",projectId:"p",date:day,hours:10,hourlyCost:employeeCost(l,juan,day,"sales").hourlyCost,task:"Gestión comercial"},c);return {...next,internalHours:next.internalHours.map(h=>({...h,categoryId:"sales",categoryName:"Comercial",costCategory:"admin" as const}))};}));return st().projects[0];}
describe("Horas reales y proyección económica por la misma fuente",()=>{
 it("una hora Diego12.500 + diez Juan80.000 = 92.500; proyección287.293 y margen16,9 sin cambiar presupuesto247.293",()=>{const before=JSON.stringify(st().projects[0].baseline),p=recordRealHours(),shared=economicView(p,st().ledger,day);expect(profitView(p,st().ledger,day).toDate.cost).toBe(92500);expect(shared.econ.categories.find(c=>c.category==="admin")).toMatchObject({budget:40000,actual:80000,projected:80000});expect(shared.econ.projectedFinalCost).toBe(287293);expect(shared.econ.projectedProfit).toBe(58572);expect(shared.econ.projectedMargin).toBeCloseTo(16.93493,3);expect(JSON.stringify(p.baseline)).toBe(before);expect(shared.econ.categories.reduce((sum,c)=>sum+c.actual,0)).toBe(shared.result.toDate.cost);});
 it("costos y registros comerciales llegan al desglose y Horas sin convertirse en producción",()=>{const p=recordRealHours();mode("gerencia");const e=economicView(p,st().ledger,day).econ;render(<DeviationSection project={p} econ={e} settings={DEFAULT_SETTINGS} completed={false}/>);expect(screen.getAllByText("Comercial").length).toBeGreaterThan(0);cleanup();render(<HoursTab project={p}/>);expect(screen.getByText("Horas no operarias del proyecto por categoría")).toBeInTheDocument();const row=screen.getByText("Comercial").closest("tr")!;expect(row).toHaveTextContent("10 h");expect(row).toHaveTextContent("80.000");expect(p.actualEntries.reduce((sum,e)=>sum+(e.labor?.hours??0),0)).toBe(1);expect(costRows([p],st().ledger).find(r=>r.key==="admin")!.actual).toBe(80000);});
 it("corte anterior excluye trabajo futuro en todas las fuentes compartidas",()=>{const p=recordRealHours(),e=economicView(p,st().ledger,"2026-11-04");expect(e.result.toDate.cost).toBe(0);expect(e.econ.actualCostToDate).toBe(0);expect(e.econ.categories.reduce((sum,c)=>sum+c.actual,0)).toBe(0);expect(staffCostRecords(p.id,ledgerAtDate(st().ledger,"2026-11-04"))).toEqual([]);});
 it("modificar tarifas no revaloriza las horas existentes",()=>{const p=recordRealHours(),before=JSON.stringify(p.baseline);mode("gerencia");ok(st().recordLedger(["gerencia"],l=>saveStaffCategory(l,{id:"sales",name:"Comercial",category:"admin",hourlyCost:20000,validFrom:day},context)));expect(profitView(p,st().ledger,day).toDate.cost).toBe(92500);expect(JSON.stringify(st().projects[0].baseline)).toBe(before);});
 it("financiación real registrada y devengada no se suma otra vez al presupuesto completo",()=>{const p=recordRealHours();p.actualEntries=[...p.actualEntries,{id:"finance",projectId:p.id,type:"other",category:"financial",description:"Costo financiero real",date:day,amount:20000,createdBy:"G",createdAt:now}];const e=economicView(p,st().ledger,day);expect(e.financialCost).toBe(20000);expect(e.econ.categories.find(c=>c.category==="financial")).toMatchObject({actual:20000,projected:20000});expect(e.econ.projectedFinalCost).toBe(290000);expect(e.result.toDate.cost).toBe(112500);
 const productiveOnly={...p,actualEntries:p.actualEntries.filter(entry=>entry.id!=="finance")},accrued=economicView(productiveOnly,{...st().ledger,financialMonthlyRatePct:2},"2026-11-20");expect(accrued.financialCost).toBe(3458.65);expect(accrued.result.toDate.cost).toBe(95958.65);expect(accrued.econ.projectedFinalCost).toBe(287293);});
 it("registro interno general conserva dinero distribuido sin multiplicar horas productivas",()=>{const l={...ledger(),internalHours:[{id:"general",employeeId:"juan",date:day,hours:2,hourlyCost:8000,categoryId:"sales",task:"General",createdAt:now,allocations:[{projectId:"p",amount:16000}]}]};const rows=staffCostRecords("p",l);expect(rows[0]).toMatchObject({hours:null,amount:16000,allocated:true});expect(actualByCategory(oldQuote(),l).admin).toBe(16000);expect(laborCostDetails(oldQuote(),l).find(d=>d.sources.some(s=>s.id==="general"))?.actualHours).toBe(0);});
 it("roles no Gerencia no cambian categorías ni tarifas aunque se incluyan en el allowlist",()=>{for(const session of ["administracion","compras","jefe_planta","operario"] as const){mode(session);const before=structuredClone(st().ledger);expect(st().recordLedger([session],l=>saveStaffCategory(l,{name:"Intrusa",category:"labor",hourlyCost:1,validFrom:day},context)).ok).toBe(false);expect(st().ledger).toEqual(before);}});
});
describe("Planificación y acciones de horas",()=>{
 it("mueble único se precarga; sobreasignación exige motivo y no crea horas reales",()=>{mode("jefe_planta");render(<AssignmentDialog draft={{projectId:"p",date:day}} onClose={vi.fn()}/>);expect(screen.getByLabelText("Mueble (opcional)")).toHaveValue("i");const input={projectId:"p",operatorId:"diego",itemId:"i",rubro:"carpinteria_madera" as const,date:day,plannedHours:10};const before=structuredClone(st().assignments);expect(st().saveAssignment(input).ok).toBe(false);expect(st().assignments).toEqual(before);ok(st().saveAssignment({...input,overloadReason:"Horas extra acordadas para la entrega"}));expect(st().assignments[0].overloadReason).toBeTruthy();expect(st().projects[0].actualEntries).toEqual([]);});
 it("varios muebles no seleccionan arbitrariamente uno",()=>{useAppStore.setState({projects:[{...oldQuote(),items:[item,{...item,id:"i2",name:"Segundo"}]}]});mode("jefe_planta");render(<AssignmentDialog draft={{projectId:"p",date:day}} onClose={vi.fn()}/>);expect(screen.getByLabelText("Mueble (opcional)")).toHaveValue("");});
 it("Administración registra sus horas por proyecto sin selector de mueble y con acción principal",()=>{mode("administracion","juan");render(<AdminDashboard/>);const button=screen.getByRole("button",{name:"Registrar mis horas"});expect(button.className).not.toContain("h-8");fireEvent.click(button);expect(screen.queryByLabelText("Mueble (opcional)")).not.toBeInTheDocument();expect(screen.getByLabelText("Categoría de trabajo")).toBeInTheDocument();});
});
describe("PDF comercial: lista explícita sin filtraciones",()=>{
 it("exporta nombres, cantidades y precio aprobado; no costos, tarifas, IDs, márgenes ni datos ocultos",()=>{const p=oldQuote();p.items=[{...item,name:"Nombre operativo cambiado"}];p.description="Descripción comercial";const publicQuote=commercialQuoteOf(p);expect(publicQuote.items[0].name).toBe("Mueble 1");const pdf=Buffer.from(commercialQuotePdf(publicQuote)).toString("latin1");expect(pdf.startsWith("%PDF-1.4")).toBe(true);expect(pdf).toContain("Mueble 1");expect(pdf).toContain("345.865");for(const secret of ["247.293","19.000","8.000","12.500","craft","sales","old-labor","margen","rentabilidad","unitCost","/EmbeddedFiles","/Metadata"])expect(pdf).not.toContain(secret);expect(pdf).not.toContain("Nombre operativo cambiado");});
 it("escapa texto y pagina documentos largos sin adjuntar el estado interno",()=>{const bytes=commercialQuotePdf({title:"Mesa (especial) \\ Cliente",price:100,items:Array.from({length:110},(_,i)=>({name:`Mueble ${i}`,quantity:1}))});const text=Buffer.from(bytes).toString("latin1");expect(text).toContain("\\(especial\\)");expect(Number(/\/Count (\d+)/.exec(text)![1])).toBeGreaterThan(1);expect(text).toContain("Mueble 109");const xref=Number(/startxref\n(\d+)/.exec(text)![1]);expect(text.slice(xref,xref+4)).toBe("xref");});
 it("sin precio válido no se genera un documento que aparente una oferta",()=>{expect(()=>commercialQuotePdf({title:"Sin precio",price:NaN,items:[]})).toThrow(/precio/);});
 it("workspace aprobado ofrece la descarga sin permitir editar la referencia congelada",()=>{render(<QuoteWorkspace readOnly project={oldQuote()}/>);expect(screen.getByRole("button",{name:"Descargar cotización"})).toBeInTheDocument();expect(screen.queryByRole("textbox")).not.toBeInTheDocument();});
});

it("clasificación de horas no operarias no se puede falsificar desde el payload",()=>{mode("administracion","juan");const before=structuredClone(st().ledger);const r=st().recordLedger(["administracion"],(l,c)=>{const next=registerInternalHours(l,{employeeId:"juan",projectId:"p",date:day,hours:1,hourlyCost:8000,task:"Comercial"},c);return {...next,internalHours:next.internalHours.map(h=>({...h,categoryId:"sales",categoryName:"Comercial",costCategory:"labor" as const}))};});expect(r.ok).toBe(false);expect(st().ledger).toEqual(before);});
it("un cerrado con horas históricas sin tarifa continúa parcial, sin inventar costo cero validado",()=>{const p={...oldQuote(),isClosed:true,status:"completed" as const,closedAt:day};const l={...ledger(),closures:[{projectId:"p",date:day,by:"G",pendingCosts:[]}],internalHours:[{id:"unknown-rate",employeeId:"juan",projectId:"p",date:day,hours:2,task:"Histórico sin tarifa",createdAt:now}]};expect(profitView(p,l,day)).toMatchObject({final:null,toDate:{partial:true}});expect(staffCostRecords(p.id,l)[0].amount).toBeNull();});
it("diccionario explica sustitución, tarifas y clasificación sin confundir plan con real",async()=>{const {INDICATORS}=await import("@/lib/indicators");expect(INDICATORS.find(i=>i.id==="projected_cost")!.formula).toMatch(/no se suman completas/);expect(INDICATORS.find(i=>i.id==="quote_category_rates")!.formula).toMatch(/categoría productiva seleccionada/);expect(INDICATORS.find(i=>i.id==="non_productive_hours")!.limits).toMatch(/No atribuye a mueble/);});
it("la hora de otro tipo de operario sustituye la partida del mueble trabajado, sin consumir horas de otro mueble",()=>{
 const p=project({items:[item,{...item,id:"other-item",name:"Silla"}],budgetLines:[line("labor",10,10000,{unit:"h",staffCategoryId:"craft",staffCategoryName:"Operario",rubro:"carpinteria_madera",quotationItemId:"i"}),line("labor",10,20000,{unit:"h",staffCategoryId:"special",staffCategoryName:"Especialista",rubro:"carpinteria_madera",quotationItemId:"other-item"})],actualEntries:[{id:"work",projectId:"p",operatorId:"diego",itemId:"i",categoryId:"special",rubro:"carpinteria_madera",date:day,type:"labor",category:"labor",amount:20000,labor:{hours:1,hourlyCost:20000,role:"Especialista"},description:"Trabajo en Mesa",createdBy:"D",createdAt:now}]});
 const rows=laborCostDetails(p,ledger());expect(rows.find(r=>r.categoryId==="craft")).toMatchObject({actualHours:1,remaining:90000,actual:20000,projected:110000});expect(rows.find(r=>r.categoryId==="special")).toMatchObject({actualHours:0,remaining:200000,projected:200000});
});
it("PDF toma plazo aprobado y solo condiciones comerciales existentes",async()=>{const {quotedCommercialConditions}=await import("@/lib/commercial-quote");const p=oldQuote();p.dueDate="2027-01-01";const q=commercialQuoteOf(p,{projectId:"p",daysAfterDelivery:15,schedule:[]});expect(q.deadline).toContain("2026-12-05");expect(q.conditions).toBe("Condiciones de cobro vigentes registradas: Pago a 15 días de la entrega");expect(quotedCommercialConditions({seniaPct:"20",installments:"2",daysAfterDelivery:"30"})).toBe("Anticipo: 20%; Cuotas: 2; Pago a 30 días después de la entrega");expect(quotedCommercialConditions({seniaPct:"",installments:"",daysAfterDelivery:""})).toBeUndefined();});

it("sin categoría válida no genera una línea productiva a tarifa cero y la UI no presenta totales falsos",()=>{const c=calc(quote(),[]);expect(c.lines.some(l=>l.category==="labor")).toBe(false);useAppStore.setState({ledger:{...ledger(),staffCategories:[]}});render(<QuoteWorkspace state={quote()} onState={vi.fn()} result={c} projectType={{value:""}} salesPrice={345865} onSalesPrice={vi.fn()} actionLabel="Crear proyecto" onAction={vi.fn()}/>);expect(screen.getByText("Cotización pendiente de validar")).toBeInTheDocument();expect(screen.getByRole("button",{name:"Crear proyecto"})).toBeDisabled();});
it("análisis de atraso usa la misma tarifa productiva seleccionada; con tarifas distintas no inventa promedio",()=>{const s=quote();const c=calc(s);expect(c.delay).not.toBeNull();s.products.push({...newProductRow("Segundo"),rubros:[{...s.products[0].rubros[0],staffCategoryId:"other",key:"other"}]});s.products[0].rubros[0].staffCategoryId="craft";const multi=calc(s,[...categories,{id:"other",name:"Oficial",category:"labor",hourlyCost:20000}]);expect(multi.errors).toEqual([]);expect(multi.delay).toBeNull();render(<QuoteWorkspace state={s} onState={vi.fn()} result={multi} projectType={{value:""}} salesPrice={345865} onSalesPrice={vi.fn()} actionLabel="Crear" onAction={vi.fn()}/>);expect(screen.getByText(/hace falta definir qué equipo seguirá trabajando/)).toBeInTheDocument();});
it("guía de nueva cotización: base150.000, real92.500 y proyección192.500, distinta del histórico OT1060",()=>{
 const s=quote();s.financialPct="5";const c=computeCalculator(s,"",{projects:[],rates:DEFAULT_HOUR_RATES,overtimeMultiplier:1.5,hoursPerDay:8,salesPrice:200000,isDemo:false,staffCategories:categories,quoteDate:day});
 expect(c.total).toBe(150000);
 const fresh=createProject({code:"QA-codigo-ficticio",name:"Tarifas QA",client:"Ficticio",owner:"A",projectType:"Local comercial",startDate:day,dueDate:"2026-12-05",description:"",salesPrice:200000,budgetLines:c.lines,items:productInputs(s)},context),approved=changeStatus(fresh,"approved",context),real=recordRealHours();
 const p={...approved,status:"production" as const,actualEntries:real.actualEntries.map(e=>({...e,projectId:approved.id,itemId:approved.items[0].id}))},l={...st().ledger,internalHours:st().ledger.internalHours.map(h=>({...h,projectId:approved.id}))};
 const e=economicView(p,l,day);expect(e.result.toDate.cost).toBe(92500);expect(e.econ.projectedFinalCost).toBe(192500);expect(e.econ.projectedProfit).toBe(7500);expect(e.econ.projectedMargin).toBe(3.75);expect(p.baseline!.budgetTotal).toBe(150000);
});
it("un presupuesto histórico global sin horas ni categoría identificada conserva el piso max sin inventar distribución",()=>{
 const p=project({budgetLines:[line("admin",null,40000)],actualEntries:[]}),l={...ledger(),internalHours:[{id:"legacy-work",employeeId:"juan",projectId:"p",categoryId:"sales",categoryName:"Comercial",costCategory:"admin" as const,date:day,hours:10,hourlyCost:8000,task:"Trabajo comercial",createdAt:now}]};const rows=laborCostDetails(p,l);expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({budget:40000,actual:80000,estimatedHours:0,projected:80000,categoryId:undefined});expect(economicView(p,l,day).econ.projectedFinalCost).toBe(80000);expect(p.budgetLines[0]).toMatchObject({quantity:null,total:40000});
 const labor=project({budgetLines:[line("labor",null,40000)],actualEntries:[{id:"old-global-work",projectId:"p",operatorId:"diego",rubro:"carpinteria_madera",date:day,type:"labor",category:"labor",amount:80000,labor:{hours:8,hourlyCost:10000,role:"Operario"},description:"Trabajo histórico",createdBy:"D",createdAt:now}]});expect(projectEconomics(labor).projectedFinalCost).toBe(80000);
});

it("al editar muestra la vigencia guardada y deja vacía una fecha desconocida", () => {
  render(<StaffCategoriesSettings />);
  fireEvent.click(screen.getByText("Editar categoría Operario"));
  expect(screen.getByLabelText("Vigente desde")).toHaveValue("2026-11-01");
  fireEvent.click(screen.getByText("Editar categoría Comercial"));
  expect(screen.getByLabelText("Vigente desde")).toHaveValue("");
});

it("guarda dos intervenciones a la tarifa de aprobación y conserva el presupuesto original", async () => {
  const { ProjectExpansionForm } = await import("@/components/projects/project-expansion-form");
  const { projectInterventions } = await import("@/lib/project-expansion");
  const p = oldQuote();
  p.status = "approved";
  p.baseline!.capturedAt = "2026-09-01T15:00:00Z";
  const frozen = structuredClone(p.baseline);
  const l = ledger();
  l.staffCategories![0].rates!.push({ validFrom: "2026-09-07", hourlyCost: 20500, by: "G", at: now });
  useAppStore.setState({ projects: [p], ledger: l });
  mode("administracion", "juan");
  const { container } = render(<ProjectExpansionForm project={p} />);
  const change = (el: Element, value: string) => fireEvent.change(el, {target: {value}});
  change(screen.getByLabelText("Referencia de la aprobación"), "PR-01");
  change(screen.getByLabelText("Motivo del adicional"), "Ajustes");
  change(screen.getByLabelText("Importe adicional sin IVA"), "50000");
  const date = screen.getByLabelText("Fecha de aprobación");
  for (const i of [0,1]) {
    fireEvent.click(screen.getByText("Agregar intervención"));
    change(screen.getAllByLabelText("Intervención")[i], "Trabajo " + i);
    change(container.querySelectorAll('input[id^="pr-h-"]')[i], "1");
  }
  change(date, "2026-09-06");
  expect(container.textContent).toContain("Costo presupuestado del adicional pendiente");
  fireEvent.submit(container.querySelector("form")!);
  expect(projectInterventions(st().ledger,p.id)).toHaveLength(0);
  change(date, "2026-09-07");
  expect(container.textContent).toContain("41.000");
  expect(container.querySelector("select option[value=craft]")?.textContent).toContain("20.500");
  fireEvent.submit(container.querySelector("form")!);
  const works = projectInterventions(st().ledger,p.id);
  expect(works, container.querySelector('[role=alert]')?.textContent ?? "").toHaveLength(2);
  for (const work of works) expect(work.lines).toMatchObject([{quantity:1,unitCost:20500,rateQuotedOn:"2026-09-07",rateValidFrom:"2026-09-07"}]);
  expect(st().projects[0].baseline).toEqual(frozen);
});

it("usa la fecha elegida en el cotizador para horas productivas y no operarias", () => {
  const state = quote();
  state.quoteDate = "2026-11-01";
  const l = saveStaffCategory(ledger(), {id:"craft",name:"Operario",category:"labor",hourlyCost:12000,validFrom:day}, context);
  const updated = saveStaffCategory(l, {id:"sales",name:"Comercial",category:"admin",hourlyCost:9000,validFrom:day}, context);
  const result = computeCalculator(state, "", {
    projects: [], rates: [], hoursPerDay: 8, overtimeMultiplier: 1.5,
    salesPrice: 200000, isDemo: false, staffCategories: updated.staffCategories,
  });
  expect(result.errors).toEqual([]);
  expect(result.lines.filter(line => line.staffCategoryId)).toMatchObject([
    {staffCategoryId:"craft", unitCost:10000, rateQuotedOn:state.quoteDate},
    {staffCategoryId:"sales", unitCost:8000, rateQuotedOn:state.quoteDate},
  ]);
});

it("recupera el borrador histórico por persona y proyecto y lo elimina al confirmar", async () => {
  const { ProjectExpansionForm } = await import("@/components/projects/project-expansion-form");
  const { approveExpansion } = await import("@/lib/project-expansion");
  vi.setSystemTime("2026-12-15T15:00:00Z");
  const p = oldQuote();
  p.status = "approved";
  p.baseline!.capturedAt = "2026-12-01T15:00:00Z";
  const baseline = structuredClone(p.baseline);
  const l = ledger();
  l.staffCategories![0].rates!.push({ validFrom:"2026-09-01", hourlyCost:20500, by:"G", at:now });
  useAppStore.setState({projects:[p], ledger:l});
  mode("administracion", "juan");
  const ctx = {actor:"Administración", now:"2026-12-15T15:00:00.000Z"};
  const input = {reference:"PR-09", reason:"Reparaciones de 11 mesas", approvedOn:"2026-09-07", commercialAmount:19828000, addedUnits:{i:3}, interventions:[]};
  expect(() => approveExpansion(p,l,input,ctx)).toThrow(/fecha documentada/);
  for (const originalApprovedOn of ["2026-09-08","2026-02-30"]) {
    expect(() => approveExpansion(p,l,{...input,originalApprovedOn},ctx)).toThrow(/aprobación original/);
  }
  expect(() => approveExpansion(p,l,{...input,approvedOn:"2026-12-16"},ctx)).toThrow(/futura/);
  const view = render(<ProjectExpansionForm project={p} />);
  const fill = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), {target:{value}});
  fill("Referencia de la aprobación", input.reference);
  fill("Fecha de aprobación", input.approvedOn);
  fill(/Fecha documentada/, "2026-08-31");
  fill("Importe adicional sin IVA", "19828000");
  fill("Motivo del adicional", input.reason);
  fill("Mueble 1", "3");
  fireEvent.click(screen.getByText("Agregar intervención"));
  fill("Intervención","Ajuste");
  fireEvent.change(view.container.querySelector('input[id^="pr-h-"]')!,{target:{value:"1"}});
  view.rerender(<ProjectExpansionForm project={{...p,id:"otro"}} />);
  expect(screen.getByLabelText("Referencia de la aprobación")).toHaveValue("");
  view.unmount();
  mode("administracion", "otro");
  const other = render(<ProjectExpansionForm project={p} />);
  expect(screen.getByLabelText("Referencia de la aprobación")).toHaveValue("");
  other.unmount();
  mode("administracion", "juan");
  const restored = render(<ProjectExpansionForm project={p} />);
  expect(screen.getByLabelText("Intervención")).toHaveValue("Ajuste");
  expect(screen.getByLabelText(/Fecha documentada/)).toHaveValue("2026-08-31");
  const { DEMO_DATA_KEY, readDemo, createDemoScenario, parseDemoScenario } = await import("@/store/demo-local");
  const original = Storage.prototype.setItem;
  const fail = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function(this: Storage, key, value) {
    if (key === DEMO_DATA_KEY) throw new Error("Sin espacio");
    original.call(this, key, value);
  });
  const submit = () => fireEvent.submit(restored.container.querySelector("form")!);
  const materialCost = restored.container.querySelector('input[id^="m-cost-"]')!;
  fireEvent.change(materialCost,{target:{value:"100"}});
  submit();
  expect(screen.getByRole("alert")).toHaveTextContent("materiales incompletos");
  fireEvent.change(materialCost,{target:{value:""}});
  submit();
  expect(screen.getByRole("alert")).toHaveTextContent("almacenamiento local");
  expect(screen.queryByText(/Ampliación registrada/)).toBeNull();
  expect(st().ledger.contractRevisions).toHaveLength(0);
  expect(st().projects[0]).toEqual(p);
  expect(screen.getByLabelText("Intervención")).toHaveValue("Ajuste");
  fail.mockImplementation(function(this: Storage, key, value) {
    if (key !== DEMO_DATA_KEY) original.call(this, key, value);
  });
  submit();
  expect(screen.getByRole("alert")).toHaveTextContent("verificar el guardado");
  expect(st().ledger.contractRevisions).toHaveLength(0);
  fail.mockRestore();
  submit();
  expect(screen.getByText(/Ampliación registrada con 1 intervención/)).toHaveTextContent("20.500");
  const snapshot = parseDemoScenario(JSON.stringify(createDemoScenario(readDemo()!)))!.data;
  const restoredProject = (snapshot.projects as Project[])[0];
  const restoredLedger = snapshot.ledger as Ledger;
  expect(restoredProject.baseline).toEqual(baseline);
  expect(restoredLedger.contractRevisions).toHaveLength(1);
  const [work] = restoredLedger.contractRevisions[0].expansion!.interventions;
  expect(restoredProject.budgetLines.filter(line => line.interventionId === work.id)).toEqual(work.lines);
  expect(work.lines).toMatchObject([{total:20500,quotationItemId:"i",rateQuotedOn:input.approvedOn}]);
  const before = economicView(p,l,"2026-12-15").econ;
  const after = economicView(restoredProject,restoredLedger,"2026-12-15").econ;
  expect(after.projectedFinalCost).toBeCloseTo(before.projectedFinalCost + 20500,2);
  expect(after.projectedProfit).toBeCloseTo(before.projectedProfit! + 19828000 - 20500,2);
  expect(after.actualCostToDate).toBe(before.actualCostToDate);
  const revision = st().ledger.contractRevisions.at(-1)!;
  expect(revision).toMatchObject({at:ctx.now, next:p.baseline!.salesPrice+19828000, expansion:{
    approvedOn:input.approvedOn, originalApprovedOn:"2026-08-31", addedUnits:{i:3},
    interventions:[{lines:[{unitCost:20500}]}],
  }});
  expect(st().projects[0].baseline).toEqual(baseline);
  expect(() => approveExpansion(st().projects[0],st().ledger,{...input,reference:"PR-10",approvedOn:"2026-08-30"},ctx)).toThrow(/aprobación original/);
  restored.unmount();
  render(<ProjectExpansionForm project={st().projects[0]} />);
  expect(screen.getByLabelText("Referencia de la aprobación")).toHaveValue("");
  expect(screen.queryByLabelText("Intervención")).toBeNull();
});

describe("Planta vincula el trabajo cotizado sin cambiar la tarifa personal", () => {
  const rubro = "carpinteria_madera" as const;
  const plan = {projectId:"p",itemId:"i",operatorId:"diego",date:day,rubro,plannedHours:1};
  const work = {...plan,requestId:"hora",hours:1};
  beforeEach(() => {
    const p = oldQuote();
    p.budgetLines = [
      line("labor",2,20500,{unit:"h",rubro,quotationItemId:"i",staffCategoryId:"jr",staffCategoryName:"Planta Junior"}),
      line("labor",2,23000,{unit:"h",rubro,quotationItemId:"i",staffCategoryId:"sr",staffCategoryName:"Planta Senior"}),
    ];
    p.baseline!.lines = structuredClone(p.budgetLines);
    p.baseline!.budgetTotal = 87000;
    useAppStore.setState({projects:[p],assignments:[]});
    mode("jefe_planta");
  });
  const labor = () => economicView(st().projects[0],st().ledger,day).econ.categories.find(c => c.category==="labor");
  it.each([["jr",79000],["sr",76500],[null,99500]] as const)("asignación %s conserva el costo de Diego y descuenta solo lo ejecutado", (budgetCategoryId,projected) => {
    const baseline = structuredClone(st().projects[0].baseline);
    const [assignmentId] = ok(st().saveAssignmentsBatch("plan",[{...plan,budgetCategoryId}]));
    expect(labor()).toMatchObject({budget:87000,actual:0,projected:87000});
    mode("operario","diego");
    ok(st().executeWorkLocal({...work,assignmentId}));
    expect(st().projects[0].actualEntries).toMatchObject([{categoryId:"craft",budgetCategoryId,amount:12500}]);
    expect(labor()).toMatchObject({actual:12500,projected});
    expect(st().projects[0].baseline).toEqual(baseline);
  });
  it("una categoría única se conserva al reintentar y el exceso no consume otra intervención", () => {
    const p = st().projects[0];
    const junior = p.budgetLines[0];
    const extra = {...junior,id:"otra",interventionId:"reparacion",unitCost:23000,total:46000};
    useAppStore.setState({projects:[{...p,budgetLines:[junior,extra]}]});
    const [assignmentId] = ok(st().saveAssignmentsBatch("unica",[plan]));
    expect(ok(st().saveAssignmentsBatch("unica",[plan]))).toEqual([assignmentId]);
    expect(st().assignments[0].budgetCategoryId).toBe("jr");
    mode("operario","diego");
    ok(st().executeWorkLocal({...work,assignmentId,hours:3}));
    ok(st().executeWorkLocal({...work,assignmentId,hours:3}));
    expect(labor()).toMatchObject({actual:37500,projected:83500});
  });
  it("exige elegir en Planta y permite vincular una hora anterior con historial", async () => {
    const {ExecutionReviews} = await import("@/components/plant/execution-review");
    expect(st().saveAssignment(plan).ok).toBe(false);
    expect(st().saveAssignmentsBatch("invalido",[{...plan,budgetCategoryId:"craft"}]).ok).toBe(false);
    const dialog = render(<AssignmentDialog draft={plan} onClose={()=>{}} />);
    expect(screen.getByLabelText("Categoría presupuestada")).toHaveValue("");
    dialog.unmount();
    mode("operario","diego");
    ok(st().executeWorkLocal(work));
    expect(laborCostDetails(st().projects[0],st().ledger).find(r=>r.actualHours)?.name).toMatch(/pendiente de vincular/);
    mode("jefe_planta");
    const id = ok(st().saveAssignment({...plan,budgetCategoryId:"jr"}));
    render(<ExecutionReviews />);
    fireEvent.change(screen.getByLabelText("Asignación del mismo día"),{target:{value:id}});
    fireEvent.change(screen.getByLabelText("Motivo del vínculo"),{target:{value:"Plan verificado"}});
    fireEvent.click(screen.getByText("Vincular horas con historial"));
    expect(st().projects[0].actualEntries).toMatchObject([{amount:12500,corrections:[{reason:"Plan verificado",next:{budgetCategoryId:"jr"}}]}]);
    expect(labor()).toMatchObject({actual:12500,projected:79000});
  });
});


it("avisa si el borrador no puede recuperarse y conserva su contenido", async () => {
  const { ProjectExpansionForm } = await import("@/components/projects/project-expansion-form");
  mode("administracion","juan");
  const p = oldQuote();
  const key = JSON.stringify(["blerp-expansion-v1","juan",p.id,p.baseline!.capturedAt]);
  const raw = JSON.stringify({works:[{itemId:"i",quote:{name:"Borrador incompleto"}}]});
  sessionStorage.setItem(key,raw);
  render(<ProjectExpansionForm project={p} />);
  expect(screen.getByRole("alert")).toHaveTextContent("No se pudo recuperar el borrador");
  expect(sessionStorage.getItem(key)).toBe(raw);
  fireEvent.click(screen.getByText(/Descartar borrador incompatible/));
  expect(sessionStorage.getItem(key)).toBeNull();
});
