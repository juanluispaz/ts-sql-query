-- Canonical seed dataset shared by every sqlserver variant. IDENTITY
-- columns ignore explicit inserts unless IDENTITY_INSERT is enabled.

SET IDENTITY_INSERT organization ON;
-- Every date and time of the seed is a fixed instant, never the clock of the
-- engine: the seed is a backup of known data, so a result that reads a
-- created_at, updated_at or archived_at is the same on every run and every
-- database. The defaults of schema.sql are left for the rows the tests insert.
-- The rows are created in the order of their ids; issue 3 was never updated,
-- its updated_at is its created_at.
INSERT INTO organization (id, name, [plan], verified, created_at) VALUES
    (1, 'Acme Corp', 'pro',  'Y', '2023-06-15 08:00:00'),
    (2, 'Globex Ltd', 'free', 'N', '2023-09-20 14:30:00');
SET IDENTITY_INSERT organization OFF;

SET IDENTITY_INSERT app_user ON;
INSERT INTO app_user (id, email, full_name, verified, created_at) VALUES
    (1, 'ada@acme.test',    'Ada Lovelace', 'Y', '2023-06-16 09:00:00'),
    (2, 'grace@acme.test',  'Grace Hopper', 'Y', '2023-07-03 10:15:00'),
    (3, 'alan@globex.test', 'Alan Turing',  'N', '2023-09-21 11:45:00');
SET IDENTITY_INSERT app_user OFF;

SET IDENTITY_INSERT project ON;
INSERT INTO project (id, organization_id, name, slug, published, created_at) VALUES
    (1, 1, 'Marketing site',  'mktg-site',  't', '2023-07-10 09:30:00'),
    (2, 1, 'Internal tools',  'tools',      'f', '2023-08-01 13:00:00'),
    (3, 2, 'Public API',      'public-api', 't', '2023-10-02 10:00:00');
INSERT INTO project (id, organization_id, name, slug, published, archived_at, created_at) VALUES
    (4, 2, 'Legacy app', 'legacy', 'f', '2024-02-01 00:00:00', '2023-10-15 16:20:00');
SET IDENTITY_INSERT project OFF;

SET IDENTITY_INSERT issue ON;
-- Issues 1 and 2 carry a uuid `external_ref` (uniqueidentifier); 3 and 4
-- leave it NULL. SQL Server round-trips uniqueidentifier upper-cased. The two
-- uuids differ in every substring the insensitive-`like` tests probe and
-- neither contains the `abc` token the dynamic-condition tests filter on.
INSERT INTO issue (id, project_id, [number], title, body, status, priority, assignee_id, external_ref, created_at, updated_at) VALUES
    (1, 1, 1, 'Update hero copy',     NULL,            'open',        2, 1,    '0a8f9c1e-1111-4222-8333-444455556666', '2024-02-26 09:00:00', '2024-03-04 11:00:00'),
    (2, 1, 2, 'Redesign navbar',      'Use new tokens', 'in_progress', 1, 2,   '7b3e9d20-2222-4c55-9b66-dddd00009999', '2024-02-27 10:30:00', '2024-03-05 15:00:00'),
    (3, 2, 1, 'Migrate to ESM',       NULL,            'open',        3, NULL,  NULL, '2024-02-28 08:45:00', '2024-02-28 08:45:00'),
    (4, 3, 1, 'Document /v2/users',   'See ADR-014',   'closed',      2, 3,    NULL, '2024-02-29 14:00:00', '2024-03-07 16:00:00');
SET IDENTITY_INSERT issue OFF;

INSERT INTO country (code, name, region) VALUES
    ('US', 'United States',  'Americas'),
    ('GB', 'United Kingdom', 'Europe'),
    ('JP', 'Japan',          'Asia');

SET IDENTITY_INSERT issue_worklog ON;
INSERT INTO issue_worklog (id, issue_id, work_date, started_at, minutes, duration_ms, billable, activity, approved, billed_amount, invoiced, cost_cents) VALUES
    (1, 1, '2024-03-04', '09:15:00', 90,   5400000, 1,    'coding', 'A', 200, 1, 100),
    (2, 2, '2024-03-05', '14:00:00', NULL, NULL,    0,    'review', 'R', 50, 0, 100),
    (3, 1, '2024-03-06', '10:30:00', 30,   1800000, NULL, 'meeting', NULL, 200, 1, 400);
SET IDENTITY_INSERT issue_worklog OFF;

SET IDENTITY_INSERT project_release ON;
INSERT INTO project_release (id, project_id, version, channel, signing_key, released_on, cutoff_time, signed_off_at, published_at, rollout_time, deployed_at, is_signed, download_count, avg_rating, support_months) VALUES
    (1, 1, '1.2.0',        'stable', '0a8f9c1e-1111-4222-8333-444455556666', '2024-01-15', '17:00:00', '2024-01-14 12:30:00', '2024-01-16 09:00:00', 'P1DT12H', '2024-01-16 09:30:15.123456 +00:00', 1, 4200000042, 4.5, 18),
    (2, 1, '1.3.0-beta.1', 'beta',   NULL,                                   '2024-02-20', '18:30:00', NULL, '2024-02-21 10:00:00', 'PT45M', NULL, NULL, NULL, NULL, 3),
    (3, 2, '0.9.0',        'canary', '7b3e9d20-2222-4c55-9b66-dddd00009999', '2024-03-01', '16:00:00', '2024-02-28 09:00:00', '2024-03-02 11:00:00', 'P2D', '2024-03-02 11:05:00 +00:00', 0, 100, 3.0, NULL);
SET IDENTITY_INSERT project_release OFF;

SET IDENTITY_INSERT project_review ON;
INSERT INTO project_review (id, project_id, reviewer_code, score, review_date, review_time) VALUES
    (1, 1, 'R-7A2', 850, '2024-05-20', '14:30:45');
SET IDENTITY_INSERT project_review OFF;

INSERT INTO webhook_event (issue_id, event_type) VALUES (1, 'created'), (2, 'updated');
INSERT INTO calendar_year (year_value, year_label) VALUES (2023, 'FY2023'), (2024, 'FY2024');
INSERT INTO exact_amount (id, amount, price, units, hundreds, cash) VALUES (1, 12345678901234567890.1234567891, 1.50, 123456789012345678901234567890, 12300, 922337203685477.5807), (2, -0.2500000000, -0.25, -987654321098765432109876543210, -500, -12.3456), (3, 0.0000000000, 0.00, 0, 0, 0), (4, NULL, NULL, NULL, NULL, NULL), (5, 98765432109876543210.9876543210, 1234.56, 999999999999999999999999999999, 999900, 1234.5678);
-- invoice_no is stored x10 by the scaledTenthAdapter, so 100 reads back as logical invoice 10.
INSERT INTO invoice (invoice_no, total) VALUES (100, 500);
-- ledger_entry: amount/memo stored x10 by scaledTenthAdapter (250 reads 25, 70 reads 7);
-- entry_no autogenerates to 1, read +1000 by plusOffsetAdapter -> 1001.
INSERT INTO ledger_entry (amount, memo, discount) VALUES (250, 70, 30);

-- release_draft: draft 1 sets all three optional typed columns; draft 2 leaves
-- stage/channel/min_version NULL so the Nullable family hits the real NULL branch.
INSERT INTO release_draft (id, title, stage, channel, min_version, budget, target_day, cutoff) VALUES
    (1, 'Alpha cut', 'candidate', 'beta', '1.0.0', 1500.5, '2024-07-10', '08:30:00'),
    (2, 'Nightly build', NULL, NULL, NULL, NULL, NULL, NULL);

-- col_matrix: one driver-stable row. m_bool is BIT (1), m_uuid uniqueidentifier
-- (plain string). id is a caller-provided PK (not IDENTITY), so no
-- SET IDENTITY_INSERT. Temporal seeds mirror select.column-factory-types.test.ts.
INSERT INTO col_matrix (id, m_int, m_bigint, m_double, m_bool, m_uuid, m_date, m_time, m_datetime, m_str, m_activity) VALUES
    (1, 42, 5000, 3.5, 1, '0a8f9c1e-1111-4222-8333-444455556666', '2024-03-04', '09:15:00', '2024-01-14 12:30:00', 'hello', 'coding');
-- temporal_precision: a sub-millisecond instant (999600 µs) a JS Date cannot
-- express. getSeconds() reads 59, getMilliseconds() reads 999.
INSERT INTO temporal_precision (id, micro_stamp) VALUES
    (1, '2024-01-15 12:30:59.999600');
-- duration_value: 1 is 3 days 04:05:06.789 and 1 year 2 months; 2 is -1 day -2 hours; 3 is 1 hour 30 minutes;
-- span_text keeps the ISO 8601 text P1Y2M3DT4H5M6.789S, -PT26H and PT90M.
INSERT INTO duration_value (id, span, span_calendar, span_text) VALUES
    (1, 'P3DT4H5M6.789S', 'P1Y2M', 'P1Y2M3DT4H5M6.789S'),
    (2, '-P1DT2H', NULL, '-PT26H'),
    (3, 'PT1H30M', NULL, 'PT90M');
-- calendar_value: 1 is 2024-02 and 02-29 (from 2024-02-29), 2 is 1999-12 and 12-31; 3 is kept out of the reference, on
-- 2025-01-15 and in the year 2000, read as 2025-01 and 03-15.
INSERT INTO calendar_value (id, month_of, day_of, born_on) VALUES
    (1, '2024-02-01', '1972-02-29', '2024-02-29'),
    (2, '1999-12-01', '1972-12-31', '1999-12-31'),
    (3, '2025-01-15', '2000-03-15', '2023-07-04');
-- zoned_value: 1 is 2024-10-27T02:30:00.123456789+02:00[Europe/Madrid], the first of the two 02:30 of that day, with the
-- wall clock 2024-10-27 02:30, which Madrid repeats; 2 is 2024-01-14T14:45:30.123456789+05:30[Asia/Kolkata], with
-- 2024-03-31 02:30, which Madrid skips, and the zone America/New_York; 3 is 1969-07-20T15:17:40-05:00[-05:00], with
-- 2024-01-14 10:00, without a zone.
INSERT INTO zoned_value (id, zoned_at, wall_at, zone_name) VALUES
    (1, '2024-10-27T02:30:00.123456789+02:00[Europe/Madrid]', '2024-10-27 02:30:00', 'Europe/Madrid'),
    (2, '2024-01-14T14:45:30.123456789+05:30[Asia/Kolkata]', '2024-03-31 02:30:00', 'America/New_York'),
    (3, '1969-07-20T15:17:40-05:00[-05:00]', '2024-01-14 10:00:00', NULL);
-- instant_value: 1 is 2024-01-14T09:15:30.123456Z, written with the offset +09:00 where the column keeps one;
-- 2 is 1969-07-20T20:17:40Z, without session_at (a MySQL and MariaDB TIMESTAMP starts in 1970).
INSERT INTO instant_value (id, instant_at, wall_at, session_at) VALUES
    (1, '2024-01-14 18:15:30.123456 +09:00', '2024-01-14 09:15:30.123456', '2024-01-14 18:15:30.123456 +09:00'),
    (2, '1969-07-20 20:17:40 +00:00', '1969-07-20 20:17:40', NULL);
-- flight_leg: 1 and 2 depart at the same instant (2024-07-01 01:30:15.1234567 UTC)
-- written with different offsets; 3 departs later (03:00 UTC), but its text, with
-- -05:00, is the smallest.
INSERT INTO flight_leg (id, departs_at, arrives_at) VALUES
    (1, '2024-07-01 10:30:15.1234567 +09:00', '2024-07-01 07:45:00 +02:00'),
    (2, '2024-07-01 01:30:15.1234567 +00:00', NULL),
    (3, '2024-06-30 22:00:00 -05:00', NULL);
GO
-- service_plan: plan 1 was 'Basic' from 2024-01-01 and is 'Standard' since
-- 2024-06-01, plan 2 is 'Enterprise' since 2024-01-01. The versions are restored
-- with their periods, not produced by the clock of the engine: while the period
-- exists the engine writes the period columns itself, even with versioning off,
-- so the period is dropped to write them and added again. That makes the
-- columns GENERATED ALWAYS again but not HIDDEN, which is set back. Versioning
-- is turned back on over the same history table, with the consistency check.
-- The period of a current row ends at the largest DATETIME2. The inserts and
-- the new period go through EXEC because the batch is compiled while the
-- period still exists.
BEGIN TRY
    BEGIN TRANSACTION;
    ALTER TABLE service_plan SET (SYSTEM_VERSIONING = OFF);
    ALTER TABLE service_plan DROP PERIOD FOR SYSTEM_TIME;
    EXEC('INSERT INTO service_plan (id, name, description, valid_from, valid_to) VALUES
        (1, ''Standard'', ''Entry plan'', ''2024-06-01 00:00:00'', ''9999-12-31 23:59:59.9999999''),
        (2, ''Enterprise'', NULL, ''2024-01-01 00:00:00'', ''9999-12-31 23:59:59.9999999'');
    INSERT INTO service_plan_history (id, name, description, valid_from, valid_to) VALUES
        (1, ''Basic'', ''Entry plan'', ''2024-01-01 00:00:00'', ''2024-06-01 00:00:00'');');
    EXEC('ALTER TABLE service_plan ADD PERIOD FOR SYSTEM_TIME (valid_from, valid_to);
    ALTER TABLE service_plan ALTER COLUMN valid_from ADD HIDDEN;
    ALTER TABLE service_plan ALTER COLUMN valid_to ADD HIDDEN;');
    ALTER TABLE service_plan SET (SYSTEM_VERSIONING = ON (HISTORY_TABLE = dbo.service_plan_history, DATA_CONSISTENCY_CHECK = ON));
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
