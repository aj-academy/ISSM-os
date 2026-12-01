import fs from "node:fs";
import { Client } from "pg";
import {
  initDisposableCluster,
  startDisposableServer,
  getDisposableDbUrl,
} from "./01-disposable-db-manager.mjs";

async function main() {
  console.log("1. Initializing disposable cluster...");
  initDisposableCluster();

  console.log("2. Starting disposable PostgreSQL server...");
  const { pid, port } = await startDisposableServer();
  console.log(`Server started successfully, PID: ${pid}, Port: ${port}`);

  console.log("3. Applying schema.sql...");
  const dbUrl = getDisposableDbUrl();
  const client = new Client({ connectionString: dbUrl });
  await client.connect();

  const idRes = await client.query(
    "SELECT version(), current_user, inet_server_port(), inet_server_addr();"
  );
  console.log("Server Identity:", idRes.rows[0]);

  const sql = fs.readFileSync("D:/disposable-pg-bench/schema.sql", "utf8");
  await client.query(sql);
  console.log("Schema applied successfully!");

  // Seed test institution and counsellors
  const instId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  await client.query(
    `INSERT INTO public.institutions (id, name, slug)
     VALUES ($1, 'ISSM Business School', 'issm')
     ON CONFLICT (id) DO NOTHING;`,
    [instId]
  );

  const counsellors = [
    ["11111111-1111-4111-8111-111111111111", "counsellor1@issm.edu", "Priya Sharma"],
    ["22222222-2222-4222-8222-222222222222", "counsellor2@issm.edu", "Rahul Verma"],
    ["33333333-3333-4333-8333-333333333333", "counsellor3@issm.edu", "Ananya Patel"],
    ["44444444-4444-4444-8444-444444444444", "counsellor4@issm.edu", "Karthik Reddy"],
    ["55555555-5555-4555-8555-555555555555", "counsellor5@issm.edu", "Sneha Nair"],
  ];

  for (const [uid, email, name] of counsellors) {
    await client.query(
      `INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING;`,
      [uid, email]
    );
    await client.query(
      `INSERT INTO public.users (id, institution_id, email, full_name)
       VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING;`,
      [uid, instId, email, name]
    );
  }

  // Seed default lead sources
  const sources = [
    ["DIRECT_ENQUIRY", "Direct Website Enquiry"],
    ["META_LEAD_ADS", "Meta Facebook/Instagram Ads"],
    ["GOOGLE_SEARCH", "Google Paid Search"],
    ["WALK_IN", "Campus Walk-in"],
    ["EDUCATION_FAIR", "Education Fair 2026"],
  ];

  for (const [code, label] of sources) {
    await client.query(
      `INSERT INTO public.admission_lead_sources (institution_id, code, label)
       VALUES ($1, $2, $3)
       ON CONFLICT (institution_id, code) DO NOTHING;`,
      [instId, code, label]
    );
  }

  const tableCheck = await client.query(
    "SELECT count(*)::int as cnt FROM information_schema.tables WHERE table_schema = 'public';"
  );
  const indexCheck = await client.query(
    "SELECT count(*)::int as cnt FROM pg_indexes WHERE tablename = 'admission_leads';"
  );
  console.log("Public tables count:", tableCheck.rows[0].cnt);
  console.log("Indexes on admission_leads count:", indexCheck.rows[0].cnt);

  await client.end();
  console.log("Environment setup and verified ready!");
}

main().catch((err) => {
  console.error("FAILED:", err);
  process.exit(1);
});
