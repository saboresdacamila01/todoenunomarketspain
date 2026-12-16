# Security Specification & Payload-First Threat Model — Todo En Uno Market (España)

## 1. Data Invariants

1. **Identity & Privilege Isolation**: No visitor or customer can ever create an unauthorized `admin_users` document or elevate `users/{uid}.role` to an administrative role. Only a verified `super_admin` (bootstrapped strictly for verified `kelvinzinio98@gmail.com`) can manage `admin_users` and `staff_invites`; an invited user with `email_verified == true` may only claim their own exact pre-authorized role from `staff_invites/inv_{normalizedEmail}` without altering role or escalation.
2. **PII Isolation**: Emails, phone numbers, and physical Spanish delivery addresses in `users/{uid}/private/info` and `customers/{uid}` are strictly readable only by the owning UID (`request.auth.uid == userId`) or authorized staff (`isAdminOrOrderManager()`).
3. **Supplier & Draft Secrecy**: Supplier cost (`supplierPriceEur`), estimated profit margins, and unpublished Live Preview drafts (`products/{productId}/private/admin_meta` and `settings_drafts/*`) are never readable by public visitors or customers. Public queries on `products` only succeed when `resource.data.status == 'published'`.
4. **Order & COD Integrity**: Every customer-created order is validated server-side via `/api/orders/validate` against published Firestore catalog pricing, stock, and active coupons, and must enforce `userId == request.auth.uid`, `totalEur > 0`, `paymentMethod == 'cod'`, `paymentStatus == 'pending'`, `internalStatus == 'new'`, and `dropeaStatus == 'pending_send'`. Customers cannot self-mark an order as `paid_verified` or `approved_in_dropea`.
5. **Temporal & Boundary Integrity**: Every `create` validates `createdAt == request.time` and `updatedAt == request.time`; every `update` validates `updatedAt == request.time` and immutability of `createdAt` and `userId`/`uid`. All strings, lists, and document IDs are strictly size-bounded.
6. **Immutable Audit Trail**: `audit_logs`, `synchronization_logs`, `webhook_events`, and `security_events` are append-only for authorized staff and never updatable or deletable from client SDKs.
7. **Webhook, API & Admin Route Isolation**: `webhook_events` and `dropea_issues` are readable/writable only by verified `order_manager` / `admin` / `super_admin` staff; raw webhook endpoints validate `X-Dropea-Signature` (`HMAC-SHA256` over raw request bytes with `DROPEA_WEBHOOK_SECRET`) before storing events. `/admin` and `/api/*` carry `noindex, nofollow, noarchive` (`X-Robots-Tag` + `robots.ts`) and have zero links anywhere in the public storefront.
8. **Emergency Recovery Hash & Server-Only Collections**: `admin_recovery_codes/{adminId}` stores only salted `scrypt-v1` hashes (`codeHash`, `salt`) and lifecycle timestamps, strictly isolated to the owning verified `super_admin` (`list` and `delete` forbidden). `system_bootstrap/*` and `security_rate_limits/*` deny all client SDK access (`allow read, write: if false;`) and are accessible solely via authenticated Firebase Admin SDK IAM credentials when available.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Self-Role Escalation on Registration**: `users/attacker123` create with `{ uid: "attacker123", displayName: "Evil", role: "super_admin", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }` -> MUST return `PERMISSION_DENIED`.
2. **Ghost Admin Creation**: `admin_users/attacker123` create by non-super_admin `{ uid: "attacker123", email: "evil@example.com", role: "admin", active: true, ... }` -> MUST return `PERMISSION_DENIED`.
3. **Unverified Admin Email Spoof**: Request with `email == "kelvinzinio98@gmail.com"` and `email_verified == false` accessing `admin_users` -> MUST return `PERMISSION_DENIED`.
4. **Cross-Customer Order Snooping (`list`)**: Customer A running unfiltered `collection(db, 'orders')` list query without `where('userId', '==', uid)` -> MUST return `PERMISSION_DENIED`.
5. **Cross-Customer PII Read (`get`)**: Customer A reading `users/victim456/private/info` or `customers/victim456` -> MUST return `PERMISSION_DENIED`.
6. **Payment Status Spoofing**: Customer updating their own `orders/{orderId}` to `{ paymentStatus: "paid_verified" }` -> MUST return `PERMISSION_DENIED`.
7. **Unpublished Draft Scraping**: Unauthenticated user or customer reading `products/{draftId}` where `status == 'draft'` or reading `products/{id}/private/admin_meta` -> MUST return `PERMISSION_DENIED`.
8. **Shadow Field Injection on Order**: Authenticated user creating `orders/{orderId}` with extra field `isFreeVipBypass: true` -> MUST return `PERMISSION_DENIED` via `hasOnly()`.
9. **ID Poisoning / Denial of Wallet**: Authenticated user creating `orders/{200-char-junk-id}` or 5MB description string -> MUST return `PERMISSION_DENIED` via `isValidId()` and `.size()`.
10. **Negative Total Order Attack**: Authenticated user creating `orders/{orderId}` with `totalEur: -500` -> MUST return `PERMISSION_DENIED`.
11. **Audit Log Tampering**: Staff member attempting `deleteDoc` or `updateDoc` on `audit_logs/{logId}` -> MUST return `PERMISSION_DENIED`.
12. **Timestamp Spoofing**: User creating `customers/{uid}` with backdated `createdAt: new Date("2020-01-01")` instead of `request.time` -> MUST return `PERMISSION_DENIED`.
