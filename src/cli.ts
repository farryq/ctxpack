import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { packRepository, renderPackMarkdown, renderPackXml } from "./packer.js";

function copyToClipboard(text: string): boolean {
  const candidates: Array<[string, string[]]> =
    process.platform === "darwin"
      ? [["pbcopy", []]]
      : process.platform === "win32"
        ? [["clip", []]]
        : [
            ["wl-copy", []],
            ["xclip", ["-selection", "clipboard"]],
          ];
  for (const [cmd, cmdArgs] of candidates) {
    try {
      execFileSync(cmd, cmdArgs, { input: text, stdio: ["pipe", "ignore", "ignore"] });
      return true;
    } catch {
      // try next
    }
  }
  return false;
}

function argVal(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

function main(): void {
  const args = process.argv.slice(2);
  if (args.includes("-h") || args.includes("--help")) {
    console.log(`ctxpack v0.3.0 — Smart token-budget repository context packer for LLMs

Usage:
  ctxpack [dir] [--budget 32000] [--model claude|gpt4o|deepseek|gemini]
          [--format xml|markdown|json|summary] [--compress] [--signatures]
          [--entry <relPath>] [--query "<keywords>"] [--exclude <glob>] [--max-files <n>] [--include-tests]
          [--copy | -c] [--out <file>]`);
    return;
  }

  const budgetRaw = argVal(args, "--budget") ?? argVal(args, "-b");
  const budgetTokens = budgetRaw && Number.isFinite(Number(budgetRaw)) ? Number(budgetRaw) : undefined;
  const maxFilesRaw = argVal(args, "--max-files");
  const maxFiles = maxFilesRaw && Number.isFinite(Number(maxFilesRaw)) ? Number(maxFilesRaw) : undefined;
  const exclude: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--exclude" && args[i + 1]) {
      for (const p of args[i + 1].split(",")) {
        const trimmed = p.trim();
        if (trimmed) exclude.push(trimmed);
      }
    }
  }
  const model = argVal(args, "--model") ?? argVal(args, "-m");
  const format = (argVal(args, "--format") ?? argVal(args, "-f") ?? "xml").toLowerCase();
  const outPath = argVal(args, "--out") ?? argVal(args, "-o");
  const entry = argVal(args, "--entry");
  const query = argVal(args, "--query") ?? argVal(args, "-q");
  const compress = args.includes("--compress");
  const signaturesOnly = args.includes("--signatures");
  const includeTests = args.includes("--include-tests");
  const shouldCopy = args.includes("--copy") || args.includes("-c");

  const target =
    args.find(
      (a, i) =>
        !a.startsWith("-") &&
        !["--budget", "-b", "--model", "-m", "--format", "-f", "--out", "-o", "--entry", "--query", "-q", "--exclude", "--max-files"].includes(args[i - 1] ?? "")
    ) ?? ".";

  const res = packRepository(target, { budgetTokens, model, compress, signaturesOnly, includeTests, query, entry, exclude, maxFiles });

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

  if (shouldCopy) {
    const ok = copyToClipboard(rendered);
    console.log(
      ok
        ? `Copied ${res.includedFiles.length}/${res.totalCandidateFiles} files (${res.totalPackedTokens.toLocaleString()} tok · ~$${res.estimatedInputUsd} on ${res.model}) to clipboard.`
        : `Clipboard tool unavailable; write to file with --out instead.`
    );
    return;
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
