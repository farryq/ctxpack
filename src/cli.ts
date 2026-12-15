import fs from "node:fs";
import path from "node:path";
import { packRepository, renderPackMarkdown, renderPackXml } from "./packer.js";

function argVal(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

function main(): void {
  const args = process.argv.slice(2);
  if (args.includes("-h") || args.includes("--help")) {
    console.log(`ctxpack v0.1.0 — Smart token-budget repository context packer for LLMs

Usage:
  ctxpack [dir] [--budget 32000] [--format xml|markdown|json|summary]
          [--compress] [--signatures] [--entry <relPath>] [--query "<keywords>"]
          [--include-tests] [--out <file>]`);
    return;
  }

  const budgetRaw = argVal(args, "--budget") ?? argVal(args, "-b");
  const budgetTokens = budgetRaw && Number.isFinite(Number(budgetRaw)) ? Number(budgetRaw) : 32_000;
  const format = (argVal(args, "--format") ?? argVal(args, "-f") ?? "xml").toLowerCase();
  const outPath = argVal(args, "--out") ?? argVal(args, "-o");
  const entry = argVal(args, "--entry");
  const query = argVal(args, "--query") ?? argVal(args, "-q");
  const compress = args.includes("--compress");
  const signaturesOnly = args.includes("--signatures");
  const includeTests = args.includes("--include-tests");

  const target =
    args.find(
      (a, i) =>
        !a.startsWith("-") &&
        !["--budget", "-b", "--format", "-f", "--out", "-o", "--entry", "--query", "-q"].includes(args[i - 1] ?? "")
    ) ?? ".";

  const res = packRepository(target, { budgetTokens, compress, signaturesOnly, includeTests, query, entry });

  let rendered: string;
  if (format === "json") {
    rendered = JSON.stringify(
      {
        ...res,
        includedFiles: res.includedFiles.map(({ content: _omit, ...meta }) => meta),
      },
      null,
      2
    );
  } else if (format === "summary") {
    const rows = res.includedFiles
      .map((f) => `  ${f.relPath.padEnd(36)} ${String(f.packedTokens).padStart(6)} tok  in-deg=${f.inDegree}  score=${f.score}`)
      .join("\n");
    rendered = `ctxpack — Packed ${res.includedFiles.length}/${res.totalCandidateFiles} files (${res.totalPackedTokens.toLocaleString()} / ${res.budgetTokens.toLocaleString()} tokens, saved ${res.savedPct}%)\n\n${rows}`;
  } else if (format === "markdown" || format === "md") {
    rendered = renderPackMarkdown(res);
  } else {
    rendered = renderPackXml(res);
  }

  if (outPath) {
    const dest = path.resolve(outPath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, rendered, "utf8");
    console.log(
      `Packed ${res.includedFiles.length}/${res.totalCandidateFiles} files (${res.totalPackedTokens.toLocaleString()} tokens, saved ${res.savedPct}%) -> ${outPath}`
    );
  } else {
    process.stdout.write(rendered);
  }
}

main();
