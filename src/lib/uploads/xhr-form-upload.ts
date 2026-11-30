import {
  beginUploadTask,
  filesFromFormData,
  finishUploadTask,
  formDataHasUpload,
  updateUploadTask,
  uploadPercent,
  uploadPhaseForProgress,
  type UploadProgressSnapshot,
} from "@/lib/uploads/upload-progress";

const BROWSER_OWNED_HEADERS = new Set([
  "accept-charset",
  "accept-encoding",
  "access-control-request-headers",
  "access-control-request-method",
  "connection",
  "content-length",
  "cookie",
  "cookie2",
  "date",
  "dnt",
  "expect",
  "host",
  "keep-alive",
  "origin",
  "referer",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "via",
]);

export function resolveRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

export function isSameOriginUrl(url: string, origin: string): boolean {
  try {
    return new URL(url, origin).origin === origin;
  } catch {
    return false;
  }
}

export function shouldTrackUpload(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  origin: string,
): boolean {
  if (!formDataHasUpload(init?.body)) return false;
  if (init?.redirect === "manual" || init?.mode === "no-cors") return false;
  const method = (init?.method ?? "POST").toUpperCase();
  if (method === "GET" || method === "HEAD") return false;
  return isSameOriginUrl(resolveRequestUrl(input), origin);
}

/** HTTP errors and serialized `{ ok: false }` action results are not a successful upload. */
export function uploadResponseFailed(status: number, body: string): boolean {
  if (status < 200 || status >= 400) return true;
  return /"ok"\s*:\s*false\b/.test(body.slice(0, 200_000));
}

function headersFromXhr(xhr: XMLHttpRequest): Headers {
  const headers = new Headers();
  const raw = xhr.getAllResponseHeaders();
  if (!raw) return headers;
  for (const line of raw.trim().split(/[\r\n]+/)) {
    const index = line.indexOf(":");
    if (index <= 0) continue;
    const name = line.slice(0, index).trim();
    const value = line.slice(index + 1).trim();
    if (name) headers.append(name, value);
  }
  return headers;
}

export function uploadFormWithXhr(options: {
  url: string;
  method: string;
  headers: Headers;
  body: FormData;
  signal?: AbortSignal | null;
  fileNames: string[];
  xhrFactory?: () => XMLHttpRequest;
  onProgress?: (snapshot: UploadProgressSnapshot) => void;
}): Promise<Response> {
  return new Promise((resolve, reject) => {
    const xhr = (options.xhrFactory ?? (() => new XMLHttpRequest()))();
    let loaded = 0;
    let total: number | null = null;
    let terminal: UploadProgressSnapshot["phase"] | null = null;

    const report = (readyState: number) => {
      const phase = uploadPhaseForProgress({
        loaded,
        total,
        readyState,
        fileNames: options.fileNames,
        terminal,
      });
      options.onProgress?.({
        phase,
        loaded,
        total,
        percent: uploadPercent(loaded, total),
      });
    };

    xhr.open((options.method || "POST").toUpperCase(), options.url, true);
    xhr.withCredentials = true;
    options.headers.forEach((value, key) => {
      if (key.toLowerCase() === "content-type") return;
      if (BROWSER_OWNED_HEADERS.has(key.toLowerCase())) return;
      try {
        xhr.setRequestHeader(key, value);
      } catch {
        // The browser owns this header. The multipart body still sends.
      }
    });

    xhr.upload.onloadstart = () => {
      report(xhr.readyState);
    };
    xhr.upload.onprogress = (event) => {
      loaded = event.loaded;
      if (event.lengthComputable) total = event.total;
      report(xhr.readyState);
    };
    xhr.onreadystatechange = () => {
      if (terminal) return;
      if (xhr.readyState === 2 || xhr.readyState === 3) report(xhr.readyState);
    };
    xhr.onload = () => {
      const body = xhr.responseText ?? "";
      terminal = uploadResponseFailed(xhr.status, body) ? "failed" : "completed";
      report(4);
      resolve(
        new Response(xhr.responseText ?? "", {
          status: xhr.status,
          statusText: xhr.statusText,
          headers: headersFromXhr(xhr),
        }),
      );
    };
    xhr.onerror = () => {
      terminal = "failed";
      report(4);
      reject(new TypeError("Failed to fetch"));
    };
    xhr.onabort = () => {
      terminal = "cancelled";
      report(4);
      reject(new DOMException("The operation was aborted.", "AbortError"));
    };

    if (options.signal) {
      const abort = () => xhr.abort();
      if (options.signal.aborted) {
        abort();
        return;
      }
      options.signal.addEventListener("abort", abort, { once: true });
    }

    xhr.send(options.body);
  });
}

let installedDepth = 0;
let originalFetch: typeof window.fetch | null = null;

/**
 * Routes same-origin multipart uploads that contain a real file through
 * XMLHttpRequest so `upload.onprogress` can report transferred bytes.
 * Non-file requests, cross-origin requests, and manual redirects stay on fetch.
 * Failed uploads are not replayed.
 */
export function installUploadProgressTransport(): () => void {
  if (typeof window === "undefined") return () => {};
  installedDepth += 1;
  if (installedDepth === 1) {
    originalFetch = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!originalFetch) return fetch(input, init);
      if (!shouldTrackUpload(input, init, window.location.origin)) {
        return originalFetch(input, init);
      }
      const body = init?.body as FormData;
      const files = filesFromFormData(body);
      const xhrRef: { current: XMLHttpRequest | null } = { current: null };
      const taskId = beginUploadTask(files, () => xhrRef.current?.abort());
      const headers = new Headers(init?.headers);
      try {
        const response = await uploadFormWithXhr({
          url: resolveRequestUrl(input),
          method: init?.method ?? "POST",
          headers,
          body,
          signal: init?.signal,
          fileNames: files.map((file) => file.name),
          xhrFactory: () => {
            const xhr = new XMLHttpRequest();
            xhrRef.current = xhr;
            return xhr;
          },
          onProgress: (progress) => updateUploadTask(taskId, progress),
        });
        const preview = (await response.clone().text()).slice(0, 200_000);
        if (uploadResponseFailed(response.status, preview)) {
          finishUploadTask(
            taskId,
            "failed",
            response.ok
              ? "The server did not accept this upload. It was not retried."
              : `The server rejected this upload (${response.status}). It was not retried.`,
          );
        } else {
          finishUploadTask(taskId, "completed");
        }
        return response;
      } catch (error) {
        const aborted = error instanceof DOMException && error.name === "AbortError";
        finishUploadTask(
          taskId,
          aborted ? "cancelled" : "failed",
          aborted
            ? "Upload cancelled. It was not retried."
            : "The upload stopped because the connection failed. It was not retried.",
        );
        throw error;
      }
    };
  }
  return () => {
    installedDepth = Math.max(0, installedDepth - 1);
    if (installedDepth === 0 && originalFetch) {
      window.fetch = originalFetch;
      originalFetch = null;
    }
  };
}

/** Future uploads should send files with fetch FormData. The root transport records progress. */
export function uploadWithProgress(
  url: string,
  body: FormData,
  init?: Omit<RequestInit, "body">,
): Promise<Response> {
  return fetch(url, { ...init, method: init?.method ?? "POST", body });
}
