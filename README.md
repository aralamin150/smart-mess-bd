# Smart Mess BD

Professional Cloud Based Mess Management Software for Bangladesh.

---

# Features

✅ Firebase Authentication

✅ Member Management

✅ Meal Entry System

✅ Expense Management

✅ Monthly Bill Generator

✅ Reports Dashboard

✅ Meal totals and monthly summaries

✅ Dark Mode

✅ Loading Spinner

✅ Toast Notification

✅ Mobile Responsive UI

✅ Firebase Cloud Database

✅ Separate mess-manager accounts with tenant-isolated data

✅ Meal entry editing

✅ One-click Bangla/English switch

✅ Mobile responsive layout with page zoom and text-size controls

✅ Report export to Excel (.xlsx), PDF, and JPG

---

# Technology Stack

- HTML5
- CSS3
- JavaScript
- Bootstrap 5
- Firebase Authentication
- Firebase Firestore
- Firebase Cloud Functions (2nd gen, TypeScript, Admin SDK)
- Firebase Hosting

---

# Project Structure

```bash
SmartMessBD/
│
├── index.html
├── login.html
├── dashboard.html
│
├── assets/
│   ├── css/
│   ├── js/
│   ├── images/
│
├── pages/
│   ├── members/
│   ├── meals/
│   ├── expenses/
│   ├── reports/
│   ├── settings/
│
├── firebase/
│   ├── firebase-config.js
│   ├── tenant-data.js
│
├── functions/
│   ├── src/index.ts
│   ├── src/core/roles.ts
│   ├── src/core/recovery.ts
│   └── test/
│
├── components/
│   ├── navbar.html
│   ├── footer.html
│   ├── loader.html
```

---

# Firebase Setup

## Step 1

Create Firebase Project

## Step 2

Enable Authentication

```bash
Authentication
→ Email/Password
→ Enable
```

## Step 3

Enable Firestore Database

```bash
Firestore Database
→ Create Database
→ Start in Production Mode and deploy the Firestore rules before use
```

## Multiple Mess Managers

The Login page offers **Create Mess Account**. The User Management page offers **New Mess Manager** to active administrators with verified email. Both create the profile, Mess, and settings together under the new account's Firebase UID. If setup fails, retry with the same email and password. A completed registration keeps its existing profile, name, and settings.

### Legacy account recovery

Prepare the legacy email index before enabling the updated registration and login together. Use a complete, locally reviewed inventory of the project. Include profile and Firebase Auth account metadata only. Omit passwords, password hashes, tokens, and reset links. The input has two arrays, with fields as shown below. Include `messId`, `status`, and `accountType` when present in a source profile.

```json
{
  "profiles": [
    {"id":"old-manager","username":"old-manager","email":"manager@example.invalid","role":"admin","status":"active"}
  ],
  "authAccounts": [
    {"uid":"firebase-auth-uid","email":"manager@example.invalid","emailVerified":true,"disabled":false}
  ]
}
```

Run `node tools/prepare-legacy-account-links.mjs <metadata-inventory.json>` to preview the index. An authorized operator must review the entries and record them through the Firebase console or an existing trusted admin workflow during an approved rollout. Include pending and ambiguous entries so those addresses cannot register a replacement Mess. Keep the source profiles intact.

For an unmatched profile, an operator must verify the person's identity and ownership of the existing Mess before provisioning one Firebase Auth identity, or reuse a confirmed existing identity. The account holder verifies the mailbox and sets their own password through Firebase. Review the refreshed inventory before approving the link. Conflicting, disabled, or unverified records stay on hold. Legacy users sign in with the approved Firebase account and retain their original tenant and role. Login leaves existing financial records and username-keyed profiles in place. Records that exist only in old top-level collections need separate review before they can appear in tenant-scoped financial views.

## Member Invitations (P01)

Managers can create a pending member invitation from Member Management by entering the member's email. The app creates a link but does not send an invitation email; the manager must copy and share the link securely. The invited person signs in or creates their own account, verifies the invited email, and accepts the invitation. The manager's session never creates the member's Authentication account.

Invited members currently receive the minimum secure `viewer` role: they can see their own membership status and have no operational or financial permissions. Managers can revoke pending invitations, deactivate accepted memberships, reactivate them, and view append-only membership audit events. Historical member and financial records are retained.

Member backup restore merges business fields only; it does not overwrite authentication links, invitation state, roles, or permissions.

Phone invitations, invitation expiry, multi-mess membership for one Authentication account, and manager-granted operational permissions are not enabled. The Firebase Console's actual Email/Password and Phone provider settings must be confirmed before production use; phone OTP is not simulated. Firebase Rules must be deployed separately after review.

## Member Dashboard (P02)

Verified, accepted `mess_member` accounts open the Member Dashboard. It loads the signed-in user's own profile and tenant membership using the Firebase UID and the P01 profile's `messId`/`memberId`; it does not use browser storage as authorization evidence. The page shows the member's name, verified email, tenant name when readable, viewer role, membership/acceptance status, available permission labels, and stored dates. It does not show internal UIDs or document IDs.

The dashboard does not query meals, deposits, expenses, activity logs, or other members' records. Current member permissions are not scoped to a specific member in the existing data rules, so personal activity is reported as unavailable rather than showing mess-wide data or fabricated balances. Inactive members see a status-only screen; manager/admin accounts retain the existing dashboard.

No P02 Firestore Rules or schema changes were made. The local P01 rules still need separate review and deployment before the invitation/member flow can work against production data.

## Firebase Password Reset

The login page's **Forgot Password?** link opens a dedicated reset-request page. It normalizes the email and calls Firebase Authentication's `sendPasswordResetEmail` using the existing Firebase Auth instance. Firebase sends its standard secure action link; the app does not collect a new password or handle reset action codes itself. For privacy, successful requests and `auth/user-not-found` show the same confirmation message. Invalid addresses, disabled reset provider, throttling, and network failures are reported.

Before using this flow in production, enable Email/Password in Firebase Authentication and verify the project's password-reset email template and authorized domains in Firebase Console. Email delivery and the Firebase Console settings have not been verified from this workspace. The code change is local; no Firebase Hosting or rules deployment was made.

## Secure backend and recovery workflow

The `functions/` directory contains the production backend boundary. It uses
Firebase Cloud Functions 2nd gen, TypeScript, and the Firebase Admin SDK. The
browser never receives Admin credentials and no callable accepts a tenant ID
without re-checking the authenticated profile, verified email, active status,
Mess root, and server-side role.

The callable endpoints are:

- `provisionManagedUser` — creates the role-bearing profile after the normal
  Firebase Auth signup; only an active Admin can provision it.
- `manageRole` — grants/revokes Admin, Manager, Viewer, and the supported
  operational permissions. It rejects self-escalation, cross-Mess targets,
  inactive memberships, and removal of the last active Admin.
- `setUserStatus` — performs audited activation/disablement without deleting
  historical records.
- `createTenantBackup` — exports the existing tenant collections through the
  server boundary and excludes secrets and Auth credentials.
- `dryRunRecovery` and `executeRecovery` — validate schema, tenant IDs,
  document IDs, integer-cent financial fields, member/fund relationships, and
  existing-record conflicts. Dry-run creates an expiring recovery plan;
  execution requires a different active Admin from the same Mess than the
  initiator. Both profiles and the Mess root are re-read inside the commit
  transaction before any write. It commits new records plus immutable recovery
  audit history in one Firestore transaction. Existing conflicts are never
  overwritten.
- `getRecoveryReport` — reads a server-created recovery report for the same
  active Mess only.

Role and recovery operations use idempotency documents and a server-side rate
limit. Internal idempotency, rate-limit, and recovery-plan collections are
denied to browser writes in `firestore.rules`. Recovery is intentionally capped
at 300 records and 450 transaction references per atomic operation; larger or
highly-linked backups must be reviewed and split by an approved operator rather
than partially importing data. Financial collections require an explicit
`messId`; ordinary nested Mess collections use their tenant path for ownership
to preserve the documented legacy schema. Any present `messId` is still
required to match the path tenant. Linked fund transactions, deposits,
reimbursements, expenses, and reconciliation adjustments must point to each
other consistently. The only supported financial no-link cases are standalone
`opening_balance`/`other_income` transactions and zero-difference
reconciliations; deposits and settled reimbursements without reciprocal fund
transactions are rejected. Legacy compatibility is limited to profiles without
subscription fields and ordinary path-owned documents whose existing schema
does not carry `messId`.

Subscription compatibility is explicit: a profile with no subscription fields
retains the legacy active-membership behavior. If `subscriptionStatus` is
present, it must be `active`, `trial`, or `paid`; if `subscriptionExpiresAt` is
present, it must be a valid Firestore Timestamp/Date-like value in the future.
Strings, numbers, null, malformed timestamp objects, expired values, and
unsupported statuses fail closed.

### Local setup and emulator testing

Install both dependency sets, then build and run the non-emulator tests:

```bash
npm ci
npm ci --prefix functions
npm run test:all
```

For authenticated Firestore/Auth/Functions emulator testing, install a Java
runtime and Firebase CLI, then run:

```bash
firebase emulators:start --project demo-smart-mess --only auth,firestore,functions
```

The complete Rules Emulator suite can be run with the pinned local CLI:

```bash
npm run test:rules:emulator
```

In a second terminal, set the emulator hosts for any emulator-aware test
process and run the rules suites. Never point these commands at the production
project. The current workspace has no Java runtime, so Rules Emulator
compilation is a local follow-up requirement rather than a claimed production
verification.

`.env.example` contains only local non-secret limits. `ENFORCE_APP_CHECK=false`
keeps existing clients compatible until App Check is initialized in every
supported client. Set it to `true` only after that client rollout; callable
endpoints pass the setting to Firebase's 2nd-gen App Check enforcement. Do not
commit service account JSON files, private keys, or production `.env` files.

### Manual deployment commands

Deployment is deliberately separate from CI and was not run for this change.
After review, authentication/provider settings, rules, indexes, and staging
data have been approved, deploy explicitly:

```bash
npm ci --prefix functions
npm run build:backend
firebase deploy --only functions --project smart-mess-bd
firebase deploy --only firestore:rules --project smart-mess-bd
node tools/prepare-hosting.mjs
firebase deploy --only hosting --project smart-mess-bd
```

Do not run the deployment commands as part of tests. Review the generated
Hosting directory and the Rules diff first; no production data deletion or
live restore is part of deployment.

---

# Reports and Display Controls

Report Excel, PDF, and JPG exports are generated in the browser. The report data is not uploaded for conversion; export libraries are fetched from jsDelivr on first use, so an internet connection is required.

Page zoom and text-size preferences are stored in the browser and apply across the app.

## Monthly Close

Open **Reports → Monthly Close** as an active, verified manager or admin. The
existing page and controller are
[`pages/reports/monthly-close.html`](pages/reports/monthly-close.html) and
[`assets/js/monthly-close.js`](assets/js/monthly-close.js).
[`monthly-close-helpers.mjs`](assets/js/monthly-close-helpers.mjs) validates and
calculates the snapshot. [`monthly-close-store.mjs`](assets/js/monthly-close-store.mjs)
uses authenticated Firestore REST transactions for the source queries and commit.
[`firestore.rules`](firestore.rules) checks authorization and permitted writes.

Monthly Close requires one trusted baseline at
`messes/{messId}/monthlyCloseControl/sequence`. It stores `baselineMonth`,
`initializedAt` and `initializedBy`. Managers and admins can read their own
Mess baseline. Provisioning is an operator-only action, outside the app.
Until an operator initializes the baseline, existing snapshots stay readable
and close and reopen actions are blocked.

Enter a confirmed charge for every member, including an explicit zero where
appropriate. A matching immediately preceding close supplies the opening due
and credit. For unresolved openings, enter amounts you verified against
historical records. Current member due or advance balances do not supply
historical openings. One cent is one poisha.

```text
netCents = openingDueCents - openingCreditCents + confirmedChargeCents - allocatedPaidDepositCents
closingDueCents = max(0, netCents)
closingCreditCents = max(0, -netCents)
```

Positive net is due from the member and negative net is member credit. Zero
leaves both balances zero. Duplicate or ambiguous receipts, invalid amounts,
inconsistent period fields and unsafe totals stop close. Meal and expense
summaries give context. Monthly Close has no verified consumed-food ledger
and generates no meal rate or food bill.

The current state remains in `messes/{messId}/monthlyCloses/{YYYY-MM}`. Its
tenant's `monthlyCloseEvents/{eventId}` stores immutable close snapshots and
reopen reasons. Reopen binds to the exact version and close event reviewed.
Re-close updates only the permitted current fields, advances the version once
and preserves earlier events and reopen metadata. The locked table reads
committed fields directly.

Firestore Rules use the verified UID profile to authorize same-Mess managers
and admins. Only the baseline month can close without a predecessor. Later
closes require the immediately preceding month and its matching close event.
Only the final closed month can reopen. Rules retain the Asia/Dhaka month
boundary and check guarded financial writes against both the pre-commit and
final period state. The sequence relies on a verified bootstrap. Rules do
not recompute financial snapshots from tenant collections.

The [operator tool](tools/provision-monthly-close-baseline.mjs) defaults to
read-only review. It checks every existing month and event for gaps, version
conflicts, broken links, orphaned events, and a contiguous closed prefix
followed by a reopened suffix. An approved `--apply` run repeats those checks
and can create only the missing singleton. See the [operator procedure and
IAM permissions](SMART_MESS_BD_UPGRADE_REPORT.md#trusted-operator-procedure)
before any provisioning.

**P11 verification** 69 Node tests and 75 JavaScript/MJS syntax checks passed.
The local Firestore Emulator compiled the optimized Rules. First close,
sequential close, reopen, and re-close with both neighboring states present
committed within the lifecycle Rules limits. All 14 original Emulator cases
passed. The full suite recorded 21 passes and 5 failures, including the failed
parent of two source-race subtests. Four strict mutation attempts timed out
before the competing write could commit. Monthly Close remains **BLOCKED FOR
PRODUCTION** pending resolved race checks and authenticated Spark staging and
browser verification. The [P11 report](SMART_MESS_BD_UPGRADE_REPORT.md#17-p11-firestore-rules-expression-optimization)
records the individual results, access-call bounds and staging plan.

# Updating the Existing Firebase Project

Prepare the local Hosting files for the existing `smart-mess-bd` project with:

```bash
node tools/prepare-hosting.mjs
```

`firebase.json` publishes only the generated `hosting-public` directory and rebuilds it before a Hosting deployment. Production remains blocked pending the hosted Monthly Close race proof. See the [P21 launch checklist](SMART_MESS_BD_UPGRADE_REPORT.md#29-p21--deployment-preparation) for the separately approved Rules and Hosting steps.

---

# Meal totals and cost availability

```text
Total Meals = Breakfast + Lunch + Dinner
```

The app only calculates a meal rate when it has a complete, uniquely referenced,
verified consumed-food cost source for the same month. Bazaar purchases and
general expense totals are not proof that food was consumed, so the existing
expense schema cannot currently establish an authoritative meal rate or meal
bill. Reports show these amounts as unavailable instead of estimating them.
No inventory/consumption ledger or new database schema was introduced.

---

# Developer Information

Developer Name:
Md. Alamin Hossain

Email:
alaminttg@gmail.com

Mobile:
01799750350

Location:
Sirajganj

Facebook:
https://facebook.com/Alaminkhanofficial

YouTube:
https://youtube.com/Alaminitbd

Instagram:
Alaminitbe

X:
https://x.com/Alaminitbd

---

# Smart Mess BD

Professional Responsive Mess Management Software.
