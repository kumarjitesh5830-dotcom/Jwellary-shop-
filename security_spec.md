# Security Specification — Aurelia Atelier Jewellery ERP

## 1. Data Invariants

1. **Identity & Verification Gate**: No unauthenticated or unverified-email user (`email_verified != true`) may read or write any business or personal document.
2. **Shop-Level Isolation**: All shop collections reside under `/shops/{shopId}/...`. A user can only read or mutate documents in a shop if they are the shop's verified `ownerId` or hold an `'active'` membership record in `/shops/{shopId}/members/{uid}`.
3. **Zero Privilege Escalation**: A user cannot self-assign an `'owner'`, `'manager'`, or `'accountant'` role on an existing shop. Only the shop `ownerId` (or bootstrapped platform admin) may create or update `/shops/{shopId}/members/{memberId}`.
4. **PII Isolation**: `/users/{userId}` is strictly readable and writable only by `request.auth.uid == userId`. `/shops/{shopId}/customers/{customerId}` is strictly isolated to verified active members of `{shopId}`.
5. **Immutable Finalized Invoices & Audit Logs**: Audit logs (`auditLogs`), stock movements (`stockMovements`), customer ledger entries (`customerLedger`), and metal rate history (`metalRates`) are append-only (`allow update, delete: if false` for non-owners; audit logs immutable even for owners). Finalized invoices cannot have their historical line items or rates silently altered; only payment balance settlement or owner-authorized cancellation is permitted.
6. **Payload Shape & Volumetric Guards**: Every write passes a standalone `isValid[Entity](data)` check verifying required keys (`hasAll`), allowed keys (`hasOnly`), field types, string `.size()` limits, bounded arrays, `isValidId(id)` regex checks (`^[a-zA-Z0-9_\\-]+$`), and server timestamp checks (`request.time`).

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)

1. **Unauthenticated Shop Read**: Anonymous `get('/shops/shop_1')` -> `PERMISSION_DENIED`.
2. **Unverified Email Write**: Authenticated user with `email_verified: false` creating `/shops/shop_2` -> `PERMISSION_DENIED`.
3. **Cross-Shop Customer Snooping (PII Leak)**: User belonging to `shop_A` attempting `get('/shops/shop_B/customers/cust_1')` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: Shop owner creating a product with an extra ghost key `isHacked: true` -> `PERMISSION_DENIED` (blocked by `hasOnly`).
5. **Self-Assigned Owner Escalation**: A `salesperson` updating `/shops/shop_1/members/{salespersonUid}` to `role: 'owner'` -> `PERMISSION_DENIED`.
6. **Salesperson Deleting Finalized Invoice**: A `salesperson` calling `delete('/shops/shop_1/invoices/inv_1')` -> `PERMISSION_DENIED`.
7. **Salesperson Altering Metal Rates**: A `salesperson` creating `/shops/shop_1/metalRates/rate_1` -> `PERMISSION_DENIED`.
8. **Document ID Poisoning**: Creating `/shops/shop_1/products/${'A'.repeat(200)}` or with `/` or `$` -> `PERMISSION_DENIED` (blocked by `isValidId`).
9. **Client-Spoofed Timestamp**: Creating an invoice with `createdAt` set to a past date instead of `request.time` -> `PERMISSION_DENIED`.
10. **Immutable Audit Log Tampering**: Even the shop owner attempting `update` or `delete` on `/shops/shop_1/auditLogs/log_1` -> `PERMISSION_DENIED`.
11. **Mutating Historical Invoice Line Items**: Attempting to update `items` or `grandTotal` on a finalized invoice -> `PERMISSION_DENIED`.
12. **Unscoped List Query**: User from `shop_A` attempting `list('/shops/shop_B/invoices')` or `list('/users')` -> `PERMISSION_DENIED`.
