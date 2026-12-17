# DeepApply Firestore Security Specification

## Data Invariants
1. **Strict Owner Isolation (PII Protection)**: `/users/{userId}` contains private email, phone, and resume PII. Only the verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`) can read or write their profile, jobs, or tailored packets.
2. **Master Gate & Relational Integrity**: A job under `/users/{userId}/jobs/{jobId}` cannot be created unless the parent `/users/{userId}` document exists. A packet under `/users/{userId}/packets/{jobId}` cannot be created unless the parent `/users/{userId}/jobs/{jobId}` exists.
3. **Immutable Ownership & Timestamps**: `uid`, `id`/`jobId`, and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time` via `serverTimestamp()`.
4. **No Shadow Fields or Unbounded Payloads**: Every write checks strict `hasAll`/`hasOnly` keys (on create), action-based `affectedKeys().hasOnly(...)` (on update), explicit string `.size()` limits, bounded list lengths, and `isValidId()` regex guards on path IDs.

## Dirty Dozen Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Cross-Tenant Profile Read**: User B attempts `get` on `/users/userA`.
2. **Unverified Email Write**: User A with `email_verified: false` attempts to create `/users/userA`.
3. **Identity Spoofing on Job Create**: User A attempts to create `/users/userA/jobs/job1` with `uid: "userB"`.
4. **Shadow Field Injection (Ghost Field)**: User A attempts to create `/users/userA` with an extra `isAdmin: true` field.
5. **Path ID Poisoning**: User A attempts to create `/users/userA/jobs/bad$id..123` or a 300-char ID.
6. **Orphaned Packet Creation**: User A attempts to create `/users/userA/packets/nonexistent_job` when `/users/userA/jobs/nonexistent_job` does not exist.
7. **Immutable Field Tampering**: User A attempts to update `createdAt` or `uid` on an existing job document.
8. **Client Timestamp Forgery**: User A attempts to create a job with a backdated `createdAt` instead of `serverTimestamp()`.
9. **Value Poisoning on Update**: User A updates `matchScore` on a job to `9999` or a string `"high"`.
10. **Unbounded Array Attack**: User A attempts to store 100 items in `requiredSkills` (limit: 40) or 50 items in `targetRoles` (limit: 15).
11. **Oversized String DoS**: User A attempts to write a 50KB `notes` string (limit: 4000 chars).
12. **Cross-Tenant List Scraping**: User B attempts to `list` `/users/userA/jobs`.
