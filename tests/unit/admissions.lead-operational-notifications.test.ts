import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const INST_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OWNER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ACTOR_A = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const LEAD_ID = "33333333-3333-4333-8333-333333333333";
const BATCH_ID = "44444444-4444-4444-8444-444444444444";
const SUBMISSION_ID = "55555555-5555-4555-8555-555555555555";

describe("Lead operational notifications (P0 unified)", () => {
  const origMaster = process.env.ISSM_NOTIFICATIONS_ENABLED;

  beforeEach(() => {
    vi.resetModules();
    process.env.ISSM_NOTIFICATIONS_ENABLED = "true";
  });

  afterEach(() => {
    process.env.ISSM_NOTIFICATIONS_ENABLED = origMaster;
    vi.restoreAllMocks();
  });

  function thenableData(data: unknown) {
    const result = { data, error: null };
    const api: Record<string, unknown> = {
      then: (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve),
      maybeSingle: async () => ({
        data: Array.isArray(data) ? (data[0] ?? null) : data,
        error: null,
      }),
      in: () => thenableData(data),
      is: () => thenableData(data),
      eq: () => thenableData(data),
      order: () => thenableData(data),
      limit: () => thenableData(data),
      not: () => thenableData(data),
    };
    return api;
  }

  function mockService(overrides: {
    lead?: Record<string, unknown> | null;
    admins?: string[];
    ownerActive?: boolean;
    userNames?: Record<string, string>;
  }) {
    const admins = overrides.admins ?? [ADMIN_ID];
    const lead =
      overrides.lead === null
        ? null
        : (overrides.lead ?? {
            id: LEAD_ID,
            lead_number: "ISSM-L-9",
            assigned_to_user_id: OWNER_B,
            scope_id: null,
            first_name: "Riya",
            last_name: "Shah",
            deleted_at: null,
          });
    const ownerActive = overrides.ownerActive !== false;
    const names = overrides.userNames ?? {
      [ADMIN_ID]: "Admissions Admin",
      [OWNER_B]: "Counsellor B",
      [ACTOR_A]: "Counsellor A",
    };

    return {
      from: (table: string) => {
        if (table === "admission_leads") {
          return {
            select: () => thenableData(lead ? [lead] : []),
          };
        }
        if (table === "admissions_staff_memberships") {
          return {
            select: () => ({
              eq: (_c1: string, v1: string) => ({
                eq: (_c2: string, v2: string) => ({
                  // Staff recipient roles: ...eq(institution).eq(status).in(role_code, [...])
                  in: () => thenableData(admins.map((user_id) => ({ user_id }))),
                  eq: (_c3: string, v3: string) => {
                    // Owner eligibility: ...eq(user_id).eq(status)
                    if (v2 === OWNER_B || v3 === OWNER_B || v1 === OWNER_B) {
                      return thenableData(ownerActive ? [{ user_id: OWNER_B }] : []);
                    }
                    // Admin list: role_code ADMISSIONS_ADMIN
                    return thenableData(admins.map((user_id) => ({ user_id })));
                  },
                  // Some paths stop after 2 eqs (should not for our helpers)
                  then: (resolve: (v: unknown) => unknown) =>
                    Promise.resolve({
                      data: admins.map((user_id) => ({ user_id })),
                      error: null,
                    }).then(resolve),
                }),
              }),
            }),
          };
        }
        if (table === "user_module_roles" || table === "user_roles") {
          return { select: () => thenableData([]) };
        }
        if (table === "users") {
          return {
            select: (cols: string) => ({
              eq: (_col: string, value: string) => ({
                maybeSingle: async () => {
                  if (String(cols).includes("status")) {
                    return {
                      data: {
                        id: value,
                        status: ownerActive || value !== OWNER_B ? "ACTIVE" : "SUSPENDED",
                        institution_id: INST_ID,
                      },
                      error: null,
                    };
                  }
                  return {
                    data: { full_name: names[value] ?? null, email: `${value}@issm.test` },
                    error: null,
                  };
                },
              }),
            }),
          };
        }
        if (table === "admission_lead_import_rows") {
          return {
            select: () => thenableData([
              {
                status: "ACCEPTED",
                created_lead_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
                assigned_to_user_id: null,
              },
              {
                status: "SKIPPED",
                created_lead_id: LEAD_ID,
                assigned_to_user_id: OWNER_B,
              },
            ]),
          };
        }
        if (table === "admission_lead_sources") {
          return { select: () => thenableData([]) };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };
  }

  it("notifies admin + assigned owner for internal duplicate (Counsellor A → Counsellor B lead)", async () => {
    const dispatches: Array<Record<string, unknown>> = [];
    vi.doMock("@/server/services/notifications/service", () => ({
      dispatchNotificationEvent: async (input: Record<string, unknown>) => {
        dispatches.push(input);
        return {
          skipped: false,
          createdNotificationCount: 1,
          queuedPushCount: 0,
          realtimeSentCount: 1,
        };
      },
    }));
    vi.doMock("@/server/db/service-role-client", () => ({
      createServiceRoleClient: () => mockService({}),
    }));

    const { notifyDuplicateLeadDetected } = await import(
      "@/server/services/notifications/lead-operational-notifications"
    );
    const result = await notifyDuplicateLeadDetected({
      institutionId: INST_ID,
      existingLeadId: LEAD_ID,
      duplicateSubmissionId: SUBMISSION_ID,
      actorUserId: ACTOR_A,
      origin: "INTERNAL",
      duplicateType: "OTHER",
      matchReason: "STAFF_MANUAL_DUPLICATE:DUPLICATE",
      sourceCode: "WALK_IN",
      vendorLabel: `STAFF:${ACTOR_A}`,
    });

    expect(result.notified).toBe(true);
    expect(dispatches).toHaveLength(2);
    const owner = dispatches.find((d) => (d.recipientUserIds as string[]).includes(OWNER_B));
    const admin = dispatches.find((d) => (d.recipientUserIds as string[]).includes(ADMIN_ID));
    expect(owner).toMatchObject({
      eventType: "DUPLICATE_LEAD_DETECTED",
      title: "Duplicate Lead Detected",
    });
    expect(String(owner?.bodyText)).toContain("Counsellor A");
    expect(admin).toMatchObject({
      eventType: "DUPLICATE_LEAD_DETECTED",
      title: "Duplicate Lead Detected",
    });
    // External parties never appear as recipients.
    const allRecipients = dispatches.flatMap((d) => d.recipientUserIds as string[]);
    expect(allRecipients.every((id) => [ADMIN_ID, OWNER_B].includes(id))).toBe(true);
  });

  it("notifies admin + owner for Collegedunia duplicate without notifying the vendor", async () => {
    const dispatches: Array<Record<string, unknown>> = [];
    vi.doMock("@/server/services/notifications/service", () => ({
      dispatchNotificationEvent: async (input: Record<string, unknown>) => {
        dispatches.push(input);
        return {
          skipped: false,
          createdNotificationCount: 1,
          queuedPushCount: 0,
          realtimeSentCount: 1,
        };
      },
    }));
    vi.doMock("@/server/db/service-role-client", () => ({
      createServiceRoleClient: () => mockService({}),
    }));

    const { notifyDuplicateLeadDetected } = await import(
      "@/server/services/notifications/lead-operational-notifications"
    );
    await notifyDuplicateLeadDetected({
      institutionId: INST_ID,
      existingLeadId: LEAD_ID,
      duplicateSubmissionId: SUBMISSION_ID,
      origin: "EXTERNAL",
      duplicateType: "VENDOR",
      sourceCode: "COLLEGEDUNIA",
      vendorLabel: "Collegedunia",
      intakeEventId: "66666666-6666-4666-8666-666666666666",
    });

    expect(dispatches).toHaveLength(2);
    const owner = dispatches.find((d) => (d.recipientUserIds as string[]).includes(OWNER_B));
    expect(owner).toMatchObject({
      title: "Existing Lead Received Again",
    });
    expect(String(owner?.bodyText)).toContain("Collegedunia");
    expect(JSON.stringify(dispatches)).not.toMatch(/collegedunia@|vendor@/i);
  });

  it("notifies admin only when existing lead is unassigned", async () => {
    const dispatches: Array<Record<string, unknown>> = [];
    vi.doMock("@/server/services/notifications/service", () => ({
      dispatchNotificationEvent: async (input: Record<string, unknown>) => {
        dispatches.push(input);
        return {
          skipped: false,
          createdNotificationCount: 1,
          queuedPushCount: 0,
          realtimeSentCount: 1,
        };
      },
    }));
    vi.doMock("@/server/db/service-role-client", () => ({
      createServiceRoleClient: () =>
        mockService({
          lead: {
            id: LEAD_ID,
            lead_number: "ISSM-L-9",
            assigned_to_user_id: null,
            scope_id: null,
            first_name: "Riya",
            last_name: "Shah",
            deleted_at: null,
          },
        }),
    }));

    const { notifyDuplicateLeadDetected } = await import(
      "@/server/services/notifications/lead-operational-notifications"
    );
    await notifyDuplicateLeadDetected({
      institutionId: INST_ID,
      existingLeadId: LEAD_ID,
      duplicateSubmissionId: SUBMISSION_ID,
      origin: "EXTERNAL",
      duplicateType: "INTEGRATION",
      sourceCode: "WEBSITE",
      vendorLabel: "ISSM Website",
    });

    expect(dispatches).toHaveLength(1);
    expect(dispatches[0].recipientUserIds).toEqual([ADMIN_ID]);
  });

  it("notifies admin only when assigned owner is inactive", async () => {
    const dispatches: Array<Record<string, unknown>> = [];
    vi.doMock("@/server/services/notifications/service", () => ({
      dispatchNotificationEvent: async (input: Record<string, unknown>) => {
        dispatches.push(input);
        return {
          skipped: false,
          createdNotificationCount: 1,
          queuedPushCount: 0,
          realtimeSentCount: 1,
        };
      },
    }));
    vi.doMock("@/server/db/service-role-client", () => ({
      createServiceRoleClient: () => mockService({ ownerActive: false }),
    }));

    const { notifyDuplicateLeadDetected } = await import(
      "@/server/services/notifications/lead-operational-notifications"
    );
    await notifyDuplicateLeadDetected({
      institutionId: INST_ID,
      existingLeadId: LEAD_ID,
      duplicateSubmissionId: SUBMISSION_ID,
      origin: "INTERNAL",
      actorUserId: ACTOR_A,
      duplicateType: "OTHER",
    });

    expect(dispatches).toHaveLength(1);
    expect(dispatches[0].recipientUserIds).toEqual([ADMIN_ID]);
  });

  it("suppresses per-row import duplicate notifications for batch aggregation", async () => {
    const dispatches: Array<Record<string, unknown>> = [];
    vi.doMock("@/server/services/notifications/service", () => ({
      dispatchNotificationEvent: async (input: Record<string, unknown>) => {
        dispatches.push(input);
        return {
          skipped: false,
          createdNotificationCount: 1,
          queuedPushCount: 0,
          realtimeSentCount: 1,
        };
      },
    }));
    vi.doMock("@/server/db/service-role-client", () => ({
      createServiceRoleClient: () => mockService({}),
    }));

    const { notifyDuplicateLeadDetected } = await import(
      "@/server/services/notifications/lead-operational-notifications"
    );
    const result = await notifyDuplicateLeadDetected({
      institutionId: INST_ID,
      existingLeadId: LEAD_ID,
      duplicateType: "IMPORT",
      importBatchId: BATCH_ID,
      origin: "IMPORT",
    });
    expect(result).toEqual({ notified: false, reason: "DEFERRED_TO_BATCH_SUMMARY" });
    expect(dispatches).toHaveLength(0);
  });

  it("aggregates import batch notifications for admin and concerned counsellor", async () => {
    const dispatches: Array<Record<string, unknown>> = [];
    vi.doMock("@/server/services/notifications/service", () => ({
      dispatchNotificationEvent: async (input: Record<string, unknown>) => {
        dispatches.push(input);
        return {
          skipped: false,
          createdNotificationCount: 1,
          queuedPushCount: 0,
          realtimeSentCount: 1,
        };
      },
    }));
    vi.doMock("@/server/db/service-role-client", () => ({
      createServiceRoleClient: () => mockService({}),
    }));

    const { notifyImportBatchLeadSummary } = await import(
      "@/server/services/notifications/lead-operational-notifications"
    );
    const ownerLeadId = "11111111-1111-4111-8111-111111111111";
    const result = await notifyImportBatchLeadSummary({
      institutionId: INST_ID,
      batchId: BATCH_ID,
      sourceFilename: "collegedunia-week.xlsx",
      uploadedByUserId: ACTOR_A,
      acceptedNewLeads: 850,
      existingUniqueLeads: 150,
      existingByOwner: { [OWNER_B]: 70 },
      existingLeadIdsByOwner: { [OWNER_B]: [ownerLeadId] },
      newAssignedByOwner: {},
      failedRows: 0,
    });

    expect(result.notified).toBe(true);
    expect(dispatches).toHaveLength(2);
    const admin = dispatches.find((d) => (d.recipientUserIds as string[]).includes(ADMIN_ID));
    const owner = dispatches.find((d) => (d.recipientUserIds as string[]).includes(OWNER_B));
    expect(admin).toMatchObject({
      eventType: "IMPORT_LEAD_SUMMARY",
      title: "Lead Import Summary",
      dedupeKey: `import-admin:${BATCH_ID}`,
    });
    expect(String(admin?.bodyText)).toContain("850 new");
    expect(String(admin?.bodyText)).toContain("150 existing");
    expect(owner).toMatchObject({
      eventType: "IMPORT_LEAD_SUMMARY",
      dedupeKey: `import-owner:${BATCH_ID}:${OWNER_B}`,
      targetType: "ADMISSION_LEAD",
      targetId: ownerLeadId,
    });
    expect(String(owner?.bodyText)).toContain("70 existing");
    expect(String(owner?.ctaPath)).toContain(`ids=${ownerLeadId}`);
    expect(String(owner?.ctaPath)).toContain("createdPreset=ALL");
    expect(String(owner?.ctaPath)).not.toBe("/admissions/leads");
  });

  it("notifies the Admissions Admin inbox when the creating admin is the only recipient", async () => {
    const dispatch = vi.fn(async () => ({
      skipped: false, createdNotificationCount: 1, queuedPushCount: 0, realtimeSentCount: 0,
    }));
    vi.doMock("@/server/services/notifications/service", () => ({ dispatchNotificationEvent: dispatch }));
    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );
    await dispatchNotificationsForAdmissionDomainEvent({
      institution_id: INST_ID,
      event_type: "LEAD_CREATED",
      aggregate_id: LEAD_ID,
      payload: { lead_id: LEAD_ID },
    } as never, {
      service: mockService({
        lead: {
          id: LEAD_ID,
          source: "WALK_IN",
          created_by: ADMIN_ID,
          external_form_or_campaign: "STAFF_MANUAL",
        },
      }) as never,
    });
    expect(dispatch).toHaveBeenCalledOnce();
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      eventType: "NEW_LEAD_RECEIVED",
      recipientUserIds: [ADMIN_ID],
      dedupeKey: `lead:${LEAD_ID}`,
      title: "New Lead Added",
      bodyText: expect.stringMatching(/Added BY - Admissions Admin[\s\S]*Source:/),
    }), expect.anything());
  });

  it("never selects non-existent is_test column on LEAD_CREATED and avoids false scope_id fallback", async () => {
    const dispatch = vi.fn(async () => ({
      skipped: false, createdNotificationCount: 1, queuedPushCount: 0, realtimeSentCount: 1,
    }));
    vi.doMock("@/server/services/notifications/service", () => ({ dispatchNotificationEvent: dispatch }));
    const selectColsHistory: string[] = [];
    const scopeId = "f5bac39f-9cba-4572-b013-f2a72c270669";
    const service = mockService({});
    const origFrom = service.from;
    const wrappedService = {
      ...service,
      from: (table: string) => {
        if (table === "admission_leads") {
          return {
            select: (cols: string) => {
              selectColsHistory.push(cols);
              return {
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => {
                      if (cols.includes("is_test")) {
                        return {
                          data: null,
                          error: { code: "42703", message: "column admission_leads.is_test does not exist" },
                        };
                      }
                      return {
                        data: {
                          id: LEAD_ID,
                          lead_number: "ISSM-LEAD-2026-001313",
                          source: "OTHER",
                          external_provider: null,
                          external_form_or_campaign: "STAFF_MANUAL",
                          created_by: ADMIN_ID,
                          first_name: "trail",
                          last_name: "test",
                          assigned_to_user_id: ADMIN_ID,
                          scope_id: scopeId,
                          deleted_at: null,
                        },
                        error: null,
                      };
                    },
                  }),
                }),
              };
            },
          };
        }
        return origFrom(table);
      },
    };

    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );
    const res = await dispatchNotificationsForAdmissionDomainEvent({
      id: "84c2a733-1e53-4c99-85ad-82b56163b7e2",
      institution_id: INST_ID,
      event_type: "LEAD_CREATED",
      event_key: `LEAD_CREATED:${LEAD_ID}`,
      aggregate_type: "ADMISSION_LEAD",
      aggregate_id: LEAD_ID,
      payload: { lead_id: LEAD_ID },
      occurred_at: "2026-12-03T09:38:13.303946+00:00",
      scope_id: null,
    } as never, { service: wrappedService as never });

    expect(selectColsHistory).toHaveLength(1);
    expect(selectColsHistory[0]).not.toContain("is_test");
    expect(selectColsHistory[0]).toContain("scope_id");
    expect(res).toMatchObject({ createdNotificationCount: 1 });
    expect(dispatch).toHaveBeenCalledOnce();
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      eventType: "NEW_LEAD_RECEIVED",
      scopeId,
      recipientUserIds: [ADMIN_ID],
      title: "New Lead Added",
    }), expect.anything());
  });

  it("suppresses LEAD_ASSIGNED on self-claim within 120s while dispatching to a distinct assignee", async () => {
    const dispatch = vi.fn(async () => ({
      skipped: false, createdNotificationCount: 1, queuedPushCount: 0, realtimeSentCount: 1,
    }));
    vi.doMock("@/server/services/notifications/service", () => ({ dispatchNotificationEvent: dispatch }));
    const scopeId = "f5bac39f-9cba-4572-b013-f2a72c270669";
    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );

    const selfClaimRes = await dispatchNotificationsForAdmissionDomainEvent({
      id: "3addb93c-2f7d-480e-836d-1c93c1863329",
      institution_id: INST_ID,
      event_type: "LEAD_ASSIGNED",
      event_key: `LEAD_ASSIGNED:${LEAD_ID}:${ADMIN_ID}:252678`,
      aggregate_type: "ADMISSION_LEAD",
      aggregate_id: LEAD_ID,
      payload: { lead_id: LEAD_ID, new_owner_user_id: ADMIN_ID, previous_owner_user_id: null },
      occurred_at: "2026-12-03T09:39:27.293552+00:00",
      scope_id: scopeId,
    } as never, {
      service: mockService({
        lead: {
          id: LEAD_ID,
          lead_number: "ISSM-LEAD-2026-001313",
          assigned_to_user_id: ADMIN_ID,
          created_by: ADMIN_ID,
          created_at: "2026-12-03T09:38:13.303946+00:00",
          external_provider: null,
          scope_id: scopeId,
          deleted_at: null,
        },
      }) as never,
    });
    expect(selfClaimRes).toBeNull();
    expect(dispatch).not.toHaveBeenCalled();

    const assignedOtherRes = await dispatchNotificationsForAdmissionDomainEvent({
      id: "44444444-2f7d-480e-836d-1c93c1863329",
      institution_id: INST_ID,
      event_type: "LEAD_ASSIGNED",
      event_key: `LEAD_ASSIGNED:${LEAD_ID}:${OWNER_B}:252679`,
      aggregate_type: "ADMISSION_LEAD",
      aggregate_id: LEAD_ID,
      payload: { lead_id: LEAD_ID, new_owner_user_id: OWNER_B, previous_owner_user_id: null },
      occurred_at: "2026-12-03T09:38:23.000Z",
      scope_id: scopeId,
    } as never, {
      service: mockService({
        lead: {
          id: LEAD_ID,
          lead_number: "ISSM-LEAD-2026-001313",
          assigned_to_user_id: OWNER_B,
          created_by: ADMIN_ID,
          created_at: "2026-12-03T09:38:13.000Z",
          external_provider: null,
          scope_id: scopeId,
          deleted_at: null,
        },
      }) as never,
    });
    expect(assignedOtherRes).toMatchObject({ createdNotificationCount: 1 });
    expect(dispatch).toHaveBeenCalledOnce();
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      eventType: "LEAD_ASSIGNED",
      recipientUserIds: [OWNER_B],
      scopeId,
    }), expect.anything());
  });

  it("skips NEW_LEAD_RECEIVED for MANUAL_IMPORT domain events (batch summary owns bulk)", async () => {
    const dispatches: Array<Record<string, unknown>> = [];
    vi.doMock("@/server/services/notifications/service", () => ({
      dispatchNotificationEvent: async (input: Record<string, unknown>) => {
        dispatches.push(input);
        return {
          skipped: false,
          createdNotificationCount: 1,
          queuedPushCount: 0,
          realtimeSentCount: 1,
        };
      },
    }));

    const mockServiceForDomain = {
      from: (table: string) => {
        if (table === "admission_leads") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: LEAD_ID,
                      lead_number: "ISSM-L-1",
                      source: "MANUAL_IMPORT",
                      external_provider: "MANUAL_IMPORT",
                      deleted_at: null,
                      scope_id: null,
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected ${table}`);
      },
    };

    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );
    const result = await dispatchNotificationsForAdmissionDomainEvent(
      {
        id: "77777777-7777-4777-8777-777777777777",
        institution_id: INST_ID,
        event_type: "LEAD_CREATED",
        event_key: `LEAD_CREATED:${LEAD_ID}`,
        aggregate_type: "ADMISSION_LEAD",
        aggregate_id: LEAD_ID,
        payload: { lead_id: LEAD_ID },
        occurred_at: new Date().toISOString(),
        scope_id: null,
      } as never,
      { service: mockServiceForDomain as never },
    );
    expect(result).toBeNull();
    expect(dispatches).toHaveLength(0);
  });

  it("resolves Admissions Admin plus Module Admin and GSA for external ownership alerts", async () => {
    const GSA_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
    const MODULE_ADMIN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
    const queried: string[] = [];
    vi.doMock("@/server/services/notifications/service", () => ({
      dispatchNotificationEvent: async () => ({
        skipped: false,
        createdNotificationCount: 0,
        queuedPushCount: 0,
        realtimeSentCount: 0,
      }),
    }));
    vi.doMock("@/server/db/service-role-client", () => ({
      createServiceRoleClient: () => ({
        from: (table: string) => {
          queried.push(table);
          if (table === "admissions_staff_memberships") {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    in: () =>
                      Promise.resolve({
                        data: [{ user_id: ADMIN_ID }],
                        error: null,
                      }),
                    eq: () =>
                      Promise.resolve({
                        data: [{ user_id: ADMIN_ID }],
                        error: null,
                      }),
                  }),
                }),
              }),
            };
          }
          if (table === "user_module_roles") {
            return {
              select: (cols: string) => {
                expect(cols).not.toContain("module_code");
                expect(cols).not.toContain("role_code");
                expect(cols).toContain("modules!inner(code)");
                expect(cols).toContain("roles!inner(code)");
                return {
                  eq: () => ({
                    eq: () =>
                      Promise.resolve({
                        data: [
                          {
                            user_id: MODULE_ADMIN_ID,
                            modules: { code: "ADMISSIONS" },
                            roles: { code: "MODULE_ADMIN" },
                          },
                        ],
                        error: null,
                      }),
                  }),
                };
              },
            };
          }
          if (table === "user_roles") {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: () =>
                      Promise.resolve({
                        data: [
                          {
                            user_id: GSA_ID,
                            users: { institution_id: INST_ID, status: "ACTIVE" },
                            roles: { code: "GLOBAL_SUPER_ADMIN" },
                          },
                        ],
                        error: null,
                      }),
                  }),
                }),
              }),
            };
          }
          throw new Error(`Unexpected table ${table}`);
        },
      }),
    }));

    const { resolveAdmissionsAdminRecipientIds } = await import(
      "@/server/services/notifications/lead-operational-notifications"
    );
    const ids = await resolveAdmissionsAdminRecipientIds(INST_ID);
    expect(ids.sort()).toEqual([ADMIN_ID, GSA_ID, MODULE_ADMIN_ID].sort());
    expect(queried).toContain("admissions_staff_memberships");
    expect(queried).toContain("user_module_roles");
    expect(queried).toContain("user_roles");
  });

  it("exposes DUPLICATE_LEAD_DETECTED and IMPORT_LEAD_SUMMARY in v1 config", async () => {
    const {
      ADMISSIONS_NOTIFICATION_EVENT_TYPES,
      categoryForEventType,
      safePushCopyForEvent,
    } = await import("@/lib/notifications/v1-config");
    expect(ADMISSIONS_NOTIFICATION_EVENT_TYPES).toContain("DUPLICATE_LEAD_DETECTED");
    expect(ADMISSIONS_NOTIFICATION_EVENT_TYPES).toContain("IMPORT_LEAD_SUMMARY");
    expect(ADMISSIONS_NOTIFICATION_EVENT_TYPES).toContain("LEAD_DELETED");
    expect(categoryForEventType("DUPLICATE_LEAD_DETECTED")).toBe("ADMISSIONS_LEADS");
    expect(categoryForEventType("LEAD_DELETED")).toBe("ADMISSIONS_LEADS");
    const push = safePushCopyForEvent("DUPLICATE_LEAD_DETECTED");
    expect(push.body.toLowerCase()).not.toMatch(/@|mobile|phone|\d{10}/);
    const deletedPush = safePushCopyForEvent("LEAD_DELETED");
    expect(deletedPush.body.toLowerCase()).not.toMatch(/@|mobile|phone|\d{10}/);
  });
});

describe("Lead operational notification migration", () => {
  it("extends notification_events_key_check with duplicate and import summary keys", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const sql = readFileSync(
      join(
        process.cwd(),
        "supabase/migrations/20261130180000_admissions_lead_operational_notification_events.sql",
      ),
      "utf8",
    );
    expect(sql).toContain("DUPLICATE_LEAD_DETECTED");
    expect(sql).toContain("IMPORT_LEAD_SUMMARY");
    expect(sql).toMatch(/drop constraint if exists notification_events_key_check/i);
    expect(sql).toMatch(/add constraint notification_events_key_check/i);
  });
});
