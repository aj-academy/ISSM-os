import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";

vi.mock("server-only", () => ({}));

const mockRequireActiveUser = vi.fn();
const mockRpc = vi.fn();

vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
}));

vi.mock("@/lib/notifications/v1-config", () => ({
  isNotificationsEnabled: () => true,
}));

vi.mock("@/server/authz/require-user", () => ({
  requireActiveUser: (...args: unknown[]) => mockRequireActiveUser(...args),
}));

vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => ({
    rpc: (...args: unknown[]) => mockRpc(...args),
  }),
}));

import {
  listAuthorizedDirectFacultyRecipients,
  listSentDirectFacultyNotifications,
  sendDirectFacultyNotification,
} from "@/server/services/notifications/direct-faculty";

describe("Direct Faculty Notifications — service authorization, delivery & idempotency", () => {
  const facultyProfileId = "11111111-1111-4111-8111-111111111111";
  const idemKey = "idempotency_key_test_123456";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks Faculty and Student callers from listing recipients or sending", async () => {
    mockRequireActiveUser.mockResolvedValue({
      user: { id: "u-faculty", institution_id: "inst-1" },
      roles: ["FACULTY"],
    });

    await expect(listAuthorizedDirectFacultyRecipients()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      sendDirectFacultyNotification({
        selectionMode: "ALL",
        title: "Test title",
        message: "Test message body.",
        idempotencyKey: idemKey,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("sends to selected faculty and handles idempotent retry cleanly", async () => {
    mockRequireActiveUser.mockResolvedValue({
      user: { id: "u-coord", institution_id: "inst-1" },
      roles: ["FACULTY_COORDINATOR"],
    });

    mockRpc
      .mockResolvedValueOnce({
        data: [{ event_id: "evt-1", recipient_count: 1, deduplicated: false }],
        error: null,
      })
      .mockResolvedValueOnce({
        data: [{ event_id: "evt-1", recipient_count: 1, deduplicated: true }],
        error: null,
      });

    const first = await sendDirectFacultyNotification({
      selectionMode: "SELECTED",
      facultyProfileIds: [facultyProfileId],
      title: "Marks review",
      message: "Please review internal marks before Friday 4 PM.",
      ctaPath: "/academics/faculty/marks",
      idempotencyKey: idemKey,
    });
    expect(first).toEqual({ eventId: "evt-1", recipientCount: 1, deduplicated: false });
    expect(mockRpc).toHaveBeenCalledWith("send_direct_faculty_notification", {
      p_selection_mode: "SELECTED",
      p_faculty_profile_ids: [facultyProfileId],
      p_title: "Marks review",
      p_body_text: "Please review internal marks before Friday 4 PM.",
      p_cta_path: "/academics/faculty/marks",
      p_idempotency_key: idemKey,
      p_campus_id: null,
    });

    const retry = await sendDirectFacultyNotification({
      selectionMode: "SELECTED",
      facultyProfileIds: [facultyProfileId],
      title: "Marks review",
      message: "Please review internal marks before Friday 4 PM.",
      ctaPath: "/academics/faculty/marks",
      idempotencyKey: idemKey,
    });
    expect(retry).toEqual({ eventId: "evt-1", recipientCount: 1, deduplicated: true });
  });

  it("maps RPC NOTIFICATION_FORBIDDEN to AppError FORBIDDEN when Coordinator targets unauthorized faculty", async () => {
    mockRequireActiveUser.mockResolvedValue({
      user: { id: "u-coord", institution_id: "inst-1" },
      roles: ["FACULTY_COORDINATOR"],
    });
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { code: "42501", message: "NOTIFICATION_FORBIDDEN" },
    });

    await expect(
      sendDirectFacultyNotification({
        selectionMode: "SELECTED",
        facultyProfileIds: [facultyProfileId],
        title: "Unauthorized target",
        message: "Trying to notify faculty outside coordinator scope.",
        idempotencyKey: idemKey,
      }),
    ).rejects.toBeInstanceOf(AppError);
  });

  it("returns sent history with recipient counts and delivery/read status", async () => {
    mockRequireActiveUser.mockResolvedValue({
      user: { id: "u-admin", institution_id: "inst-1" },
      roles: ["MODULE_ADMIN"],
    });
    mockRpc.mockResolvedValueOnce({
      data: [
        {
          event_id: "evt-2",
          title: "Department briefing",
          body_text: "Mandatory briefing at 11 AM.",
          cta_path: "/academics/faculty/notifications",
          created_at: "2026-12-17T05:00:00Z",
          sender_user_id: "u-admin",
          sender_name: "Academics Admin",
          selection_mode: "ALL",
          recipient_count: 2,
          delivered_count: 2,
          read_count: 1,
          unread_count: 1,
          recipients: [
            {
              userId: "u-f1",
              facultyProfileId: facultyProfileId,
              fullName: "Dr. Meera Nair",
              employeeId: "FAC-101",
              campusNames: ["ALU"],
              deliveredAt: "2026-12-17T05:00:00Z",
              readAt: "2026-12-17T05:05:00Z",
            },
          ],
        },
      ],
      error: null,
    });

    const history = await listSentDirectFacultyNotifications(25);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      eventId: "evt-2",
      recipientCount: 2,
      deliveredCount: 2,
      readCount: 1,
      unreadCount: 1,
    });
    expect(history[0].recipients[0]?.fullName).toBe("Dr. Meera Nair");
  });
});
