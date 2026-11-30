<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## ISSM UX standards

Use these shared modules for every new screen. Do not add a second date formatter, connectivity listener, upload-progress timer, or loader style.

### Dates — `src/lib/datetime/display-format.ts`

Human-readable absolute dates are `DD/MM/YY`, for example `30/11/26`. Date and time is `DD/MM/YY, HH:mm`.

- Use `formatDisplayDate`, `formatDisplayTime`, and `formatDisplayDateTime`.
- Pass the institution IANA timezone when the screen has one. The default zone is `Asia/Kolkata`.
- Keep ISO timestamps, `YYYY-MM-DD` civil keys, date-input values (`toDateInputValue`), import/export machine fields, and sort keys unchanged.
- Date-only strings must not be shifted by a timezone.
- Relative labels such as Today, Yesterday, and “5 minutes ago” stay relative.
- Calendar month headings may stay as a month name. They are period labels, not a single day.
- Null and invalid values render the fallback (an em dash unless the caller passes another fallback).

### Connectivity — `src/components/ux/connectivity-monitor.tsx`

The root layout mounts one monitor for signed-in and signed-out routes. Do not add another `offline`/`online` listener for a status modal. Exam monitoring may still record its own integrity event.

Browser offline, a failed `GET /api/health` probe, and a normal API error are different states. Do not treat a business API failure as an internet outage. The health probe is not polled. It does not replay form posts.

### Uploads — `src/lib/uploads/upload-progress.ts`

Send files with `FormData` through `fetch` (or `uploadWithProgress`). The root transport records real `XMLHttpRequest` upload progress for same-origin file posts. Do not invent a percentage with a timer. 100% transferred is not success until the response succeeds. If the server does not report processed-record counts, show an indeterminate processing state. Do not retry a failed upload automatically.

### Loaders — `src/components/ux/issm-loader.tsx`

Use `IssmLoader` (`page`, `route`, `section`, `inline`, `button`, `table`, `skeleton`, `blocking`) or the shared `Button` `loading` prop. Do not add an artificial delay, and do not block the screen for a small background refresh. Upload progress and the connectivity modal take precedence over a generic spinner.
