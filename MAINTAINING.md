# Maintaining ts-sql-query

How the work on this repository is organised, for an agent or a person who picks it up. The rules of the code, the
tests and the documentation are in [`CLAUDE.md`](CLAUDE.md); this page is the process around them and doesn't repeat
them.

## A round of work

Work on `src/` (and any change large enough to need a second pair of eyes) goes in rounds. A round is a batch of points,
edited, audited and then tested together:

1. **One editor.** A single agent (or person) edits the tree, on `master`, and commits each coherent package of work
   when it is done ([`CLAUDE.md` § Testing strategy](CLAUDE.md#testing-strategy), its paragraph on git). No second agent edits at
   the same time, and no agent works in a worktree of its own: a copy of the repository inside the tree makes the
   editor's file watchers explore it and run out of memory. While editing, only checks of seconds: `validate`, `lint`
   and the file touched in the reference cell of its database; the probes of an engine go in one file of SQL, run once.
   The definition of the role is [`.claude/agents/editor.md`](.claude/agents/editor.md).
   VS Code needs the same care: exclude `.claude/worktrees/`, `.test-report/` and `dist/` from its watcher and its
   search, and open the `.ts` of `test/` as plain text, or its TypeScript server loads the whole matrix and runs out
   of memory.
2. **One independent audit, read only, before the long tests**, so its corrections enter the same batch. Another
   agent that didn't write the code reviews the range of commits against what the round meant to do: correctness, the
   rules of `CLAUDE.md`, the tests, the documentation. It edits nothing and runs nothing heavy; it reports numbered findings, each with its file and line,
   its severity, what [Triage](#triage) asks and what was checked against what is only suspected. The definition is
   [`.claude/agents/auditor.md`](.claude/agents/auditor.md).
3. **The long tests, once**: propagate and bake everything, one gate, the files touched on real engines (the newest
   versions, then each older group) and one bench. When something fails, fix every failure and run again only what
   failed (`scripts/gate.sh --only`, the failed files), never the whole batch. Meanwhile the next batch is prepared.

At most two rounds on one subject. A third one, or the fix of a fix, goes to the maintainer with what the subject has
cost so far. Designs made in parallel go through a round that harmonises them (names, shapes, availability, errors)
before they reach the maintainer. What an audit finds below the threshold of the triage goes to a list the maintainer reviews, not to
another round.

Rounds that only touch tests have their own protocols, with prompts in the repository: see
[`test/README.md`](test/README.md) (coverage, type audit, semantic audit, quality gate).

## Triage

Each finding is weighed before it is given to anyone: **how often** users write that query (common, occasional, rare),
**its effect** (wrong rows, an error of the database, cosmetic) and **the cost of the fix** (lines, and whether the
other queries pay for it).

| Case | What is done |
|---|---|
| Wrong rows | Fixed with a general form, even if its SQL is longer, or rejected; never closed as a limit (the few already accepted: [`test/LIMITATIONS.md`](test/LIMITATIONS.md#results-that-differ-and-stay-so)) |
| An error of the database in a rare query | A limit in [`test/LIMITATIONS.md`](test/LIMITATIONS.md); emulated only where it is reasonable and the other queries pay nothing |
| A common or occasional query | The best SQL for each database |

Before calling something a gap of the library, read the whole page of its area in `docs/`: the answer may be an option
of the configuration that a search for the SQL name doesn't find (a search for `unaccent` misses
`insensitiveCollation` with `useLikeInsteadOfIlike`). What an agent says it didn't find isn't a gap until checked.

A rare case never pays with the normal path: a field, an object or a check on every query to serve it, or more than
about 100 lines of `src/`, isn't added by the agent; it goes to the maintainer with its cost. What runs on each query
is measured with the bench against the baseline saved when the iteration began, never the one of the previous round: up to
2 % of time and 64 bytes per operation over the whole iteration. Beyond that, stop and bring the figures.

## Writing a brief

A brief is the only context the agent has. It says:

- the goal, and why, with its [triage](#triage);
- the scope: the files or folders it may touch, and what it must not (for example, `src/` and `test/` never in the
  same commit, unless it is a fix with the test that fails before it);
- what is already decided, and by whom, so the agent doesn't reopen it;
- the packages of work, in order, each in its own commit;
- the commands it may run, and the gate before it commits;
- what it reports, and in which language.

Point to the documents of the repository instead of copying their rules: a copy goes stale. A brief for the audit
gives the range of commits (`<first>^..<last>`) and what the round meant to do, never the editor's conclusions.

## Decisions

[`CLAUDE.md`](CLAUDE.md#what-this-project-is) draws the line: the agent decides by good practice what the user of the
library doesn't see (names, where a helper lives, how a file is split) and logs it; it brings to the maintainer what
changes how users write queries or what they see, what removes room to grow, and what contradicts the documentation.

Before asking a question of design, answer it with a precedent of the library or with the use cases. Close it now, in
with its design or out with a reason that holds. What the maintainer asked for is the start of a design, not the reason
of its limits.

A finding brought to the maintainer is checked again on the current `master`, and says on which commit: notes and
reports go stale. A question of design is presented as a question, not as a bug.

Decisions are logged where the maintainer reviews the work, the commit, with trailers in the last paragraph of the
message, next to the `Co-Authored-By` line (git reads trailers only there):

```text
Decided-by: agent
Needs-review: whether the error of an empty in list should name the column
Co-Authored-By: …
```

- `Decided-by: agent|maintainer` says who took the decision the commit carries, with the reason in the body of the
  message.
- `Needs-review: <what>` asks the maintainer to look at one thing; one trailer per question.

`git log --grep='^Needs-review:' --format='%h %s%n%(trailers:key=Needs-review)'` lists what waits for the
maintainer (those of the commits before 2.0.0-beta.4 are answered: list from its tag on, `v2.0.0-beta.4..`), and `--grep='^Decided-by: agent'` what the agents decided alone. A trailer is a line of its own, never
wrapped. No hook enforces them: when the maintainer answers, the answer goes in the commit that acts on it. A bug
found and left for later goes in [`test/BUGS.md`](test/BUGS.md); work the maintainer decided to do later, in
[`test/DEFERRED.md`](test/DEFERRED.md), and only that: what an agent leaves unfinished goes in its report and in the
plan of the work.

## Heavy jobs

One heavy job at a time, always ([`CLAUDE.md`](CLAUDE.md#commands), [`test/CLI.md` § One heavy job at a
time](test/CLI.md#one-heavy-job-at-a-time)): two of them together are killed by the OS or fail for no reason of the
code. The database engines of `--docker` count in the same budget.

Every heavy job runs under the lock of the heavy jobs, a directory that only one job holds at a time: the gates take
it themselves, and a single heavy command runs under it with `scripts/heavy.sh <command…>`
([`test/CLI.md` § Gates](test/CLI.md#gates)). Never remove a lock that isn't yours.

A wait is only on a PID (`while kill -0 $PID`) or on an exit code the job itself writes (`cmd; echo EXIT=$? >> log`),
always with a time limit: never on a line the command may not write.

## Gates

- **While working**, the narrow loop of [`CLAUDE.md`](CLAUDE.md#commands) (one cell, the newest cells), and the
  commits of the packages don't wait for a gate.
- **At the end of a round, in its batch of long tests, and before a push**: `bun run gate`, the whole
  local gate (the generated cells of the documentation, as CI, then format, lint, the compiler over `src/` and the test scope, build, the report of the public
  API, the mock matrix, the checks of `runners/general`, the audit, the docs). It reads the exit code of each step and
  says which failed.
- **Before publishing**: after `bun run gate`, `bun run gate:real` (`scripts/gate-real.sh`): the heavy checks of the
  gate again (not the format, the lint nor the compiler over `src/`), the published artifact imported from `dist/`,
  every engine for real, older versions included, and the bench. Hours long, and it starts and stops the engines of
  Docker: the maintainer or the coordinator of a round runs it, never a subagent.

Not done on purpose: a hook of git before a commit, the baselines of the bench and of the compiler in git (they are of
one machine), and the database engines in CI.

## Versions and publishing

- **Version 2 is `master`; version 1 is the branch `v1`**, with its own scripts and CI
  ([`ci-v1.yml`](.github/workflows/ci-v1.yml)). Version 1 gets what eases the move to version 2 (like `where`, `having`
  and `on` called several times, to leave the `and` / `or` of the chain).
- **The maintainer publishes**, with the workflow [`release.yml`](.github/workflows/release.yml): `alpha`, `beta` or
  `latest` from `master`, `v1` from its branch. For version 2 it runs the tests on Bun and on Node and the strict build
  of the documentation; it stages the version in npm, and the maintainer approves it there. An agent never runs `dist*`.
- **What is published** is what its tag has (`git tag --list 'v2*'`): to know whether a bug, a type or an API reached
  the users, and so whether it needs a changelog entry, look there (`git show v2.0.0-beta.3:<file>`), not at `master`.

## Raising the dependencies

In commits of their own, before a batch of long tests so that it validates them. The lockfiles aren't in git, and the
package has no peer dependencies: the driver versions the users read are in the pages of the query runners
(`docs/databases/<db>/query-runners/`) and the engines each driver ships in
[`test/ENGINE_SUPPORT.md`](test/ENGINE_SUPPORT.md#vendor-support-of-each-version-of-the-matrix): update both. Besides:

- **PGlite stays on 0.5** while `newest` is PostgreSQL 18: 0.6 ships PostgreSQL 19, so the `pglite` cells would run
  another version than the rest of their folder.
- **tsrs, TypeScript and oxfmt are pinned**: what to check when raising them is in
  [`test/DEFERRED.md`](test/DEFERRED.md#external-dates-to-watch).
- **testcontainers** can change the hash it finds a reused container by: the engines start again, and the containers of
  the older version stay up and take memory until `tests:stop-containers`.

## The public API

[`api/v2.api.md`](api/v2.api.md) is the public API of version 2 as a file in git: each path of `src/exports/v2`, each
name it exports with its declaration as the published `.d.ts` write it (without comments nor private members), and the
classes and interfaces a public one extends without being public itself. The types a declaration names are not expanded:
the intermediate types are not a commitment ([`CLAUDE.md`](CLAUDE.md#when-adding-or-changing-public-behavior)).
A class, a function, a variable or an enum exported only as a type (`export { type X }`) has `(type)` in its heading,
since the user can't use it as a value.
The paths of `src/exports/v1` have no report: they are kept to ease the move from version 1 to version 2, not to
promise that the code of version 1 keeps compiling.

`bun run api:report` writes it (`scripts/api-report.sh`, which runs `test/lib/apiReport.ts` on Bun, or on Node with
tsx under `npm run`; it compiles the declarations into a temporary directory, under a second), and
`bun run api:report --check` fails when it differs from the code; the local gate runs it (step `api`). So a change
of the public API shows in the diff of the commit: a refactor that should be invisible leaves the file as it is,
and a change in it gets its changelog entry, or goes to the maintainer when it changes what users see. A green
`--check` doesn't mean that nothing the user sees changed: a change inside a type that a declaration only names (the
type of an exported constant, the result of a public method) doesn't show in the file.

## When a tool is denied

When a tool, a command or a write is denied, don't repeat it and don't reach the same result another way (another
command, another agent, another file): stop that line of work, note it in the report, and ask the maintainer. An
answer "The user doesn't want to take this action right now" may come from the editor running out of memory rather
than from the maintainer: wait a minute, try once more, and if it comes back, stop and say so.

## Git

The rules are in [`CLAUDE.md` § Testing strategy](CLAUDE.md#testing-strategy) ("Git touches only your own changes, and
never pushes": a commit for each coherent package, the exact files, `git diff --cached --stat` read before it). Besides:
the agent doesn't merge, restore nor check out changes that aren't its own, and an uncommitted edit of the maintainer
may be a probe that locates a problem, to be answered, not undone.
