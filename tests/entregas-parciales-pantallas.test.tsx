// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FinancePage } from "@/components/admin/finance-page";
import { PlantProjectsPage } from "@/components/plant/plant-projects";
import { ProjectExpansionForm } from "@/components/projects/project-expansion-form";
import { changeStatus } from "@/lib/project-operations";
import { LedgerBillingTab } from "@/components/projects/ledger-billing";
import { handoverOf } from "@/lib/ledger";
import { buildQaFiveProjects, QA_SAVED_AT } from "@/lib/demo/qa-five-projects";
import { useAppStore } from "@/store/use-app-store";
import { project } from "./helpers";

vi.mock("next/navigation", () => ({
  usePathname: () => "/administracion/facturacion",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
});

it("Planta registra entregas y Administración consulta el mismo proyecto sin facturas ficticias", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(QA_SAVED_AT);
  const { data } = buildQaFiveProjects();
  const template = data.projects.find((p) => p.items.length > 0)!.items[0];
  const item = { ...template, name: "Mesas", quantity: 11, completedUnits: 5 };
  const p = project({ items: [item] });
  const state = () => useAppStore.getState();
  useAppStore.setState({
    ...data,
    projects: [p],
    demoLocal: true,
    isDemo: true,
    role: "owner",
    organizationId: null,
    currentMode: "jefe_planta",
    actingOperatorId: "qa-jefe_planta",
  });
  const view = render(<PlantProjectsPage />);
  const record = (quantity: number, available: number, date: string) => {
    fireEvent.change(screen.getByRole("spinbutton", { name: `Mesas · ${available} disponibles` }), { target: { value: quantity } });
    fireEvent.change(screen.getByLabelText("Fecha de entrega"), { target: { value: date } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar entrega al cliente" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  };
  record(5, 5, "2026-10-08");
  expect(screen.getByText(/5 × Mesas/)).toBeInTheDocument();
  expect(handoverOf(state().ledger, p)).toBeNull();

  expect(state().setCompletedUnits(p.id, item.id, 4).ok).toBe(false);
  act(() => { expect(state().setCompletedUnits(p.id, item.id, 11).ok).toBe(true); });
  const finished = state().projects[0];
  record(6, 6, "2026-11-01");
  expect(screen.getByText(/6 × Mesas/)).toBeInTheDocument();
  expect(handoverOf(state().ledger, finished)?.date).toBe("2026-11-01");

  view.unmount();
  useAppStore.setState({ currentMode: "administracion", actingOperatorId: "qa-administracion" });
  const unauthorized = state().recordLedger(["administracion"], (ledger) => ({
    ...ledger,
    handovers: ledger.handovers.filter((row) => row.projectId !== p.id),
  }));
  expect(unauthorized.ok).toBe(false);
  expect(handoverOf(state().ledger, finished)).not.toBeNull();
  const billing = render(<LedgerBillingTab project={finished} />);
  const history = within(screen.getByRole("list", { name: "Historial de entregas" }));
  expect(history.getByText(/5 unidades/)).toBeInTheDocument();
  expect(history.getByText(/6 unidades/)).toBeInTheDocument();
  expect(screen.getByLabelText("Entrega facturada")).toBeInTheDocument();
  expect(state().ledger.salesInvoices.filter((invoice) => invoice.projectId === p.id)).toEqual([]);
  billing.unmount();
  render(<FinancePage />);
  expect(screen.getByRole("heading", { name: "Facturación y pagos" })).toBeInTheDocument();
});


it("Administración agrega unidades desde la ficha con referencia e importe incremental", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(QA_SAVED_AT);
  const { data } = buildQaFiveProjects();
  const template = data.projects.find((p) => p.items.length > 0)!.items[0];
  const item = { ...template, name: "Lote ficticio", quantity: 8, completedUnits: 0 };
  const initial = changeStatus(project({ items: [item], status: "quotation", salesPrice: 1000 }), "approved", {
    actor: "Administración ficticia", now: "2026-10-01T15:00:00Z",
  });
  useAppStore.setState({ ...data, projects: [initial], role: "owner", currentMode: "administracion", actingOperatorId: "qa-administracion", demoLocal: true, isDemo: true });
  render(<ProjectExpansionForm project={initial} />);
  fireEvent.click(screen.getByText("Registrar ampliación aprobada"));
  fireEvent.change(screen.getByLabelText("Referencia de la aprobación"), { target: { value: "SIM-AMPLIACIÓN" } });
  fireEvent.change(screen.getByLabelText("Importe adicional sin IVA"), { target: { value: "250" } });
  fireEvent.change(screen.getByLabelText("Motivo del adicional"), { target: { value: "Unidades incorporadas" } });
  fireEvent.change(screen.getByLabelText("Lote ficticio"), { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar ampliación aprobada" }));
  expect(screen.getByRole("alert")).toHaveTextContent("confirmá");
  expect(useAppStore.getState().projects[0].items[0].quantity).toBe(8);
  fireEvent.click(screen.getByLabelText(/Confirmo que solo se incorporan unidades/));
  fireEvent.click(screen.getByRole("button", { name: "Guardar ampliación aprobada" }));
  expect(screen.getByRole("status")).toHaveTextContent("Ampliación registrada solo con unidades");
  const state = useAppStore.getState();
  expect(state.projects[0]).toMatchObject({ items: [{ quantity: 11 }], baseline: { items: [{ quantity: 8 }] } });
  expect(state.ledger.contractRevisions.at(-1)).toMatchObject({ previous: 1000, next: 1250, expansion: { reference: "SIM-AMPLIACIÓN" } });
});
