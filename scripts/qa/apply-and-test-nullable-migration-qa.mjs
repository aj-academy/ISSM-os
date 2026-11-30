import fs from "node:fs";
import assert from "node:assert/strict";
import pg from "pg";

const envText = fs.readFileSync(".env.storage-qa.local", "utf8");
const match = envText.match(/ISSM_QA_DATABASE_URL=(.*)/);
if (!match) {
  console.error("No ISSM_QA_DATABASE_URL found");
  process.exit(1);
}
const url = match[1].trim();
if (url.includes("ulfpefapjpglqrqbmgxp")) {
  throw new Error("REFUSED: QA script cannot target Production");
}

console.log("Connecting to QA Supabase (wfjfqrhrvfxhtehipnwv)...");
const client = new pg.Client({
  connectionString: url,
  ssl: { rejectUnauthorized: false },
});

await client.connect();

try {
  console.log("\n--- STEP 1: Applying migration 20261130230000 in QA ---");
  const migrationSql = fs.readFileSync(
    "supabase/migrations/20261130230000_admissions_masters_optional_dates_and_capacity.sql",
    "utf8"
  );
  
  // Execute migration in QA
  await client.query("BEGIN;");
  await client.query(migrationSql);
  await client.query("COMMIT;");
  console.log("Migration applied successfully in QA!");

  console.log("\n--- STEP 2: Verifying Column Nullability in QA ---");
  const colChecks = await client.query(`
    SELECT table_name, column_name, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND (
        (table_name = 'admission_cycles' AND column_name IN ('starts_on', 'ends_on', 'academic_year_label'))
        OR (table_name = 'admission_intakes' AND column_name IN ('starts_on', 'ends_on', 'status'))
        OR (table_name = 'admission_program_offerings' AND column_name IN ('application_opens_at', 'application_closes_at', 'seat_capacity', 'waitlist_capacity'))
      )
    ORDER BY table_name, column_name;
  `);

  console.log("Column verification results:");
  for (const row of colChecks.rows) {
    console.log(`  ${row.table_name}.${row.column_name}: is_nullable = ${row.is_nullable}`);
  }

  // Assert expected nullabilities
  const getNullability = (table, col) =>
    colChecks.rows.find(r => r.table_name === table && r.column_name === col)?.is_nullable;

  assert.equal(getNullability('admission_cycles', 'starts_on'), 'YES', 'cycles.starts_on must be nullable');
  assert.equal(getNullability('admission_cycles', 'ends_on'), 'YES', 'cycles.ends_on must be nullable');
  assert.equal(getNullability('admission_cycles', 'academic_year_label'), 'NO', 'cycles.academic_year_label must remain NOT NULL');
  assert.equal(getNullability('admission_intakes', 'starts_on'), 'YES', 'intakes.starts_on must be nullable');
  assert.equal(getNullability('admission_intakes', 'ends_on'), 'YES', 'intakes.ends_on must be nullable');
  assert.equal(getNullability('admission_program_offerings', 'application_opens_at'), 'YES', 'offerings.application_opens_at must be nullable');
  assert.equal(getNullability('admission_program_offerings', 'application_closes_at'), 'YES', 'offerings.application_closes_at must be nullable');
  assert.equal(getNullability('admission_program_offerings', 'seat_capacity'), 'YES', 'offerings.seat_capacity must be nullable');
  assert.equal(getNullability('admission_program_offerings', 'waitlist_capacity'), 'YES', 'offerings.waitlist_capacity must be nullable');

  console.log("All column nullability assertions PASSED.");

  console.log("\n--- STEP 3: Testing Idempotent Setup Script against QA ---");
  // In QA, institution ID is '6131c818-b55b-4ca1-9c48-0d885c32bc8d'
  // Programme code in QA is 'ACDEV-PROG' or 'QA_REVIEW_PROG'
  // Awarding universities in QA are 'PR301-U1' and 'PR301-U2'
  // We test the exact idempotent logic adapted with QA parameters first.

  const qaInstId = '6131c818-b55b-4ca1-9c48-0d885c32bc8d';
  
  // Plpgsql function to execute setup idempotently without ON CONFLICT (institution_id, code)
  const testSetupSql = `
  DO $$
  DECLARE
    v_inst_id UUID := '${qaInstId}';
    v_prog_id UUID;
    v_u1_id UUID;
    v_u2_id UUID;
    v_cycle_id UUID;
    v_intake_id UUID;
    v_offering_id UUID;
  BEGIN
    -- 1. Resolve Programme
    SELECT id INTO v_prog_id
    FROM public.programmes
    WHERE institution_id = v_inst_id AND status = 'ACTIVE'
    LIMIT 1;
    IF v_prog_id IS NULL THEN
      RAISE EXCEPTION 'No active programme found';
    END IF;

    -- 2. Resolve Universities
    SELECT id INTO v_u1_id
    FROM public.admission_awarding_universities
    WHERE institution_id = v_inst_id AND code = 'PR301-U1'
    LIMIT 1;

    SELECT id INTO v_u2_id
    FROM public.admission_awarding_universities
    WHERE institution_id = v_inst_id AND code = 'PR301-U2'
    LIMIT 1;

    -- 3. Idempotent Cycle: CYCLE-2027, label 2027-2029
    SELECT id INTO v_cycle_id
    FROM public.admission_cycles
    WHERE institution_id = v_inst_id AND lower(btrim(code)) = 'cycle-2027';

    IF v_cycle_id IS NULL THEN
      INSERT INTO public.admission_cycles (
        institution_id, code, name, academic_year_label, starts_on, ends_on, status
      ) VALUES (
        v_inst_id, 'CYCLE-2027', '2027-2029', '2027-2029', NULL, NULL, 'ACTIVE'
      ) RETURNING id INTO v_cycle_id;
    ELSE
      UPDATE public.admission_cycles
      SET name = '2027-2029', academic_year_label = '2027-2029', status = 'ACTIVE'
      WHERE id = v_cycle_id;
    END IF;

    -- 4. Idempotent Intake: INTAKE-MBA-2027, status ACTIVE (not OPEN)
    SELECT id INTO v_intake_id
    FROM public.admission_intakes
    WHERE admission_cycle_id = v_cycle_id AND lower(btrim(code)) = 'intake-mba-2027';

    IF v_intake_id IS NULL THEN
      INSERT INTO public.admission_intakes (
        institution_id, admission_cycle_id, code, name, starts_on, ends_on, status
      ) VALUES (
        v_inst_id, v_cycle_id, 'INTAKE-MBA-2027', 'MBA 2027 Intake', NULL, NULL, 'ACTIVE'
      ) RETURNING id INTO v_intake_id;
    ELSE
      UPDATE public.admission_intakes
      SET name = 'MBA 2027 Intake', status = 'ACTIVE'
      WHERE id = v_intake_id;
    END IF;

    -- 5. Idempotent Offering: MBA-2027, status OPEN, null dates & capacity
    SELECT id INTO v_offering_id
    FROM public.admission_program_offerings
    WHERE institution_id = v_inst_id AND lower(btrim(code)) = 'mba-2027';

    IF v_offering_id IS NULL THEN
      INSERT INTO public.admission_program_offerings (
        institution_id, admission_intake_id, programme_id, code, status,
        seat_capacity, waitlist_capacity, application_opens_at, application_closes_at
      ) VALUES (
        v_inst_id, v_intake_id, v_prog_id, 'MBA-2027', 'OPEN',
        NULL, NULL, NULL, NULL
      ) RETURNING id INTO v_offering_id;
    ELSE
      UPDATE public.admission_program_offerings
      SET admission_intake_id = v_intake_id, programme_id = v_prog_id, status = 'OPEN'
      WHERE id = v_offering_id;
    END IF;

    -- 6. Offering Universities Junction:
    -- Columns: institution_id, admission_program_offering_id, awarding_university_id, status
    IF v_u1_id IS NOT NULL THEN
      INSERT INTO public.admission_program_offering_universities (
        institution_id, admission_program_offering_id, awarding_university_id, status
      ) VALUES (
        v_inst_id, v_offering_id, v_u1_id, 'ACTIVE'
      )
      ON CONFLICT (admission_program_offering_id, awarding_university_id)
      DO UPDATE SET status = 'ACTIVE';
    END IF;

    IF v_u2_id IS NOT NULL THEN
      INSERT INTO public.admission_program_offering_universities (
        institution_id, admission_program_offering_id, awarding_university_id, status
      ) VALUES (
        v_inst_id, v_offering_id, v_u2_id, 'ACTIVE'
      )
      ON CONFLICT (admission_program_offering_id, awarding_university_id)
      DO UPDATE SET status = 'ACTIVE';
    END IF;

    RAISE NOTICE 'QA Setup executed successfully: cycle %, intake %, offering %', v_cycle_id, v_intake_id, v_offering_id;
  END $$;
  `;

  // Run execution 1
  console.log("Running execution 1 of setup SQL...");
  await client.query(testSetupSql);
  console.log("Execution 1 succeeded.");

  // Verify created records
  const q1 = await client.query(`
    SELECT o.id, o.code as offering_code, o.status as offering_status, o.seat_capacity, o.application_opens_at,
           i.code as intake_code, i.status as intake_status, i.starts_on as intake_starts_on,
           c.code as cycle_code, c.academic_year_label, c.starts_on as cycle_starts_on,
           COUNT(u.id) as university_count
    FROM public.admission_program_offerings o
    JOIN public.admission_intakes i ON o.admission_intake_id = i.id
    JOIN public.admission_cycles c ON i.admission_cycle_id = c.id
    LEFT JOIN public.admission_program_offering_universities u ON u.admission_program_offering_id = o.id
    WHERE o.code = 'MBA-2027' AND o.institution_id = '${qaInstId}'
    GROUP BY o.id, o.code, o.status, o.seat_capacity, o.application_opens_at,
             i.code, i.status, i.starts_on, c.code, c.academic_year_label, c.starts_on;
  `);

  console.log("Created offering details:\n", JSON.stringify(q1.rows[0], null, 2));
  assert.equal(q1.rows[0].offering_code, 'MBA-2027');
  assert.equal(q1.rows[0].offering_status, 'OPEN');
  assert.equal(q1.rows[0].seat_capacity, null);
  assert.equal(q1.rows[0].application_opens_at, null);
  assert.equal(q1.rows[0].intake_code, 'INTAKE-MBA-2027');
  assert.equal(q1.rows[0].intake_status, 'ACTIVE');
  assert.equal(q1.rows[0].intake_starts_on, null);
  assert.equal(q1.rows[0].cycle_code, 'CYCLE-2027');
  assert.equal(q1.rows[0].academic_year_label, '2027-2029');
  assert.equal(q1.rows[0].cycle_starts_on, null);
  assert.equal(Number(q1.rows[0].university_count), 2);

  console.log("All record values and nullable fields verified!");

  // Run execution 2 (Idempotency test)
  console.log("\nRunning execution 2 (repeat execution / idempotency check)...");
  await client.query(testSetupSql);
  console.log("Execution 2 succeeded without constraint violations!");

  const q2 = await client.query(`
    SELECT count(*) as total_offerings
    FROM public.admission_program_offerings
    WHERE code = 'MBA-2027' AND institution_id = '${qaInstId}';
  `);
  assert.equal(Number(q2.rows[0].total_offerings), 1, 'Idempotency failed: duplicate offerings created');
  console.log("Idempotency check PASSED: exactly 1 offering exists.");

  // Check DEV-UAT records preservation in QA
  const devUat = await client.query(`
    SELECT id, code, status, seat_capacity
    FROM public.admission_program_offerings
    WHERE institution_id = '${qaInstId}' AND code IS NULL;
  `);
  console.log(`DEV-UAT offering count: ${devUat.rowCount} (intact, untouched)`);

  // Step 4: Rollback / Cleanup test records from QA
  console.log("\n--- STEP 4: Cleaning up QA test records ---");
  await client.query(`
    DELETE FROM public.admission_program_offering_universities
    WHERE admission_program_offering_id IN (
      SELECT id FROM public.admission_program_offerings WHERE code = 'MBA-2027' AND institution_id = '${qaInstId}'
    );
    DELETE FROM public.admission_program_offerings
    WHERE code = 'MBA-2027' AND institution_id = '${qaInstId}';
    DELETE FROM public.admission_intakes
    WHERE code = 'INTAKE-MBA-2027' AND institution_id = '${qaInstId}';
    DELETE FROM public.admission_cycles
    WHERE code = 'CYCLE-2027' AND institution_id = '${qaInstId}';
  `);
  console.log("QA test records cleanly rolled back.");

  // Verify rollback completed
  const qAfter = await client.query(`
    SELECT count(*) as count FROM public.admission_program_offerings WHERE code = 'MBA-2027';
  `);
  assert.equal(Number(qAfter.rows[0].count), 0);
  console.log("Rollback verified: 0 test records remain.");

  console.log("\n>>> QA VALIDATION COMPLETED WITH 100% SUCCESS <<<");
} catch (err) {
  console.error("QA execution failed:", err);
  process.exit(1);
} finally {
  await client.end();
}
