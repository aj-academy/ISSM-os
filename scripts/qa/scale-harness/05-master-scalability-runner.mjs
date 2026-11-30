/**
 * ISSM-OS CRM Scalability & Benchmark Harness: Master Scalability Runner
 *
 * Progressive database scalability testing orchestrator:
 * - Milestones: 10k, 50k, 2L, 5L, 10L, 25L, 50L leads
 * - Concurrency levels: 10, 25, 50, 100 staff users
 * - Strict storage guardrails: checks available disk space before each progressive stage
 * - Measures Dashboard, Lead Desk, search, pagination, updates, lock contention
 */

import fs from "node:fs";
import { runWorkloadSimulation } from "./03-crm-workload-runner.mjs";
import { run1000RecordImportBenchmark } from "./04-import-1000-db-benchmark.mjs";

export const SCALE_MILESTONES = [
  { scale: 10_000, name: "10K Leads", minStorageRequiredGb: 0.5 },
  { scale: 50_000, name: "50K Leads", minStorageRequiredGb: 2.0 },
  { scale: 200_000, name: "2 Lakh Leads (Immediate Target)", minStorageRequiredGb: 5.0 },
  { scale: 500_000, name: "5 Lakh Leads", minStorageRequiredGb: 10.0 },
  { scale: 1_000_000, name: "10 Lakh Leads", minStorageRequiredGb: 20.0 },
  { scale: 2_500_000, name: "25 Lakh Leads", minStorageRequiredGb: 40.0 },
  { scale: 5_000_000, name: "50 Lakh Leads (Enterprise Goal)", minStorageRequiredGb: 80.0 },
];

export function getAvailableStorageGb(drivePath = "D:/") {
  try {
    const s = fs.statfsSync(drivePath);
    return Number((s.bavail * s.bsize / 1024 / 1024 / 1024).toFixed(2));
  } catch (err) {
    return 0;
  }
}

export async function runProgressiveScalabilityHarness({
  connectionString,
  targetDrive = "D:/",
  maxMilestone = 10_000,
  userAuthorized = false,
}) {
  console.log("================================================================================");
  console.log("ISSM-OS PROGRESSIVE CRM SCALABILITY BENCHMARK HARNESS");
  console.log("================================================================================");

  const availableStorage = getAvailableStorageGb(targetDrive);
  console.log(`Target Storage Drive (${targetDrive}) Free Space: ${availableStorage} GB`);

  if (!userAuthorized) {
    console.log("\n[STORAGE-GUARD] Large-scale seeding paused awaiting CTO resource approval.");
    console.log(`[STORAGE-GUARD] Maximum authorized synthetic testing limit: 10,000 records.`);
  }

  const results = {
    timestamp: new Date().toISOString(),
    availableStorageGb: availableStorage,
    milestonesExecuted: [],
  };

  for (const milestone of SCALE_MILESTONES) {
    if (milestone.scale > maxMilestone) {
      console.log(`\n[MILESTONE] Skipping ${milestone.name} (exceeds authorized maxMilestone: ${maxMilestone})`);
      break;
    }

    if (availableStorage < milestone.minStorageRequiredGb) {
      console.warn(`\n[STORAGE-BLOCKER] Insufficient storage for ${milestone.name}. Required: ${milestone.minStorageRequiredGb} GB, Available: ${availableStorage} GB. Halting progressive run.`);
      results.storageBlocker = {
        milestone: milestone.name,
        requiredGb: milestone.minStorageRequiredGb,
        availableGb: availableStorage,
      };
      break;
    }

    console.log(`\n>>> Executing Milestone: ${milestone.name} <<<`);
    // Run concurrent workloads across 10, 25, 50, 100 workers
    const concurrencyLevels = [10, 25, 50, 100];
    const milestoneResults = { milestone: milestone.name, scale: milestone.scale, workloads: [] };

    for (const c of concurrencyLevels) {
      const workloadRes = await runWorkloadSimulation({
        connectionString,
        concurrency: c,
        durationSeconds: 10,
        simulatedScale: milestone.scale,
      });
      milestoneResults.workloads.push(workloadRes);
    }

    // Run 1,000-record import under this table scale
    const importRes = await run1000RecordImportBenchmark({ connectionString });
    milestoneResults.importBenchmark = importRes;

    results.milestonesExecuted.push(milestoneResults);
  }

  return results;
}
