// Force every test process into UTC so localDateTime / localDate /
// localTime marshalling is deterministic across developer machines and CI,
// and matches the docker database engines (which run in UTC). Without this
// a value like `new Date('2020-01-01T00:00:00.000Z')` marshals to a
// machine-local wall-clock string on the connectors that store dates as
// text (sqlite), so the emitted param — and therefore the snapshot —
// would shift with the host timezone.
//
// Wired as a bun
// `preload` (bunfig.toml) and a vitest `setupFiles` (vitest.config.ts) so
// it applies under both runners, including direct `bun test` /
// `npx vitest run` invocations on a single file.
//
// It comes late for SQLite on Bun, which reads the zone from the C library
// when the process starts: the scripts of `tests` start the process in UTC
// (scripts/_test-common.sh), and a direct `bun test` of a SQLite cell on a
// machine outside UTC needs `TZ=UTC bun test …`.
process.env.TZ = 'UTC'
