import type { BudgetLine, RubroId } from "@/types";

type Scope = { rubro?: RubroId; itemId?: string; interventionId?: string };

/** Una intervención tiene su propio presupuesto. Las líneas antiguas pueden no identificar mueble. */
export function quotedLabor(lines: BudgetLine[], scope: Scope) {
  const matching = lines.filter(l => l.category === "labor" && l.unit === "h" && (l.quantity ?? 0) > 0
    && l.rubro === scope.rubro && l.interventionId === scope.interventionId);
  if (!scope.itemId) return matching;
  const own = matching.filter(l => l.quotationItemId === scope.itemId);
  return own.length ? own : matching.filter(l => !l.quotationItemId);
}

export function budgetOptions(lines: BudgetLine[], scope: Scope) {
  const options = new Map<string, string>();
  for (const line of quotedLabor(lines, scope)) {
    if (line.staffCategoryId) options.set(line.staffCategoryId, line.staffCategoryName ?? line.staffCategoryId);
  }
  return options;
}

export function budgetChoiceError(lines: BudgetLine[], scope: Scope & { budgetCategoryId?: string | null }) {
  const options = budgetOptions(lines, scope);
  if (scope.budgetCategoryId === null) return null;
  if (scope.budgetCategoryId !== undefined && !options.has(scope.budgetCategoryId)) return "La categoría presupuestada no corresponde al trabajo elegido.";
  if (options.size > 1 && !scope.budgetCategoryId) return "Elegí la categoría presupuestada o indicá trabajo adicional.";
  return null;
}
