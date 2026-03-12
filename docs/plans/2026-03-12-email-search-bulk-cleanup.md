# Email Search And Bulk Cleanup Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add server-side email search plus lightweight bulk cleanup to the mailbox list without changing the existing Cloudflare deployment structure.

**Architecture:** Extend the existing `/api/emails` edge route with filter parameters so the client can query by address and created-time range while preserving cursor pagination. Add a new bulk-delete edge route that deletes only the current user's filtered emails, then update the left-side mailbox list UI to expose search, time filters, and a guarded bulk-delete flow that matches the current design language.

**Tech Stack:** Next.js App Router, React, next-intl, Drizzle ORM, Cloudflare D1, Cloudflare Pages/Workers

---

### Task 1: Establish implementation scaffolding

**Files:**
- Create: `docs/plans/2026-03-12-email-search-bulk-cleanup.md`
- Modify: `app/api/emails/route.ts`
- Create: `app/api/emails/bulk/route.ts`

**Step 1: Document the confirmed scope**

Capture the agreed scope:
- address search
- created-time range filter
- lightweight bulk delete based on current filters
- no deployment structure changes

**Step 2: Keep pagination-compatible query contracts**

Define these query params for `GET /api/emails`:
- `q`
- `createdFrom`
- `createdTo`
- existing `cursor`

Define this JSON body for `POST /api/emails/bulk`:

```json
{
  "q": "abc",
  "createdFrom": "2026-03-01T00:00:00.000Z",
  "createdTo": "2026-03-10T23:59:59.999Z",
  "confirm": true
}
```

**Step 3: Preserve safe deletion constraints**

Bulk delete must:
- require authenticated user ownership
- require `confirm: true`
- reject requests with no filters
- return deleted count

### Task 2: Implement filtered email listing

**Files:**
- Modify: `app/api/emails/route.ts`

**Step 1: Parse filter inputs**

Add helper parsing for:
- trimmed query string
- ISO date bounds
- invalid date handling

**Step 2: Build D1-safe where conditions**

Use:
- `LOWER(address) LIKE ?` for fuzzy search
- `createdAt >= ?`
- `createdAt <= ?`
- existing user ownership and non-expired checks

**Step 3: Keep cursor semantics stable**

Cursor pagination should still order by:
- `createdAt DESC`
- `id DESC`

The cursor should apply after the filter conditions so filtered pagination remains stable.

**Step 4: Return filter-aware totals**

`total` should reflect the filtered result count, not the full mailbox count.

### Task 3: Implement lightweight bulk delete API

**Files:**
- Create: `app/api/emails/bulk/route.ts`
- Modify: `app/lib/schema.ts` only if query helpers need reused SQL expressions

**Step 1: Reuse the same filters**

Build the same conditions as the list API:
- current user
- non-expired emails
- optional query
- optional created-time range

**Step 2: Prevent destructive mistakes**

Reject when:
- no user id
- filters are empty
- confirm flag is missing

**Step 3: Delete owned messages then emails**

Delete in two phases:
1. select target email ids
2. delete related messages
3. delete emails

**Step 4: Return concise result**

Return:

```json
{
  "success": true,
  "deletedCount": 123
}
```

### Task 4: Add mailbox search and filter UI

**Files:**
- Modify: `app/components/emails/email-list.tsx`
- Modify: `app/i18n/messages/en/emails.json`
- Modify: `app/i18n/messages/ja/emails.json`
- Modify: `app/i18n/messages/ko/emails.json`
- Modify: `app/i18n/messages/zh-CN/emails.json`
- Modify: `app/i18n/messages/zh-TW/emails.json`

**Step 1: Add local filter state**

Client state should cover:
- search text
- created-from input
- created-to input
- bulk-delete loading state

**Step 2: Keep the current visual language**

The new toolbar should:
- sit above the scrollable list
- reuse existing `Input`, `Button`, and dialog styling
- stack responsively without overflow

**Step 3: Avoid request spam**

Search/filter changes should:
- debounce before refetch
- reset cursor state
- refresh the filtered list from page 1

**Step 4: Add guarded bulk delete interaction**

Show:
- filter-aware count
- disabled state when no effective filters exist
- confirmation dialog with deleted scope summary

### Task 5: Keep selection behavior stable

**Files:**
- Modify: `app/components/emails/email-list.tsx`
- Modify: `app/components/emails/three-column-layout.tsx` only if selected state reset needs adjustment

**Step 1: Preserve existing refresh behavior**

After normal refresh or filter change:
- keep list loading predictable
- keep current style and interactions

**Step 2: Handle deleted current selection**

If the selected email disappears after bulk delete:
- clear selected email
- clear selected message

### Task 6: Validate and release safely

**Files:**
- Modify: `.github/workflows/deploy.yml` only if action-runtime warning fix is included in the same pass

**Step 1: Run minimum validation**

Run:
- `npm install`
- `npm run lint`
- `npm run build`
- `npm run build:pages`

If a command fails due to environment/tooling, record the exact blocker.

**Step 2: Check encoding safety**

Scan edited files for mojibake markers after changes.

**Step 3: Commit and push**

Use:
- feature branch `codex/email-search-bulk-cleanup`
- conventional commit message

**Step 4: Deploy through existing GitHub Actions flow**

Push branch, merge or fast-forward into the deployment branch, then trigger the existing Deploy workflow so Cloudflare picks up the changes.
