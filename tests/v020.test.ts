import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { packRepository, resolveModelPreset } from "../src/index.js";

describe("ctxpack v0.2.0 .gitignore, --model presets & USD cost", () => {
  it("respects .gitignore and .ctxpackignore patterns", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ctx-ig-"));
    fs.mkdirSync(path.join(tmp, "generated"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "src"), { recursive: true });
    fs.writeFileSync(path.join(tmp, ".gitignore"), "generated/\n*.generated.ts\n");
    fs.writeFileSync(path.join(tmp, "generated", "dump.ts"), "export const huge = 1;\n");
    fs.writeFileSync(path.join(tmp, "src", "api.generated.ts"), "export const gen = 2;\n");
    fs.writeFileSync(path.join(tmp, "src", "real.ts"), "export const ok = true;\n");

    const res = packRepository(tmp, { model: "deepseek" });
    const paths = res.includedFiles.map((f) => f.relPath);
    expect(paths).toContain("src/real.ts");
    expect(paths).not.toContain("generated/dump.ts");
    expect(paths).not.toContain("src/api.generated.ts");
    expect(res.budgetTokens).toBe(resolveModelPreset("deepseek").defaultBudget);
    expect(res.estimatedInputUsd).toBeGreaterThanOrEqual(0);
  });
});
