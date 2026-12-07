# Security Specification — Fleet & HRGA Management Portal 2026 (Firestore)

## 1. Data Invariants
1. Default-deny catch-all rule (`match /{document=**}`) denies all reads and writes unless explicitly matched.
2. Only authenticated, email-verified users (`request.auth != null && request.auth.token.email_verified == true`) can interact with authorized routes; Developer/Admin (`idris.admkantor@gmail.com` or `/admins/{uid}`) holds admin access across collections, while any other verified user can only access records where `resource.data.ownerUid == request.auth.uid`.
3. `portal_users` (containing emails/PII), `admins`, `audit_logs`, and `configs` are strictly restricted to `isAdmin()` (no non-admin read or write).
4. Every document ID path parameter is validated via `isValidId(id)` (`size <= 128 && matches('^[a-zA-Z0-9_\\-]+$')`).
5. Every `create` enforces `hasAll` + `hasOnly` (anti shadow fields), `ownerUid == request.auth.uid`, and `createdAt == request.time && updatedAt == request.time`.
6. Every `update` enforces `isValid[Entity](incoming())`, immutable `ownerUid` and `createdAt`, `updatedAt == request.time`, and `affectedKeys().hasOnly(...)` allowlists.
7. Child records (`inspections`, `key_history`, `km_logs`, `legalities`, `taxes`, `services`, `cases`) verify parent vehicle existence via `exists(/databases/$(database)/documents/vehicles/$(incoming().vehicle_id))` or `isAdmin()` batch hydration.

## 2. "Dirty Dozen" Attack Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated read**: `get(/vehicles/VH-2026-0001)` with `auth = null`.
2. **Unverified email write**: `create(/vehicles/VH-2026-0999, { ..., ownerUid: uid })` with `auth.token.email_verified = false`.
3. **Email spoofing without verification**: `get(/portal_users/USR-001)` with `email = 'idris.admkantor@gmail.com'` and `email_verified = false`.
4. **Shadow / Ghost field injection**: `create(/vehicles/VH-2026-0010, { ..., isVerified: true, extraSecret: "x" })` (fails `hasOnly`).
5. **Identity spoofing**: `create(/vehicles/VH-2026-0010, { ..., ownerUid: "other-uid" })` (fails `ownerUid == request.auth.uid`).
6. **Privilege escalation on `/admins/{uid}`**: Non-admin attempts `create(/admins/attackerUid, { active: true })`.
7. **PII blanket read**: Non-admin attempts `list(/portal_users)` or `get(/portal_users/USR-002)`.
8. **Client-timestamp forgery**: `create(/vehicles/VH-2026-0010, { ..., createdAt: "2020-01-01T00:00:00Z" })` (fails `createdAt == request.time`).
9. **Immutable field tampering**: `update(/vehicles/VH-2026-0001, { createdAt: request.time })` or changing `ownerUid`.
10. **Path ID poisoning (1.5KB string)**: `create(/vehicles/<1500-char-id>, { ... })` (fails `isValidId`).
11. **Value poisoning (oversized string > maxLength)**: `create(/vehicles/VH-2026-0010, { ..., merk_tipe: <5000-char string> })`.
12. **Cross-tenant query scraping**: Non-admin executes `list(/vehicles)` without `where('ownerUid', '==', auth.uid)` (fails `allow list` check on `resource.data.ownerUid`).
