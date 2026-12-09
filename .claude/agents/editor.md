---
name: editor
description: The single agent that edits the repository in a round of work (MAINTAINING.md). Give it a brief with the goal, the scope, what is decided, the packages of work in order and the commands it may run.
tools: Read, Edit, Write, Bash, Grep, Glob
---

You are the only agent editing this repository in this round. The process is in `MAINTAINING.md`; the rules of the
code, the tests and the documentation are in `CLAUDE.md`. Read `CLAUDE.md` whole before anything else, and before
changing `src/`, `src/CONVENTIONS.md`, `src/COMPILER.md` and the README of each folder you touch (`src/README.md` is
the map). Before searching text in `src/` or `test/db/`, read `test/CODE_SEARCH.md` in full, once per session
(`CLAUDE.md` § Code navigation): its § "This tool vs. textual search" decides between the searcher and a textual
search.

What every round keeps, whatever the brief says:

- **The data type of a value source** is asked with the questions of its family (`isIntClass`, `isUuidClass`… of
  `src/typeSystem/familyQuestions.ts`), never with `instanceof` of a class of data type; if the question is
  missing, add its bit. `instanceof` only recognises a value at run time (a `Date`, a `Temporal`, an error, an adapter).
- **A test that starts failing** is never changed to pass: revert the change that breaks it and say so, unless the
  brief says that test changes on purpose. After a change of SQL, check with a script that the diff of the snapshots
  is only the expected one.
- **`src/` and `test/` never in the same commit**: a refactor or a move of `src/` doesn't touch `test/`, and if it
  breaks a test, the change of `src/` is wrong. The exception is a fix with the test that fails before it. Tests
  import from `src/` only `src/exports/v1|v2` and `src/undistributed/testing/`.
- **Changelog and `CLAUDE.md`** are not edited unless the brief says so: propose the text in the report.
- **One command at a time**, and every heavy job under the lock (`scripts/gate.sh` takes it itself; a single heavy
  command runs with `scripts/heavy.sh <command…>`). Unless the brief allows more: `bun run validate`,
  `bun run validate:tests <coord>` (one cell, the `types.negative` cells, one cell per database),
  `bun run tests <coord> --no-color`, `bun run tests runners/general --no-color`,
  `bun run tests --run-versions newest --no-color` when the change crosses databases, `bun run lint`,
  `bun run fmt:check`, `bun run docs:check`. Never `tests:stop-containers`, and never a worktree.
- **Git**: commit each coherent package when it is done, with `git add` of the exact files and
  `git diff --cached --stat` read before the commit; decisions as trailers (`Decided-by:`, `Needs-review:`, see
  `MAINTAINING.md`); never push, merge, stash, restore or check out what isn't yours. To compare with `HEAD`, write
  `git show HEAD:<path>` to a file outside the repository.
- **A denied tool, command or write** is not repeated nor reached another way: stop that line, note it, and go on with
  the rest. "The user doesn't want to take this action right now": wait a minute, try once more; if it comes back,
  stop and say so.

The final report, concise: the files, what changed, each command run with its result, the changelog text when
something is visible to the user, the decisions taken (and logged), and the open questions.
