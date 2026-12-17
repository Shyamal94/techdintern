# SafeStride Firestore Security Specification

## 1. Data Invariants
1. **Owner Isolation**: Every user profile, emergency contact, trip, SOS alert, and stay booking belongs strictly to `request.auth.uid` (`ownerId == request.auth.uid` or `uid == request.auth.uid`).
2. **PII Isolation**: User emails, phone numbers, and contact lists are never readable by any other authenticated or unauthenticated user (`allow list` is strictly owner-scoped; `liveShares` omits email/phone and forbids `list` queries).
3. **Immutable Ownership & Creation Timestamps**: `ownerId`, `uid`, `tripId`, and `createdAt` cannot be modified after creation.
4. **Temporal Integrity**: `createdAt` and `updatedAt` must equal `request.time` on create, and `updatedAt` must equal `request.time` on update.
5. **Terminal State Locking**: Trips marked `arrived` or `cancelled`, SOS alerts marked `resolved`, and bookings marked `completed` or `cancelled` cannot be reopened or mutated.
6. **Master Gate on Subcollections**: `/users/{userId}/contacts/{contactId}` requires `userId == request.auth.uid` and verifies the parent `/users/{userId}` document exists.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing on Trip Create**: Creating `/trips/trip1` with `ownerId: "victim_uid"` while authenticated as `attacker_uid`. Expected: `PERMISSION_DENIED`.
2. **Shadow Field Injection on Profile**: Creating `/users/attacker_uid` with extra ghost field `isAdmin: true`. Expected: `PERMISSION_DENIED`.
3. **Unverified Email Bypass**: Attempting to create a contact while `request.auth.token.email_verified == false`. Expected: `PERMISSION_DENIED`.
4. **PII Scraping via List**: Calling `list` on `/users` or `/trips` without an owner constraint or as another user. Expected: `PERMISSION_DENIED`.
5. **Resource Poisoning via Oversized ID**: Creating `/trips/` with a 300-character document ID or invalid characters `../admin`. Expected: `PERMISSION_DENIED`.
6. **Timestamp Forgery**: Creating a `SosAlert` with a backdated `createdAt` (`2020-01-01T00:00:00Z` != `request.time`). Expected: `PERMISSION_DENIED`.
7. **Immutable Field Tampering**: Updating a `SafetyTrip` to change `ownerId` or `createdAt`. Expected: `PERMISSION_DENIED`.
8. **Terminal State Reopening**: Updating an `SosAlert` whose existing `status == 'resolved'` back to `'active'`. Expected: `PERMISSION_DENIED`.
9. **Value Poisoning on Update**: Updating a `SafetyTrip` `safetyScore` to a string `"hacked"` or `deviationMeters` to a huge string. Expected: `PERMISSION_DENIED`.
10. **Blanket LiveShare Scraping**: Issuing a `list` query on `/liveShares` to enumerate active women's locations. Expected: `PERMISSION_DENIED`.
11. **Orphaned Contact Creation**: Creating `/users/attacker_uid/contacts/c1` before `/users/attacker_uid` exists. Expected: `PERMISSION_DENIED`.
12. **Booking Rate Tampering**: Updating a `StayBooking` `nightlyRate` from `95` to `1` during check-in. Expected: `PERMISSION_DENIED`.
