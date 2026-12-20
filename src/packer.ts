import fs from "node:fs";
import path from "node:path";

export interface PackedFile {
  relPath: string;
  rawTokens: number;
  packedTokens: number;
  inDegree: number;
  score: number;
  content: string;
}

export interface ModelPreset {
  id: string;
  defaultBudget: number;
  inputUsdPer1M: number;
}

export const MODEL_PRESETS: Record<string, ModelPreset> = {
  claude: { id: "claude-sonnet-4-5", defaultBudget: 120_000, inputUsdPer1M: 3.0 },
  gpt4o: { id: "gpt-4o", defaultBudget: 80_000, inputUsdPer1M: 2.5 },
  deepseek: { id: "deepseek-r1", defaultBudget: 48_000, inputUsdPer1M: 0.55 },
  gemini: { id: "gemini-2.5-pro", defaultBudget: 250_000, inputUsdPer1M: 1.25 },
};

export function resolveModelPreset(name?: string): ModelPreset {
  if (!name) return MODEL_PRESETS.claude;
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (key.includes("deepseek")) return MODEL_PRESETS.deepseek;
  if (key.includes("gpt")) return MODEL_PRESETS.gpt4o;
  if (key.includes("gemini")) return MODEL_PRESETS.gemini;
  return MODEL_PRESETS.claude;
}

export function loadIgnorePatterns(rootDir: string): string[] {
  const patterns: string[] = [];
  for (const fname of [".gitignore", ".ctxpackignore"]) {
    const fp = path.join(rootDir, fname);
    if (!fs.existsSync(fp)) continue;
    for (const raw of fs.readFileSync(fp, "utf8").split(/\r?\n/)) {
      const t = raw.trim();
      if (!t || t.startsWith("#") || t.startsWith("!")) continue;
      patterns.push(t);
    }
  }
  return patterns;
}

function isIgnoredByPatterns(relPath: string, patterns: string[]): boolean {
  const norm = relPath.replace(/\\/g, "/");
  const base = path.posix.basename(norm);
  for (const pat of patterns) {
    const clean = pat.replace(/^\/+|\/+$/g, "");
    if (!clean) continue;
    if (norm === clean || norm.startsWith(`${clean}/`) || norm.includes(`/${clean}/`) || base === clean) {
      return true;
    }
    if (clean.includes("*")) {
      const re = new RegExp("^" + clean.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");
      if (re.test(norm) || re.test(base)) return true;
    }
  }
  return false;
}

export interface PackOptions {
  budgetTokens?: number;
  model?: string;
  compress?: boolean;
  signaturesOnly?: boolean;
  includeTests?: boolean;
  query?: string;
  entry?: string;
  exclude?: string[];
  maxFiles?: number;
}

export interface PackResult {
  rootDir: string;
  model: string;
  budgetTokens: number;
  totalCandidateFiles: number;
  includedFiles: PackedFile[];
  omittedFiles: Array<{ relPath: string; tokens: number; score: number }>;
  totalRawTokens: number;
  totalPackedTokens: number;
  estimatedInputUsd: number;
  savedTokens: number;
  savedPct: number;
}

const SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", ".venv", "__pycache__", ".next", "target", "coverage", ".turbo"]);
const TEST_DIRS = new Set(["test", "tests", "__tests__", "__mocks__", "fixtures"]);
const SKIP_FILES = new Set(["package-lock.json", "yarn.lock", "pnpm-lock.yaml", "Cargo.lock", "poetry.lock", "go.sum"]);
const CODE_EXTS = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".rs", ".java",
  ".rb", ".php", ".swift", ".kt", ".c", ".cpp", ".h", ".sql", ".graphql", ".gql",
  ".yaml", ".yml", ".json", ".toml", ".md", ".sh", ".tf",
]);

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 3.8));
}

export function compressSource(content: string): string {
  return content
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .filter((line) => {
      const t = line.trim();
      return !t.startsWith("//");
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractSignaturesSkeleton(content: string, relPath: string): string {
  const ext = path.extname(relPath).toLowerCase();
  const lines = content.split(/\r?\n/);
  if ([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"].includes(ext)) {
    const kept = lines.filter((raw) => {
      const t = raw.trim();
      return (
        /^(?:import|export\s+(?:type|interface|class|enum|const|let|async\s+function|function|default)|interface\s+|type\s+|class\s+|async\s+function\s+|function\s+)/.test(t) ||
        /^\s*(?:public|private|protected|readonly)?\s*[A-Za-z0-9_]+\??:\s*[^=]+;/.test(raw)
      );
    });
    return kept.length > 0 ? kept.join("\n") : compressSource(content);
  }
  if (ext === ".py") {
    const kept = lines.filter((raw) => /^\s*(?:import |from |class |def |async def |@)/.test(raw));
    return kept.length > 0 ? kept.join("\n") : compressSource(content);
  }
  return compressSource(content);
}

export function extractLocalImports(content: string, relPath: string, allRelSet: Set<string>): string[] {
  const dir = path.posix.dirname(relPath);
  const found: string[] = [];
  const patterns = [
    /(?:import|export)\s+[^'"]*?\s+from\s+['"](\.[^'"]+)['"]/g,
    /require\(\s*['"](\.[^'"]+)['"]\s*\)/g,
    /from\s+(\.[A-Za-z0-9_.]+)\s+import\b/g,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(content)) !== null) {
      let spec = m[1].replace(/\.js$/, "");
      if (spec.startsWith(".") && !spec.startsWith("./") && !spec.startsWith("../")) {
        spec = "./" + spec.slice(1).replace(/\./g, "/");
      }
      const base = path.posix.normalize(path.posix.join(dir, spec));
      for (const candidate of [
        base,
        `${base}.ts`,
        `${base}.tsx`,
        `${base}.js`,
        `${base}.py`,
        `${base}/index.ts`,
        `${base}/index.js`,
      ]) {
        if (allRelSet.has(candidate) && candidate !== relPath) {
          found.push(candidate);
          break;
        }
      }
    }
  }
  return found;
}

export function packRepository(targetDir: string, options: PackOptions = {}): PackResult {
  const absRoot = path.resolve(targetDir);
  const preset = resolveModelPreset(options.model);
  const budgetTokens = options.budgetTokens ?? (options.model ? preset.defaultBudget : 32_000);
  const ignorePatterns = [...loadIgnorePatterns(absRoot), ...(options.exclude ?? [])];
  const rawFiles: Array<{ relPath: string; content: string }> = [];

  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(e.name)) continue;
      if (!options.includeTests && e.isDirectory() && TEST_DIRS.has(e.name.toLowerCase())) continue;
      const full = path.join(dir, e.name);
      const rel = path.relative(absRoot, full).replace(/\\/g, "/");
      if (isIgnoredByPatterns(rel, ignorePatterns)) continue;
      if (e.isDirectory()) {
        walk(full);
      } else if (e.isFile()) {
        if (SKIP_FILES.has(e.name)) continue;
        if (!options.includeTests && /\.(?:test|spec)\.[^.]+$/i.test(e.name)) continue;
        const ext = path.extname(e.name).toLowerCase();
        if (CODE_EXTS.has(ext) || e.name.toLowerCase() === "dockerfile") {
          try {
            const st = fs.statSync(full);
            if (st.size <= 512 * 1024) {
              rawFiles.push({ relPath: rel, content: fs.readFileSync(full, "utf8") });
            }
          } catch {
            // ignore unreadable files
          }
        }
      }
    }
  };
  walk(absRoot);

  const relSet = new Set(rawFiles.map((f) => f.relPath));
  const outEdges = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const f of rawFiles) {
    const imports = extractLocalImports(f.content, f.relPath, relSet);
    outEdges.set(f.relPath, imports);
    for (const tgt of imports) {
      inDegree.set(tgt, (inDegree.get(tgt) ?? 0) + 1);
    }
  }

  // Optional --entry dependency closure
  let candidateFiles = rawFiles;
  if (options.entry) {
    const normEntry = options.entry.replace(/\\/g, "/").replace(/^\.\//, "");
    if (relSet.has(normEntry)) {
      const reachable = new Set<string>([normEntry]);
      const queue = [normEntry];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const dep of outEdges.get(cur) ?? []) {
          if (!reachable.has(dep)) {
            reachable.add(dep);
            queue.push(dep);
          }
        }
      }
      candidateFiles = rawFiles.filter((f) => reachable.has(f.relPath));
    }
  }

  const queryTerms = (options.query ?? "")
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  const scored = candidateFiles.map((f) => {
    const deg = inDegree.get(f.relPath) ?? 0;
    const base = path.posix.basename(f.relPath).toLowerCase();
    let score = 10 + deg * 15;
    if (base === "package.json" || base === "readme.md" || base === "pyproject.toml") score += 20;
    if (/^(?:index|main|app|cli|server)\./.test(base)) score += 12;
    if (queryTerms.length > 0) {
      const hay = `${f.relPath.toLowerCase()}\n${f.content.slice(0, 4000).toLowerCase()}`;
      for (const term of queryTerms) {
        if (f.relPath.toLowerCase().includes(term)) score += 35;
        else if (hay.includes(term)) score += 15;
      }
    }
    const rawTokens = estimateTokens(f.content);
    const transformed = options.signaturesOnly
      ? extractSignaturesSkeleton(f.content, f.relPath)
      : options.compress
        ? compressSource(f.content)
        : f.content;
    const packedTokens = estimateTokens(transformed);
    return { relPath: f.relPath, rawTokens, packedTokens, inDegree: deg, score, content: transformed };
  });

  scored.sort((a, b) => b.score - a.score || a.packedTokens - b.packedTokens);

  const includedFiles: PackedFile[] = [];
  const omittedFiles: Array<{ relPath: string; tokens: number; score: number }> = [];
  let usedTokens = 0;

  for (const item of scored) {
    if (options.maxFiles !== undefined && includedFiles.length >= options.maxFiles) {
      omittedFiles.push({ relPath: item.relPath, tokens: item.packedTokens, score: item.score });
      continue;
    }
    if (usedTokens + item.packedTokens <= budgetTokens) {
      includedFiles.push(item);
      usedTokens += item.packedTokens;
    } else {
      omittedFiles.push({ relPath: item.relPath, tokens: item.packedTokens, score: item.score });
    }
  }

  const totalRawTokens = scored.reduce((s, f) => s + f.rawTokens, 0);
  const totalPackedTokens = includedFiles.reduce((s, f) => s + f.packedTokens, 0);
  const estimatedInputUsd = Number(((totalPackedTokens / 1_000_000) * preset.inputUsdPer1M).toFixed(4));
  const savedTokens = Math.max(0, totalRawTokens - totalPackedTokens);
  const savedPct = totalRawTokens > 0 ? Number(((savedTokens / totalRawTokens) * 100).toFixed(1)) : 0;

  return {
    rootDir: absRoot,
    model: preset.id,
    budgetTokens,
    totalCandidateFiles: scored.length,
    includedFiles,
    omittedFiles,
    totalRawTokens,
    totalPackedTokens,
    estimatedInputUsd,
    savedTokens,
    savedPct,
  };
}

export function renderPackXml(res: PackResult): string {
  const tree = res.includedFiles.map((f) => `  - ${f.relPath} (${f.packedTokens} tok, in-degree=${f.inDegree})`).join("\n");
  const filesXml = res.includedFiles
    .map((f) => `<file path="${f.relPath}" tokens="${f.packedTokens}">\n${f.content}\n</file>`)
    .join("\n\n");
  return `<repository files="${res.includedFiles.length}/${res.totalCandidateFiles}" packed_tokens="${res.totalPackedTokens}" budget="${res.budgetTokens}" saved_pct="${res.savedPct}%">
<file_map>
${tree}
</file_map>

${filesXml}
</repository>
`;
}

export function renderPackMarkdown(res: PackResult): string {
  const header = `# Repository Context Pack (${res.includedFiles.length}/${res.totalCandidateFiles} files · ${res.totalPackedTokens.toLocaleString()} / ${res.budgetTokens.toLocaleString()} tokens · saved ${res.savedPct}%)\n\n`;
  const body = res.includedFiles
    .map((f) => `## \`${f.relPath}\` (${f.packedTokens} tokens)\n\n\`\`\`${path.extname(f.relPath).slice(1) || "txt"}\n${f.content}\n\`\`\``)
    .join("\n\n");
  return header + body + "\n";
}
