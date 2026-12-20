# @farryq/ctxpack

[![npm version](https://img.shields.io/npm/v/@farryq/ctxpack)](https://www.npmjs.com/package/@farryq/ctxpack)
[![CI](https://github.com/farryq/ctxpack/actions/workflows/ci.yml/badge.svg)](https://github.com/farryq/ctxpack/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**Smart token-budget repository context packer for Claude, GPT & DeepSeek — automatically ranks files by import-graph centrality & keyword relevance, supports `--entry` dependency closure and `--signatures` skeleton mode to pack the highest-signal codebase context right into your exact token budget.**

## Why Not Blind Repo Dumping?

Most repo-to-prompt tools dump every file into one giant 400K-token blob that overflows your context window or wastes API spend. `ctxpack` builds your repo's real import graph, ranks core architectural modules first, skips lockfiles & tests by default, and packs cleanly within `--budget <tokens>`.

## Real-World Workflows

```bash
# 1. Pack the highest-signal 32K tokens in Claude-friendly XML and copy to clipboard
npx @farryq/ctxpack . --budget 32000 | pbcopy

# 2. Pack ONLY the transitive dependency tree of a specific feature entry point
npx @farryq/ctxpack . --entry src/cli.ts --budget 16000 --out feature-context.xml

# 3. Skeleton mode (--signatures): keep exports, types & function signatures (60-80% fewer tokens!)
npx @farryq/ctxpack . --signatures --budget 12000 --format markdown

# 4. Boost files relevant to a specific debugging topic
npx @farryq/ctxpack . --query "auth jwt middleware" --budget 20000 --format summary
```

## GitHub Actions

```yaml
- uses: farryq/ctxpack@v0.4.0
  with:
    directory: .
    budget: "32000"
    out: context.xml
```

## Related AI Coding Agent Tools

- **Debug Agent Trajectories & Tool Loops**: [`@farryq/agenttrace`](https://github.com/farryq/agenttrace)
- **Weigh PR Diffs in Tokens & USD**: [`@farryq/tokendiff`](https://github.com/farryq/tokendiff)
- **Weigh `CLAUDE.md` & `.cursorrules` Context Tax**: [`@farryq/ruleweigh`](https://github.com/farryq/ruleweigh)
- **Full-Stack Security Audit**: [`@farryq/repoguard`](https://github.com/farryq/repoguard)
