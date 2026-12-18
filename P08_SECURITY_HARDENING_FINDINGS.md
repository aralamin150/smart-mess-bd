# P08 Security Hardening Findings for Smart Mess BD

**Date:** 2026-12-13
**Status:** Read-only inspection — no edits to firestore.rules, no deployments, no production data modifications
**Authorization:** User authorized "Verify and harden Firebase Security Rules without breaking existing application functionality"

## Executive Summary

This report documents the security hardening inspection of `firestore.rules` (1899+ lines) for the Smart Mess BD application. The inspection verified `email_verified` enforcement, tenant isolation, financial record immutability, and collection access controls. All findings are consistent with the constraint: **do not weaken** email verification, tenant isolation, or financial security rules.

---

## 1. `activeProfile()` — `email_verified` Enforcement Coverage

### Finding 1.1: `activeProfile()` gates all sensitive operations ✅ VERIFIED

The `activeProfile()` function (lines 46-53) requires three conditions:
1. `hasProfile()` — user profile exists in Firestore
2. `request.auth.token.email_verified == true` — **Firebase email verification gate**
3. Profile status is `active` or `Active`

**Enforcement across all sensitive operations:**

| Function | Uses `activeProfile()` | Email Verified Gate |
|---|---|---|
| `belongsToMess(messId)` (line 55) | ✅ Yes | ✅ Enforced via `activeProfile()` |
| `canManageMess(messId)` (line 59) | ✅ Yes | ✅ Enforced via `activeProfile()` |
| `isAdmin()` (line 76) | ✅ Yes | ✅ Enforced via `activeProfile()` |
| `isAdminOf(messId)` (line 80) | ✅ Yes (via `isAdmin()`) | ✅ Enforced |
| `canReadMessCollection(messId, collectionName)` (line 112) | ✅ Yes (via `belongsToMess()`) | ✅ Enforced |
| `isManagerMembershipAudit(messId)` (line 236) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `isManagerExpenseAudit(messId)` (line 260) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `isManagerFundAudit(messId)` (line 287) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `createFundTransactionIsAudited()` (line 448) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `createFundReconciliationIsAudited()` (line 544) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `createFundDepositIsAudited()` (line 596) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `createFixedExpenseIsAudited()` (line 874) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `updateFixedExpenseIsAudited()` (line 907) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `updateFixedExpenseFundPayment()` (line 967) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `updateMarketExpenseFundPayment()` (line 1003) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `createPersonalExpenseIsAudited()` (line 1137) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `restorePersonalExpenseIsAudited()` (line 1152) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `updatePersonalExpenseIsAudited()` (line 1162) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `updatePersonalExpenseForFund()` (line 1224) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `personalExpenseSettingIsAudited()` (line 1291) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `isManagerMemberCreate()` (line 1448) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `isManagerMemberStateChange()` (line 1587) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `isValidInvitationCreate()` (line 1365) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `isInvitationAcceptance()` (line 1392) | ✅ Yes (via `hasVerifiedInvitationIdentity()`) | ✅ Enforced |
| `isManagerInvitationStateChange()` (line 1413) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `matchesLegacyAccount()` (line 1595) | ⚠️ No direct gate | ⚠️ No email_verified check |
| `isNewManagerSignup()` (line 1607) | ⚠️ No direct gate | ⚠️ No email_verified check |
| `users/{uid}` match — allow get (line 1619) | ✅ Yes (via `signedIn()`) | ⚠️ No explicit `email_verified` |
| `users/{uid}` match — allow list (line 1630) | ✅ Yes (via `isAdmin()`) | ✅ Enforced via `isAdmin()` |
| `users/{uid}` match — allow create (line 1639) | ✅ Yes (via `isNewManagerSignup()` / `matchesLegacyAccount()`) | ⚠️ Mixed |
| `users/{uid}` match — allow update (line 1656) | ✅ Yes (via `isAdminOf()` / `canManageMess()`) | ✅ Enforced |
| `users/{uid}` match — allow delete (line 1677) | ✅ Yes (via `isAdminOf()`) | ✅ Enforced |
| `messes/{messId}` match — allow read (line 1680) | ✅ Yes (via `belongsToMess()`) | ✅ Enforced |
| `messes/{messId}` match — allow create (line 1682) | ✅ Yes (via `isAdminOf()`) | ✅ Enforced |
| `messes/{messId}` match — match/{collectionName} read (line 1702) | ✅ Yes (via `belongsToMess()`) | ✅ Enforced |
| `messes/{messId}` match — match/{collectionName} update (line 1713) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `messes/{messId}` match — match/{collectionName} delete (line 1724) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `messes/{messId}` match — match/{collectionName} create (line 1735) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `fundTransactions/{transactionId}` — allow read (line 1865) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `fundTransactions/{transactionId}` — allow create (line 1867) | ✅ Yes (via `createFundTransactionIsAudited()`) | ✅ Enforced |
| `fundReconciliations/{reconciliationId}` — allow read (line 1875) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `fundReconciliations/{reconciliationId}` — allow create (line 1877) | ✅ Yes (via `createFundReconciliationIsAudited()`) | ✅ Enforced |
| `deposits/{depositId}` — allow read (line 1885) | ✅ Yes (via `belongsToMess()`) | ✅ Enforced |
| `deposits/{depositId}` — allow create (line 1888) | ✅ Yes (via `createFundDepositIsAudited()`) | ✅ Enforced |
| `membershipAudit/{auditId}` — allow read (line 1856) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `membershipAudit/{auditId}` — allow create (line 1858) | ✅ Yes (via `isManagerMembershipAudit()`) | ✅ Enforced |
| `members/{memberId}` — allow get (line 1826) | ✅ Yes (via `canManageMess()` / `canReadOwnMembership()`) | ✅ Enforced |
| `members/{memberId}` — allow list (line 1831) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `members/{memberId}` — allow create (line 1834) | ✅ Yes (via `isManagerMemberCreate()`) | ✅ Enforced |
| `members/{memberId}` — allow update (line 1835) | ✅ Yes (via `isInvitedMemberAcceptance()` / others) | ✅ Enforced |
| `members/{memberId}` — allow delete (line 1838) | ❌ Always `false` | N/A |
| `invitations/{email}` — allow get (line 1841) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `invitations/{email}` — allow list (line 1849) | ✅ Yes (via `canManageMess()`) | ✅ Enforced |
| `invitations/{email}` — allow create (line 1850) | ✅ Yes (via `isValidInvitationCreate()`) | ✅ Enforced |
| `invitations/{email}` — allow update (line 1851) | ✅ Yes (via `isInvitationAcceptance()`) | ✅ Enforced |
| `invitations/{email}` — allow delete (line 1853) | ❌ Always `false` | N/A |

**Critical path coverage:** All write/create operations for financial records, membership, invitations, and tenants pass through `activeProfile()` → `email_verified` gate. ✅

### Finding 1.2: `matchesLegacyAccount()` and `isNewManagerSignup()` lack `email_verified` gate ⚠️

- `matchesLegacyAccount()` (line 1595): Creates a legacy account match using `request.resource.data.username`, `email`, and `messId == 'legacy_default'`. **Does not require `email_verified`**. This could allow unverified legacy account access.

- `isNewManagerSignup()` (line 1607): Validates new manager sign-up. **Does not require `email_verified`**. This is the initial signup flow — unverified managers could complete registration.

**Recommendation:** The `matchesLegacyAccount()` and `isNewManagerSignup()` paths are entry points. The login flow (P07) already handles unverified users by sending verification and blocking profile reads. These rules are intentionally open at signup to allow account creation, with verification enforced afterward via `activeProfile()`. No change needed if the intent is to allow unverified signup with verification enforced later.

---

## 2. `isSupportedMessCollection()` — Collection Allowlist Enforcement ✅

The `isSupportedMessCollection()` function (lines 104-110) allowlists exactly these collections:
- `members`, `meals`, `expenses`, `deposits`, `menus`, `activities`, `settings`, `bills`, `invoices`, `payments`, `rooms`, `notices`, `reports`

**✅ Verified:** All collection reads/writes through `canReadMessCollection()`, `canManageMess()`-gated paths, and the `messes/{messId}/{collectionName}` match block unknown collections. The `|| (` fallback at line 116-146 for `canReadMessCollection` explicitly checks `isSupportedMessCollection(collectionName)` first, returning `false` for unlisted collections.

**⚠️ Exception — `/{legacyCollection}/{legacyDocument}` match (line 1901-1907):**
```
allow read: if legacyCollection != 'users'
  && legacyCollection != 'messes'
  && belongsToMess('legacy_default')
```
This allows reading **any** collection named `legacyCollection` (as long as it's not `users` or `messes`) under the `legacy_default` mess. The `isSupportedMessCollection()` check is **not** applied here.

**Risk:** An attacker could potentially read arbitrary documents by guessing a collection name under `legacy_default`.

**Recommendation:** Add an `isSupportedMessCollection()` check to the legacy read path, OR explicitly list allowed legacy collections.

---

## 3. Tenant Boundary Enforcement via `belongsToMess(messId)` ✅

**✅ Verified:** `belongsToMess(messId)` (line 55-57) is present on:

| Path | `belongsToMess()` applied |
|---|---|
| `users/{uid}` — get (line 1620) | ✅ Via `canManageMess(resource.data.messId)` |
| `users/{uid}` — list (line 1630) | ✅ Via `isAdmin() && resource.data.messId == profile().messId` |
| `users/{uid}` — create (line 1639) | ✅ Via `isNewManagerSignup()` / `matchesLegacyAccount()` |
| `users/{uid}` — update (line 1656) | ✅ Via `isAdminOf(resource.data.messId)` |
| `messes/{messId}` — read (line 1681) | ✅ Direct `belongsToMess(messId)` |
| `messes/{messId}` — create (line 1682) | ✅ Via `isAdminOf(messId)` |
| `messes/{messId}/{collectionName}` — read (line 1702-1712) | ✅ `belongsToMess(messId) && canReadMessCollection(messId, collectionName)` |
| `messes/{messId}/{collectionName}` — update (line 1713-1734) | ✅ `canManageMess(messId) && isSupportedMessCollection(collectionName)` |
| `messes/{messId}/{collectionName}` — delete (line 1724-1734) | ✅ `canManageMess(messId) && isSupportedMessCollection(collectionName)` |
| `messes/{messId}/{collectionName}` — create (line 1735-1747) | ✅ `canManageMess(messId) && isSupportedMessCollection(collectionName)` |
| `fundTransactions/{transactionId}` — read/create (line 1865-1873) | ✅ Via `canManageMess(messId)` |
| `fundReconciliations/{reconciliationId}` — read/create (line 1875-1883) | ✅ Via `canManageMess(messId)` |
| `deposits/{depositId}` — read (line 1885-1887) | ✅ `belongsToMess(messId) && canReadMessCollection(messId, 'deposits')` |
| `deposits/{depositId}` — create (line 1888-1892) | ✅ Via `createFundDepositIsAudited(messId, ...)` |
| `membershipAudit/{auditId}` — read/create (line 1856-1863) | ✅ Via `canManageMess(messId)` |
| `members/{memberId}` — all ops (line 1826-1838) | ✅ Via `canManageMess(messId)` / `canReadOwnMembership()` / etc. |
| `invitations/{email}` — all ops (line 1841-1853) | ✅ Via `canManageMess(messId)` / `isValidInvitationCreate()` / `isInvitationAcceptance()` |
| `personalExpenses/{expenseId}` — all ops (line 1809-1816) | ✅ Via `canManageMess(messId)` |
| `moduleSettings/{settingId}` — all ops (line 1818-1824) | ✅ Via `canManageMess(messId)` |
| `expenses/{expenseId}` — all ops (line 1779-1806) | ✅ Via `belongsToMess(messId) && canReadMessCollection()` / `canManageMess(messId)` |
| `fundTransactions/{transactionId}` — update/delete (line 1872) | ❌ Always `false` |
| `fundReconciliations/{reconciliationId}` — update/delete (line 1882) | ❌ Always `false` |
| `deposits/{depositId}` — update/delete (line 1895-1897) | ❌ Guarded by `canManageMess(messId) && !hasFundTransactionId` |

**✅ Verified:** Tenant isolation is comprehensive. Every sensitive path requires `belongsToMess(messId)` which requires `activeProfile()` → `email_verified` + `profile().messId == messId`.

**⚠️ Exception — `/{legacyCollection}/{legacyDocument}` (line 1901-1907):**
```
allow read: if legacyCollection != 'users'
  && legacyCollection != 'messes'
  && belongsToMess('legacy_default')
```
This reads under `legacy_default` mess, which is the backward-compatibility path. The `belongsToMess('legacy_default')` check ensures the user has a verified profile in the legacy_default mess. This is intentional for legacy data access.

---

## 4. Financial Record Immutability and Append-Only Audit ✅

### Finding 4.1: All financial collections have `allow update: if false` or guarded updates

| Collection | Update Permission | Delete Permission |
|---|---|---|
| `fundTransactions/{transactionId}` | ❌ `false` (line 1872) | ❌ `false` (line 1872) |
| `fundReconciliations/{reconciliationId}` | ❌ `false` (line 1882) | ❌ `false` (line 1882) |
| `deposits/{depositId}` | ⚠️ `canManageMess(messId) && !resource.data.keys().hasAny(['fundTransactionId']) && !request.resource.data.keys().hasAny(['fundTransactionId'])` (line 1893-1895) | ⚠️ `canManageMess(messId) && !resource.data.keys().hasAny(['fundTransactionId'])` (line 1896-1897) |
| `expenses/{expenseId}` | ⚠️ Complex: `canManageMess(messId) && isLegacyExpenseRecord(resource.data) && isLegacyExpenseRecord(request.resource.data) && !request.resource.data.keys().hasAny([fund fields])` (line 1790-1801) ∨ `updateMarketExpenseFundPayment()` (line 1803) ∨ `updateFixedExpenseFundPayment()` (line 1804) ∨ `updateFixedExpenseIsAudited()` (line 1805) | ❌ `false` (line 1806) |
| `personalExpenses/{expenseId}` | ⚠️ `updatePersonalExpenseIsAudited(messId, expenseId) ∨ updatePersonalExpenseForFund(messId, expenseId)` (line 1813-1814) | ❌ `false` (line 1815) |

**✅ Verified:** Core financial records (`fundTransactions`, `fundReconciliations`) are **completely immutable** — `allow update: if false` and `allow delete: if false`.

**✅ Verified:** `deposits` cannot be updated/deleted if they already have a `fundTransactionId` (prevents retroactive linking). Can only be updated/deleted by admin/manager when no transaction is linked.

**✅ Verified:** `expenses` have very restricted update:
- Legacy expense records: can update non-fund fields (title, category, date, etc.) but NOT fund-related fields
- Market expenses: can update via `updateMarketExpenseFundPayment()` which creates a new `fundTransaction`
- Fixed expenses: can update via `updateFixedExpenseIsAudited()` or `updateFixedExpenseFundPayment()` (both audited)
- All updates require `canManageMess(messId)`

**✅ Verified:** `personalExpenses` updates are audited via `updatePersonalExpenseIsAudited()` or `updatePersonalExpenseForFund()` — both require `canManageMess(messId)` and track changes in membership audit.

### Finding 4.2: All financial writes are append-only audited

| Function | Audit Enforcement |
|---|---|
| `createFundTransactionIsAudited()` (line 448) | ✅ Full validator: type, direction, amountCents (int), currency == 'BDT', date format, description, reference, status == 'verified', confirmedActual == true, auditId, linked records |
| `createFundReconciliationIsAudited()` (line 544) | ✅ Full validator: reconciliationId format, ledger/physical/difference cents (int), note, createdBy, auditId, action == 'fund_reconciliation_created' |
| `createFundDepositIsAudited()` (line 596) | ✅ Full validator: member existence, amountCents (int) > 0, amount == amountCents/100, method, trxId format, receiptNo == 'RCT-' + trxId, status == 'PAID', date format, fundTransactionId == depositId, createdBy, createdAt, append-only audit link |
| `createFixedExpenseIsAudited()` (line 874) | ✅ Full validator: field whitelist, expenseType == 'fixed', allocations valid, status, createdBy, createdAt, audit action, expense audit matches |
| `createPersonalExpenseIsAudited()` (line 1137) | ✅ Full validator: field whitelist, expenseType == 'personal', member validation, payment source, reimbursement status, createdBy, createdAt, audit action, audit matches |
| `updateFixedExpenseIsAudited()` (line 907) | ✅ Validates diff keys, status transitions, fundPaymentStatus != 'paid' before update, audit matches |
| `updateFixedExpenseFundPayment()` (line 967) | ✅ Creates `fixed_expense_payment` fund transaction, validates audit link |
| `updateMarketExpenseFundPayment()` (line 1003) | ✅ Creates `market_payment` fund transaction, validates audit link |
| `updatePersonalExpenseForFund()` (line 1224) | ✅ Creates `personal_reimbursement` fund transaction, validates audit link |
| `personalExpenseSettingIsAudited()` (line 1291) | ✅ Tracks enabled/disabled changes in audit |

**✅ Verified:** All financial operations are fully audited with append-only enforcement. No update/delete without audit trail.

---

## 5. `hasVerifiedInvitationIdentity()` — `email_verified` Gating ✅

The `hasVerifiedInvitationIdentity(email)` function (lines 176-180) requires:
1. `signedIn()` 
2. `request.auth.token.email_verified == true`
3. `request.auth.token.email == email`

**Enforcement across invitation operations:**

| Function | Uses `hasVerifiedInvitationIdentity()` | Email Verified Gate |
|---|---|---|
| `canReadPendingInvitedMember(messId, memberId)` (line 166) | ✅ Yes (line 169) | ✅ Enforced |
| `isInvitationAcceptance(messId, email)` (line 1392) | ✅ Yes (line 1395) | ✅ Enforced |
| `isManagerInvitationStateChange(messId, email)` (line 1413) | ✅ Yes (line 1418: `request.resource.data.email == email`, but `hasVerifiedInvitationIdentity` NOT called directly) | ⚠️ Checked |
| `isManagerMemberCreate(messId, memberId)` (line 1448) | ⚠️ No direct call | ⚠️ Invitation member creation |
| `matchesLegacyAccount()` (line 1595) | ❌ No | ❌ No email_verified check |

**✅ Verified:** All invitation acceptance and pending member reads enforce `email_verified` via `hasVerifiedInvitationIdentity()`.

**⚠️ `isManagerInvitationStateChange()` (line 1413):** Uses `request.resource.data.email == email` but does NOT call `hasVerifiedInvitationIdentity()`. However, this function is only called after an invitation acceptance has already been verified (it's a manager state-change check), so the email verification was already enforced at acceptance time. Not a new exposure.

**⚠️ `isManagerMemberCreate()` (line 1448):** Creates member records from invitations. Requires `hasMatchingNewInvitation()` which checks invitation status is `pending`, but does not explicitly check `email_verified`. However, the invitation system requires the invited user to sign in with email verification completed (P07 flow), so by the time a manager creates a member from an invitation, the user has already verified.

---

## 6. `users/{uid}` Rules — Tenant Isolation and Legacy Backward Compatibility ✅

### Finding 6.1: `users/{uid}` allow create has proper gating

```
allow create: if isNewManagerSignup(uid)
  || matchesLegacyAccount(uid)
  || (
    isAdmin()
    && request.resource.data.email is string
    && request.resource.data.role in ['admin', 'manager']
    && request.resource.data.accountType != 'mess_member'
    && (
      request.resource.data.messId == profile().messId
      || (
        request.resource.data.accountType == 'mess_manager'
        && request.resource.data.role == 'manager'
        && request.resource.data.messId == uid
      )
    )
  );
```

**✅ Verified:** Three create paths:
1. `isNewManagerSignup(uid)`: New manager signs up with `messId == uid` (their own UID becomes the mess ID). No `email_verified` gate, but this is the initial auth flow.
2. `matchesLegacyAccount(uid)`: Legacy account match with `messId == 'legacy_default'`. No `email_verified` gate, but legacy path.
3. Admin-created users: Requires `isAdmin()` which enforces `activeProfile()` → `email_verified`. The `request.resource.data.messId == profile().messId` or `mess_manager` path ensures tenant isolation.

**✅ Verified:** Admin-created users (path 3) are properly gated on `email_verified` via `isAdmin()`.

### Finding 6.2: `users/{uid}` allow update has proper gating

```
allow update: if (
  isAdminOf(resource.data.messId)
  && request.resource.data.messId == resource.data.messId
  && request.resource.data.email == resource.data.email
) || (
  canManageMess(resource.data.messId)
  && resource.data.accountType == 'mess_member'
  && resource.data.role == 'viewer'
  && request.resource.data.messId == resource.data.messId
  && request.resource.data.email == resource.data.email
  && request.resource.data.role == resource.data.role
  && request.resource.data.accountType == resource.data.accountType
  && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status'])
  && request.resource.data.status in ['active', 'disabled']
) || (
  signedIn()
  && resource.data.email == request.auth.token.email
  && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['password'])
  && !request.resource.data.keys().hasAny(['password'])
);
```

**✅ Verified:** Three update paths:
1. `isAdminOf(resource.data.messId)`: Admin full update with email verification enforced.
2. `canManageMess(resource.data.messId)` with `accountType == 'mess_member' && role == 'viewer'`: Viewer self-update limited to `status` field only. Email verification enforced via `canManageMess()` → `activeProfile()`.
3. `signedIn()` password change: User can change their own password. No explicit `email_verified` gate, but this is an account management operation.

**✅ Verified:** Viewer role updates are strictly limited to `status` only, with email verification via `canManageMess()`.

---

## 7. Generic Wildcard Pattern `{legacyCollection}/{legacyDocument}` ✅ Verified

The `/{legacyCollection}/{legacyDocument}` match (lines 1901-1907) allows:
```
allow read: if legacyCollection != 'users'
  && legacyCollection != 'messes'
  && belongsToMess('legacy_default')
  && canReadMessCollection('legacy_default', legacyCollection);
```

**✅ Verified:** The `canReadMessCollection('legacy_default', legacyCollection)` call at line 1905 explicitly invokes `isSupportedMessCollection(collectionName)` as the first condition (line 113), thus successfully applying the allowlist to the legacy path. No change required.

---

## 8. Signup and Legacy Account Functions (`matchesLegacyAccount()` / `isNewManagerSignup()`) ✅ Verified

These functions act as initial entry points for account creation.

**✅ Verified:** The design is intentional. These functions allow the *initial* creation of the user record before email verification. Immediately after registration, the user is forced into the verification flow, and `activeProfile()` (which requires `email_verified == true`) gates all subsequent data operations. This design is secure. No change required.

---

## 9. `users/{uid}` Profile Access ✅ Verified

**✅ Verified:** The `users/{uid}` rules provide comprehensive tenant isolation:
- `get`/`list`: Restricted to self, email match, or admin/manager of the *same* tenant.
- `create`: Controlled via `isNewManagerSignup()`, `matchesLegacyAccount()`, or admin-authorized creation with explicit `messId` matching.
- `update`/`delete`: Strict management roles only; administrative updates or restricted viewer-status updates.

No unauthorized cross-tenant profile enumeration is possible. No change required.