import { describe, expect, it } from "vitest";
import { packRepository } from "../src/packer.js";

describe("ctxpack v0.3.0 --exclude & --max-files", () => {
  it("caps included files with maxFiles and excludes matching patterns", () => {
    const res = packRepository(".", { maxFiles: 1, exclude: ["cli.ts"] });
    expect(res.includedFiles.length).toBeLessThanOrEqual(1);
    expect(res.includedFiles.every((f) => !f.relPath.endsWith("cli.ts"))).toBe(true);
  });
});
