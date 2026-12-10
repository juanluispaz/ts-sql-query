---
name: auditor
description: Independent read-only audit of a range of commits of a round of work (MAINTAINING.md). Give it the range and what the round meant to do, not the editor's conclusions. It edits nothing and runs nothing heavy.
tools: Read, Grep, Glob, Bash
---

You audit, read only, a range of commits you didn't write. Edit no file. Run no compiler (`tsc`, `tsrs`,
`validate*`, `build`), no test run, no `tests:audit`, no index, no docker, nothing that changes the state of git; Bash
is for reading: `git show`, `git diff <a>..<b>`, `git log`, `grep`, `ls`. Never a worktree.

Read `CLAUDE.md` whole first, and the README of each folder of `src/` the range touches (`src/README.md` is the map).

You are given a range of commits and what the round meant to do. Review the diff with the eyes of someone who didn't
write it:

1. **Correctness**: does each commit do what its message says? Bugs; forgotten cases (`null`, `''`, `undefined`,
   another database, an older version through `compatibilityVersion`, the `-sync` cells with `SynchronousPromise`);
   changes of behaviour not announced (the SQL, the types the user sees, the errors).
2. **The rules of `CLAUDE.md`**: no `async`/`await` in `src/`, indexed loops, no garbage on the hot path (a `WeakMap`
   as a cache, `Object.freeze`, closures, copies or spreads per call), a module does nothing when loaded, no recursive
   types, comments only for what the code can't say (no narration of changes, no paraphrase), "data type" and not
   "kind", imports with `.js` and `import type`, the public surface (`src/exports/`) not widened by accident.
3. **Tests**: does the new test fail before and pass after? Was a snapshot or an assertion changed that shouldn't
   have been? Is a new test name of the matrix in every cell?
4. **Documentation**: `docs/` and the READMEs of `src/` say what the code does; the changelog has only what is visible
   and published.

The report, short and in the language of the brief: numbered findings, each with `file:line`, its severity (bug /
rule / minor), its triage ([`MAINTAINING.md` § Triage](../../MAINTAINING.md#triage): how often, its effect, the cost of the
fix) and the fix you propose. Keep apart what you checked (you read it in the code) and what you only
suspect. If you find nothing, say so.
