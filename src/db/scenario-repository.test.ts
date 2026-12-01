import { beforeEach, describe, expect, it } from "vitest";
import type { Change } from "@/domain/scenario";
import { clearEverything } from "./backup-repository";
import { openDatabase, type Db } from "./client";
import { ScenarioError, deleteScenario, getScenario, listScenarios, saveScenario, type SavedScenario } from "./scenario-repository";
import { scenarios } from "./schema";

let db: Db;

const loan: Change = { id: "chg_1", kind: "loan", label: "Car", principal: 15_000_00, aprBps: 790, termMonths: 60, startMonth: "2027-02", purchase: 18_000_00 };
const scenario: SavedScenario = {
  id: "scn_car",
  name: "New car",
  horizonMonths: 24,
  changes: [loan],
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

beforeEach(() => {
  db = openDatabase(":memory:");
});

describe("scenarios", () => {
  it("round-trips through the database", () => {
    saveScenario(db, scenario);
    expect(getScenario(db, "scn_car")).toEqual(scenario);
    expect(getScenario(db, "scn_missing")).toBeNull();
  });

  it("updates in place and lists the most recently changed first", () => {
    saveScenario(db, scenario);
    saveScenario(db, { ...scenario, id: "scn_other", name: "Other", updatedAt: "2026-12-02T00:00:00.000Z" });
    saveScenario(db, { ...scenario, name: "  Cheaper car  ", changes: [], updatedAt: "2026-12-03T00:00:00.000Z", createdAt: "ignored" });
    const list = listScenarios(db);
    expect(list.map((s) => s.id)).toEqual(["scn_car", "scn_other"]);
    expect(list[0]).toMatchObject({ name: "Cheaper car", changes: [], createdAt: scenario.createdAt });
  });

  it("refuses anything invalid and stores nothing", () => {
    expect(() => saveScenario(db, { ...scenario, name: " " })).toThrow(ScenarioError);
    expect(() => saveScenario(db, { ...scenario, horizonMonths: 18 })).toThrow(/how far/);
    expect(() => saveScenario(db, { ...scenario, changes: [{ ...loan, termMonths: 0 }] })).toThrow(/term/);
    expect(() => saveScenario(db, { ...scenario, changes: Array.from({ length: 31 }, (_, i) => ({ ...loan, id: `c${i}` })) })).toThrow(/30/);
    expect(listScenarios(db)).toEqual([]);
  });

  it("drops a stored change that no longer validates instead of failing the scenario", () => {
    saveScenario(db, scenario);
    db.update(scenarios).set({ changes: JSON.stringify([loan, { id: "x", kind: "loan" }]) }).run();
    expect(getScenario(db, "scn_car")?.changes).toEqual([loan]);
  });

  it("deletes, and is wiped with everything else", () => {
    saveScenario(db, scenario);
    saveScenario(db, { ...scenario, id: "scn_other" });
    deleteScenario(db, "scn_car");
    expect(listScenarios(db).map((s) => s.id)).toEqual(["scn_other"]);
    clearEverything(db);
    expect(listScenarios(db)).toEqual([]);
  });
});
