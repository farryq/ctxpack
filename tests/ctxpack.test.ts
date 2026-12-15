import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extractSignaturesSkeleton, packRepository, renderPackXml } from "../src/index.js";

describe("ctxpack", () => {
  it("ranks core imported modules higher via import-graph centrality and respects token budget", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ctxpack-"));
    fs.mkdirSync(path.join(tmp, "src"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "src", "core.ts"), "export function verifyJwt(t: string): boolean { return t.length > 10; }\n");
    fs.writeFileSync(path.join(tmp, "src", "a.ts"), 'import { verifyJwt } from "./core.js";\nexport const a = () => verifyJwt("abc");\n');
    fs.writeFileSync(path.join(tmp, "src", "b.ts"), 'import { verifyJwt } from "./core.js";\nexport const b = () => verifyJwt("xyz");\n');
    fs.writeFileSync(path.join(tmp, "src", "unused.ts"), "export const noise = '" + "x".repeat(4000) + "';\n");

    const res = packRepository(tmp, { budgetTokens: 300 });
    expect(res.includedFiles[0].relPath).toBe("src/core.ts");
    expect(res.includedFiles[0].inDegree).toBe(2);
    expect(res.omittedFiles.some((f) => f.relPath === "src/unused.ts")).toBe(true);
    expect(renderPackXml(res)).toContain('<file path="src/core.ts"');
  });

  it("supports --entry dependency closure and --signatures skeleton mode", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ctxpack-entry-"));
    fs.mkdirSync(path.join(tmp, "src"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "src", "util.ts"), "export function helper(x: number): number {\n  const a = x + 1;\n  const b = a * 2;\n  return b;\n}\n");
    fs.writeFileSync(path.join(tmp, "src", "entry.ts"), 'import { helper } from "./util.js";\nexport function run() { return helper(5); }\n');
    fs.writeFileSync(path.join(tmp, "src", "other.ts"), "export const unrelated = 42;\n");

    const res = packRepository(tmp, { entry: "src/entry.ts", signaturesOnly: true });
    const paths = res.includedFiles.map((f) => f.relPath);
    expect(paths).toContain("src/entry.ts");
    expect(paths).toContain("src/util.ts");
    expect(paths).not.toContain("src/other.ts");

    const skel = extractSignaturesSkeleton("export function foo(a: string): void {\n  console.log(a);\n}\n", "src/foo.ts");
    expect(skel).toContain("export function foo");
    expect(skel).not.toContain("console.log");
  });
});
