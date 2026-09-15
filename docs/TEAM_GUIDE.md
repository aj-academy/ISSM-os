# Team guide for ISSM College OS

This project is built by **3 developers** in one repository:

- Academic Operations (`feature/academics`)
- Admissions (`feature/admissions`)
- Placements (`feature/placements`)

Read [`docs/DEVELOPER_WORKFLOW.md`](DEVELOPER_WORKFLOW.md), [`docs/BRANCH_STRATEGY.md`](BRANCH_STRATEGY.md), and [`docs/MODULE_ARCHITECTURE.md`](MODULE_ARCHITECTURE.md) before you write any code.

You do not need to be an expert. Follow these steps the same way every time.

## What this app is

ISSM College OS is one college system with three modules (Academics, Admissions, Placements). Students, faculty, timetable, and academic notifications live in Academics.

It is **not** a generic ERP. Do not add Attendance, marks, documents, or WhatsApp unless the team agrees. Admissions and Placements developers must not duplicate login or student identity.

## Tools you need

1. [Git](https://git-scm.com/downloads)
2. [Node.js](https://nodejs.org/) **version 20 or newer** (LTS is fine)
3. A GitHub account with access to [aj-academy/ISSM-os](https://github.com/aj-academy/ISSM-os)
4. [Cursor](https://cursor.com/) or VS Code

Check they work:

```bash
git --version
node -v
npm -v
```

`node -v` should show `v20` or higher.

## First-time setup (do this once)

### 1. Clone the project

```bash
git clone https://github.com/aj-academy/ISSM-os.git
cd ISSM-os
```

### 2. Install packages

```bash
npm install
```

This can take a few minutes. Wait until it finishes without errors.

### 3. Create your local secrets file

Copy the example file:

**Windows (PowerShell):**

```powershell
copy .env.example .env.local
```

**Mac / Linux:**

```bash
cp .env.example .env.local
```

Ask the **team lead** for the development values. Put them only in `.env.local`.

**Never do this:**

- Do not commit `.env.local`
- Do not paste keys or passwords into GitHub, WhatsApp, email, or Cursor chat
- Do not rename secrets to start with `NEXT_PUBLIC_` (that would send them to the browser)

If you accidentally commit a secret, tell the team lead immediately so the key can be rotated.

### 4. Start the app

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Leave that terminal running while you work. Use a **second** terminal for git commands.

Login accounts are created by the team lead. There is no public “Sign up” page.

## How we work every day

We do **not** commit straight to `main` after this first upload.

`main` is the shared safe copy. Each person works on a **branch**, then opens a **Pull Request**.

### Every morning

```bash
git checkout main
git pull origin main
```

This downloads what your teammates already merged.

### Start a new task

Stay on your module branch. If you need a short-lived branch:

```bash
git checkout main
git pull origin main
git checkout -b feature/academics
```

Examples:

- `feature/academics`
- `feature/admissions`
- `feature/placements`

One task = one branch. Do not mix unrelated changes. Do not commit straight to `main`. Do not switch branches while `git status` shows uncommitted files.

### While you code

- Change only the files needed for your task
- If two people edit the same file, Git will conflict — talk first
- Do not rewrite old SQL files in `supabase/migrations/` unless the team agrees
- Do not start Attendance

### Save your work

```bash
git status
git add .
git commit -m "Explain why you made the change."
```

Write a short message in English, for example:

- `Fix student timetable heading so it matches the page title.`
- `Add helper text on the login page.`

Then upload **your branch** (not `main`):

```bash
git push -u origin HEAD
```

### Open a Pull Request

1. Open https://github.com/aj-academy/ISSM-os
2. GitHub will show **Compare & pull request**
3. Title: what you changed
4. Description: how to test it
5. Ask a teammate to review
6. After approval, merge into `main`
7. Switch back to `main` and pull:

```bash
git checkout main
git pull origin main
```

## Before you ask for a review

Run these in the project folder:

```bash
npm run lint
npm run typecheck
npm test
```

If one fails, fix it before you open the PR.

Optional, if you changed screens:

```bash
npm run test:e2e
```

## If something breaks

| Problem | What to try |
|---|---|
| `npm run dev` fails | Delete `node_modules`, run `npm install` again |
| App says authentication is not configured | `.env.local` is missing or empty — ask the team lead |
| Login fails with a certificate / SSL error on Windows | Use `npm run dev` from this repo (it already uses the system certificate store). Restart the terminal |
| Git says your branch is behind | `git checkout main`, `git pull`, then merge or rebase with a teammate helping |
| You edited `main` by mistake | Do not force-push. Tell the team lead |

## Who does what (keep it simple)

- **Academics owner** — academic masters, students/faculty, enrolments, mappings, timetable, academic notifications, later attendance
- **Admissions owner** — admissions module only
- **Placements owner** — placements module only
- Shared Auth, `users`, module access, middleware, student identity, audit, notifications infrastructure, and `/` need a conversation before you change them
- The team lead shares `.env.local` values and test logins
- Nobody runs `npm run provision:dev` or database commands unless the lead asks
- Nobody pushes to `main` directly
- Pull latest `main` before creating a Supabase migration. Use a unique UTC timestamp. Never edit a merged migration file.

## Useful folders

| Folder | What is inside |
|---|---|
| `src/app` | Pages / screens |
| `src/components` | UI pieces used on pages |
| `src/server` | Server logic, auth, database |
| `supabase/migrations` | Database structure (do not edit old files) |
| `docs` | Design and phase notes |
| `tests` | Automated tests |

## More reading (when you need it)

- `README.md` — project overview
- `docs/SECURITY_ARCHITECTURE.md` — how access control works
- `docs/TEST_IDENTITIES.md` — development login labels (not passwords)
- `docs/PHASE_08C_MODULE_GATEWAY.md` — module gateway
- `docs/MODULE_ARCHITECTURE.md` — three-module boundaries
- `docs/DEVELOPER_WORKFLOW.md` — daily gates and PR rules
- `docs/BRANCH_STRATEGY.md` — `main` vs module branches
- `docs/VERCEL_PREVIEW_WORKFLOW.md` — one Vercel project, preview vs production
- `docs/DATABASE_MIGRATION_RULES.md` — UTC timestamps, immutable SQL
