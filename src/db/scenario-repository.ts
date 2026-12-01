/** Saved scenarios. Changes are stored as JSON and re-validated whenever they are read. */
import { desc, eq } from "drizzle-orm";
import { HORIZONS, changeProblem, parseChanges, type Change } from "@/domain/scenario";
import type { Db } from "./client";
import { scenarios } from "./schema";

export interface SavedScenario {
  id: string;
  name: string;
  horizonMonths: number;
  changes: Change[];
  createdAt: string;
  updatedAt: string;
}

const fromRow = (row: typeof scenarios.$inferSelect): SavedScenario => ({ ...row, changes: parseChanges(row.changes) });

export function listScenarios(db: Db): SavedScenario[] {
  return db.select().from(scenarios).orderBy(desc(scenarios.updatedAt)).all().map(fromRow);
}

export function getScenario(db: Db, id: string): SavedScenario | null {
  const row = db.select().from(scenarios).where(eq(scenarios.id, id)).get();
  return row ? fromRow(row) : null;
}

export class ScenarioError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScenarioError";
  }
}

/** Checks a whole scenario before it is stored: name, horizon, and every change. */
export function scenarioProblem(s: Pick<SavedScenario, "name" | "horizonMonths" | "changes">): string | null {
  if (s.name.trim() === "" || s.name.length > 80) return "Give the scenario a name under 80 characters.";
  if (!(HORIZONS as readonly number[]).includes(s.horizonMonths)) return "Choose how far ahead to look.";
  if (s.changes.length > 30) return "Keep it to 30 changes or fewer.";
  for (const c of s.changes) {
    const problem = changeProblem(c);
    if (problem) return problem;
  }
  return null;
}

export function saveScenario(db: Db, s: SavedScenario): void {
  const problem = scenarioProblem(s);
  if (problem) throw new ScenarioError(problem);
  const row = { ...s, name: s.name.trim(), changes: JSON.stringify(s.changes) };
  db.insert(scenarios)
    .values(row)
    .onConflictDoUpdate({ target: scenarios.id, set: { name: row.name, horizonMonths: row.horizonMonths, changes: row.changes, updatedAt: row.updatedAt } })
    .run();
}

export function deleteScenario(db: Db, id: string): void {
  db.delete(scenarios).where(eq(scenarios.id, id)).run();
}
