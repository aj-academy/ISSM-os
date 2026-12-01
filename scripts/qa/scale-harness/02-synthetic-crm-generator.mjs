/**
 * ISSM-OS CRM Scalability & Benchmark Harness: Synthetic CRM Generator
 *
 * Generates realistic distributions of:
 * - Deterministic synthetic leads
 * - Counsellor assignments (80% assigned across N counsellors, 20% unassigned)
 * - Status distributions (NEW, CONTACTED, FOLLOW_UP, QUALIFIED, CONVERTED)
 * - Follow-up schedules (15% overdue, 25% today, 40% future, 20% none)
 * - Canonical mobile numbers and search variations
 */

import { randomUUID } from "node:crypto";

export const TEST_INSTITUTION_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const TEST_COUNSELLORS = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
  "44444444-4444-4444-8444-444444444444",
  "55555555-5555-4555-8555-555555555555",
];

export const STATUS_WEIGHTS = [
  { status: "NEW", weight: 35 },
  { status: "CONTACTED", weight: 25 },
  { status: "FOLLOW_UP", weight: 20 },
  { status: "QUALIFIED", weight: 12 },
  { status: "CONVERTED", weight: 8 },
];

export function canonicalMobile(raw) {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  return digits.slice(-10);
}

export function generateSyntheticLead(index, baseDate = new Date()) {
  const id = randomUUID();
  const leadNum = `LEAD-${String(index).padStart(8, "0")}`;
  const firstNames = ["Aarav", "Vivaan", "Aditya", "Vihaan", "Arjun", "Sai", "Reyansh", "Ayaan", "Krishna", "Ishaan", "Diya", "Saanvi", "Ananya", "Aadhya", "Pari"];
  const lastNames = ["Sharma", "Verma", "Patel", "Reddy", "Nair", "Iyer", "Kumar", "Singh", "Gupta", "Rao", "Joshi", "Mehta", "Chopra", "Das", "Bhat"];
  
  const firstName = firstNames[index % firstNames.length];
  const lastName = lastNames[Math.floor(index / firstNames.length) % lastNames.length];
  const middleName = index % 3 === 0 ? "Kumar" : null;
  const rawMobile = `+91 9${String(100000000 + (index % 899999999)).slice(0, 9)}`;
  const mobile = canonicalMobile(rawMobile);
  const email = `student_${index}@test-crm-synthetic.issm.edu`;

  // Status selection
  const mod100 = index % 100;
  let status = "NEW";
  let accum = 0;
  for (const item of STATUS_WEIGHTS) {
    accum += item.weight;
    if (mod100 < accum) {
      status = item.status;
      break;
    }
  }

  // Counsellor assignment (20% unassigned, 80% assigned across counsellors)
  let assignedToUserId = null;
  if (index % 5 !== 0) {
    assignedToUserId = TEST_COUNSELLORS[index % TEST_COUNSELLORS.length];
  }

  // Follow-up dates
  let nextFollowUpAt = null;
  const followUpMod = index % 10;
  if (followUpMod < 2) {
    // Overdue (yesterday or older)
    nextFollowUpAt = new Date(baseDate.getTime() - (followUpMod + 1) * 86400000).toISOString();
  } else if (followUpMod < 5) {
    // Today
    nextFollowUpAt = new Date(baseDate.getTime() + 3600000).toISOString();
  } else if (followUpMod < 8) {
    // Future (next week)
    nextFollowUpAt = new Date(baseDate.getTime() + (followUpMod - 3) * 86400000).toISOString();
  }

  // Created timestamp: progressively distributed over past 90 days
  const createdAt = new Date(baseDate.getTime() - (index % 90) * 86400000 - (index % 86400) * 1000).toISOString();

  const SOURCES = ["DIRECT_ENQUIRY", "META_LEAD_ADS", "GOOGLE_SEARCH", "WALK_IN", "EDUCATION_FAIR"];
  const source = SOURCES[index % SOURCES.length];

  return {
    id,
    institution_id: TEST_INSTITUTION_ID,
    lead_number: leadNum,
    first_name: firstName,
    middle_name: middleName,
    last_name: lastName,
    email,
    mobile: rawMobile,
    mobile_canonical: mobile,
    status,
    source,
    assigned_to_user_id: assignedToUserId,
    next_follow_up_at: nextFollowUpAt,
    created_at: createdAt,
    updated_at: createdAt,
    deleted_at: null,
  };
}

export function generateSyntheticBatch(count, startIndex = 1) {
  const leads = [];
  const now = new Date();
  for (let i = 0; i < count; i++) {
    leads.push(generateSyntheticLead(startIndex + i, now));
  }
  return leads;
}
