# Axovara Firestore Security Specification

## 1. Data Invariants
1. **Owner Isolation & PII Protection**: `/users/{userId}` (containing `email`, `displayName`, `photoURL`) and all user subcollections (`recentSearches`, `canvasItems`, `savedNotes`) are strictly readable and writable only by `request.auth.uid == userId` with `request.auth.token.email_verified == true`.
2. **Identity Integrity**: Every user-scoped document must declare `ownerId == request.auth.uid` (or `uid == request.auth.uid` on `/users/{userId}`), which is immutable after creation (`incoming().ownerId == existing().ownerId`).
3. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must equal server `request.time`. On updates, `createdAt` is immutable (`incoming().createdAt == existing().createdAt`).
4. **Atomic Hourly Ranking & Buffer Reset**: `/globalRankings/current` can only be written atomically inside a transaction/batch that simultaneously resets `/globalSearchPool/buffer` (`windowStartedAt == request.time` and `entries.size() == 0`).
5. **Bounded Arrays & Strings**: Every string has an explicit `.size()` bound matching `firebase-blueprint.json`, every array has a `.size()` cap, and every document path ID passes `isValidId()`.
6. **Zero Query Scraping**: Global documents (`globalRankings/current`, `globalSearchPool/buffer`) forbid `list` queries (`allow list: if false;`), and user subcollections enforce `resource.data.ownerId == request.auth.uid` in `allow list`.

## 2. "Dirty Dozen" Adversarial Test Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Global Pool Poisoning**: Unauthenticated `setDoc` on `globalSearchPool/buffer`.
2. **Ghost Field Injection (Shadow Update)**: Updating `users/{uid}` with an unexpected extra key `isAdmin: true`.
3. **Unverified Email Spoof**: Signed-in token with `email_verified: false` attempting any write.
4. **Cross-Tenant User Read (PII Leak)**: User A attempting `get` on `users/{userB}` or `users/{userB}/recentSearches`.
5. **OwnerId Hijack**: User A creating `users/{userA}/canvasItems/item1` with `ownerId: userB`.
6. **Client Timestamp Forgery**: Creating `users/{uid}/recentSearches/s1` with client-supplied `createdAt` not equal to `request.time`.
7. **Immutable Field Tampering**: Updating `users/{uid}/savedNotes/n1` and modifying `createdAt` or `ownerId`.
8. **Non-Atomic Ranking Override**: Updating `globalRankings/current` without simultaneously resetting `globalSearchPool/buffer` in the same transaction.
9. **Oversized String DoS ("Denial of Wallet")**: Writing a 5,000-char `query` (max 300) into `users/{uid}/recentSearches/s1`.
10. **Unbounded Array Injection**: Writing > 10 items into `globalRankings/current.items` or > 30 entries into `globalSearchPool/buffer.entries`.
11. **Path Variable Poisoning**: Using an invalid ID containing `/` or > 128 chars on single-doc paths.
12. **List Query Enumeration on Global Collections**: Running `list` on `/globalRankings` or `/globalSearchPool`.
