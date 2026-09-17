import { expect, test } from "@playwright/test";

test("health endpoint returns a safe payload", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const body = await response.json();
  expect(body).toEqual({ status: "ok" });
  expect(JSON.stringify(body)).not.toContain("SUPABASE");
  expect(JSON.stringify(body)).not.toContain("service");
  expect(JSON.stringify(body)).not.toContain("application");
});
