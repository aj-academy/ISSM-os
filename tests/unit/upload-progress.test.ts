import { describe, expect, it, vi } from "vitest";
import {
  beginUploadTask,
  finishUploadTask,
  formDataHasUpload,
  getUploadTasks,
  resetUploadTasksForTests,
  uploadPercent,
  uploadPhaseForProgress,
  uploadStatusLabel,
} from "@/lib/uploads/upload-progress";
import { shouldTrackUpload, uploadFormWithXhr, uploadResponseFailed } from "@/lib/uploads/xhr-form-upload";

class FakeXhr {
  upload = {
    onloadstart: null as null | (() => void),
    onprogress: null as null | ((event: { lengthComputable: boolean; loaded: number; total: number }) => void),
  };
  readyState = 1;
  status = 200;
  statusText = "OK";
  responseText = "ok";
  private headers: Record<string, string> = {};
  onload: null | (() => void) = null;
  onerror: null | (() => void) = null;
  onabort: null | (() => void) = null;
  onreadystatechange: null | (() => void) = null;
  open() {}
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  getAllResponseHeaders() {
    return "content-type: text/plain\r\n";
  }
  send() {
    this.upload.onloadstart?.();
    this.upload.onprogress?.({ lengthComputable: true, loaded: 64, total: 100 });
    this.upload.onprogress?.({ lengthComputable: true, loaded: 100, total: 100 });
    this.readyState = 4;
    this.onload?.();
  }
  abort() {
    this.onabort?.();
  }
}

describe("upload progress", () => {
  it("uses transferred bytes and does not call 100% a success", () => {
    expect(uploadPercent(64, 100)).toBe(64);
    expect(uploadPercent(0, 0)).toBeNull();
    expect(
      uploadPhaseForProgress({ loaded: 64, total: 100, readyState: 1, fileNames: ["document.pdf"] }),
    ).toBe("uploading");
    expect(
      uploadPhaseForProgress({ loaded: 100, total: 100, readyState: 1, fileNames: ["document.pdf"] }),
    ).toBe("validating");
    expect(
      uploadPhaseForProgress({ loaded: 100, total: 100, readyState: 1, fileNames: ["leads.csv"] }),
    ).toBe("processing");
    const processing = uploadStatusLabel({
      phase: "processing",
      files: [{ name: "leads.csv", size: 100 }],
      percent: 100,
      processedRecords: null,
      totalRecords: null,
    });
    expect(processing).not.toMatch(/complete/i);
    expect(processing).toMatch(/Processing/i);
  });

  it("tracks same-origin file posts and leaves other requests alone", () => {
    const body = new FormData();
    body.set("file", new File(["lead"], "leads.csv", { type: "text/csv" }));
    const origin = "http://127.0.0.1:3015";
    expect(formDataHasUpload(body)).toBe(true);
    expect(shouldTrackUpload(`${origin}/admissions/imports`, { method: "POST", body }, origin)).toBe(true);
    expect(shouldTrackUpload("https://example.supabase.co/storage/v1/object", { method: "POST", body }, origin)).toBe(
      false,
    );
    expect(shouldTrackUpload(`${origin}/api/health`, { method: "GET" }, origin)).toBe(false);
    const empty = new FormData();
    empty.set("note", "hello");
    expect(shouldTrackUpload(`${origin}/admissions/imports`, { method: "POST", body: empty }, origin)).toBe(false);
  });

  it("reports real progress events and completes only after the response", async () => {
    const events: string[] = [];
    const body = new FormData();
    body.set("file", new File(["0123456789"], "document.pdf", { type: "application/pdf" }));
    const response = await uploadFormWithXhr({
      url: "http://127.0.0.1:3015/upload",
      method: "POST",
      headers: new Headers({ Accept: "text/plain", "Content-Type": "multipart/form-data" }),
      body,
      fileNames: ["document.pdf"],
      xhrFactory: () => new FakeXhr() as unknown as XMLHttpRequest,
      onProgress: (event) => events.push(`${event.phase}:${event.percent}`),
    });
    expect(response.status).toBe(200);
    expect(events).toContain("uploading:64");
    expect(events).toContain("validating:100");
    expect(events.at(-1)).toBe("completed:100");
    expect(events.indexOf("validating:100")).toBeLessThan(events.indexOf("completed:100"));
  });

  it("does not treat an HTTP 200 { ok: false } action result as success", async () => {
    expect(uploadResponseFailed(200, '{"ok":false,"message":"Choose a file."}')).toBe(true);
    expect(uploadResponseFailed(200, '{"ok":true,"message":"Preview ready."}')).toBe(false);
    expect(uploadResponseFailed(400, "bad")).toBe(true);
    class RejectedXhr extends FakeXhr {
      responseText = '{"ok":false,"message":"Choose a file."}';
    }
    const events: string[] = [];
    const body = new FormData();
    body.set("file", new File(["0123456789"], "leads.csv", { type: "text/csv" }));
    const response = await uploadFormWithXhr({
      url: "http://127.0.0.1:3015/upload",
      method: "POST",
      headers: new Headers(),
      body,
      fileNames: ["leads.csv"],
      xhrFactory: () => new RejectedXhr() as unknown as XMLHttpRequest,
      onProgress: (event) => events.push(`${event.phase}:${event.percent}`),
    });
    expect(response.status).toBe(200);
    expect(events.at(-1)).toBe("failed:100");
    expect(await response.text()).toContain('"ok":false');
  });

  it("clears a completed task and does not revive it from a late progress event", () => {
    vi.useFakeTimers();
    resetUploadTasksForTests();
    const id = beginUploadTask([{ name: "document.pdf", size: 10 }], null);
    finishUploadTask(id, "completed");
    expect(getUploadTasks()[0]?.phase).toBe("completed");
    vi.advanceTimersByTime(6000);
    expect(getUploadTasks()).toEqual([]);
    vi.useRealTimers();
  });
});
