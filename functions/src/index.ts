import { createHash, randomUUID } from "node:crypto";
import { initializeApp } from "firebase-admin/app";
import { getAuth, type UserRecord } from "firebase-admin/auth";
import {
  FieldValue,
  Timestamp,
  getFirestore,
  type DocumentReference,
  type DocumentSnapshot,
  type QuerySnapshot,
  type Transaction
} from "firebase-admin/firestore";
import { HttpsError, onCall, type CallableRequest } from "firebase-functions/v2/https";
import { logger } from "firebase-functions";
import { setGlobalOptions } from "firebase-functions/v2/options";
import {
  canonicalize,
  assertDocumentId,
  assertIdempotencyKey,
  assertNonEmptyString,
  isActiveMembership,
  isRole,
  normalizeEmail,
  normalizePermissions,
  normalizeMessActionPermissions,
  type ProfileLike,
  type Role
} from "./core/security.js";
import { validateRoleMutation, validateStatusMutation } from "./core/roles.js";
import {
  RECOVERY_COLLECTIONS,
  MAX_RECOVERY_REFERENCES,
  classifyRecovery,
  normalizeBackup,
  stripDocumentId,
  summarizeClassification,
  validateRecoveryApproval,
  validateFinancialRelationships,
  withDocumentId,
  type BackupPayload,
  type BackupRecord,
  type RecoveryCollection,
  type RecoveryReport
} from "./core/recovery.js";

initializeApp();
const db = getFirestore();
const adminAuth = getAuth();
const REGION = process.env.FUNCTIONS_REGION || "asia-south1";
// The UID is an identifier, not an authentication secret. Authorization still requires a verified Firebase token.
const GLOBAL_ADMIN_UID = process.env.GLOBAL_ADMIN_UID || "PGtTb4jI9sSSLKiDjavxijlU5ft2";
const RATE_LIMIT_WINDOW_SECONDS = parsePositiveInt(process.env.RATE_LIMIT_WINDOW_SECONDS, 60, 3600);
const RATE_LIMIT_MAX_REQUESTS = parsePositiveInt(process.env.RATE_LIMIT_MAX_REQUESTS, 30, 1000);
const RECOVERY_PLAN_TTL_MINUTES = parsePositiveInt(process.env.RECOVERY_PLAN_TTL_MINUTES, 30, 1440);
const CALLABLE_OPTIONS = { enforceAppCheck: process.env.ENFORCE_APP_CHECK === "true" };

setGlobalOptions({
  region: REGION,
  maxInstances: 10,
  memory: "256MiB",
  timeoutSeconds: 120
});

function parsePositiveInt(value: string | undefined, fallback: number, maximum: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= maximum ? parsed : fallback;
}

function inputObject(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new HttpsError("invalid-argument", "Request data must be an object.");
  }
  return data as Record<string, unknown>;
}

function requestUid(request: CallableRequest<unknown>): string {
  if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Authentication is required.");
  if (request.auth.token.email_verified !== true) {
    throw new HttpsError("permission-denied", "A verified email is required for this operation.");
  }
  return request.auth.uid;
}

function asProfile(snapshot: DocumentSnapshot, uid: string): ProfileLike & { uid: string } {
  if (!snapshot.exists) throw new HttpsError("permission-denied", "The authenticated profile is unavailable.");
  return { uid, ...(snapshot.data() as ProfileLike) };
}

function isGlobalAdminRequest(request: CallableRequest<unknown>): boolean {
  const configuredUid = GLOBAL_ADMIN_UID;
  return typeof configuredUid === "string"
    && configuredUid.length > 0
    && request.auth?.uid === configuredUid
    && request.auth.token.globalAdmin === true
    && request.auth.token.email_verified === true;
}

function actorFromSnapshot(
  snapshot: DocumentSnapshot,
  uid: string,
  messId: string,
  allowedRoles: Role[],
  globalAdmin = false,
  membershipSnapshot?: DocumentSnapshot
): ProfileLike & { uid: string; messId: string; role: Role } {
  const profile = asProfile(snapshot, uid);
  const membership = membershipSnapshot?.exists ? membershipSnapshot.data() : null;
  const actor = membership ? { ...profile, ...membership, uid } : profile;
  const hasLegacyMembership = !membership && profile.messId === messId;
  if ((!globalAdmin && !hasLegacyMembership && !membership) ||
      !isActiveMembership(profile) || !isActiveMembership(actor) ||
      (!globalAdmin && (!isRole(actor.role) || !allowedRoles.includes(actor.role as Role)))) {
    throw new HttpsError("permission-denied", "The authenticated account is no longer authorized for this Mess.");
  }
  if (membership && membership.messId !== messId) {
    throw new HttpsError("permission-denied", "The Mess membership does not match the selected Mess.");
  }
  if (globalAdmin && !allowedRoles.includes("admin")) {
    throw new HttpsError("permission-denied", "Global Admin access is not permitted for this operation.");
  }
  return { ...actor, uid, messId, role: globalAdmin ? "admin" : actor.role as Role };
}

async function requireActor(
  request: CallableRequest<unknown>,
  messIdInput: unknown,
  allowedRoles: Role[]
): Promise<ProfileLike & { uid: string; messId: string; role: Role; globalAdmin?: boolean }> {
  const uid = requestUid(request);
  let messId: string;
  try {
    messId = assertDocumentId(messIdInput, "messId");
  } catch (error) {
    throw new HttpsError("invalid-argument", error instanceof Error ? error.message : "messId is invalid.");
  }
  const [profileSnapshot, messSnapshot, membershipSnapshot] = await Promise.all([
    db.doc(`users/${uid}`).get(),
    db.doc(`messes/${messId}`).get(),
    db.doc(`messes/${messId}/memberships/${uid}`).get()
  ]);
  const profile = asProfile(profileSnapshot, uid);
  if (!messSnapshot.exists || typeof messSnapshot.data()?.ownerUid !== "string") {
    throw new HttpsError("permission-denied", "The requested Mess does not exist or has no owner.");
  }
  const globalAdmin = isGlobalAdminRequest(request);
  const membership = membershipSnapshot.exists ? membershipSnapshot.data()! : null;
  const actor = membership ? { ...profile, ...membership, uid } : profile;
  const legacyMembership = !membership && profile.messId === messId;
  if ((!globalAdmin && !membership && !legacyMembership) ||
      !isActiveMembership(actor) ||
      (!globalAdmin && (!isRole(actor.role) || !allowedRoles.includes(actor.role as Role))) ||
      (globalAdmin && !allowedRoles.includes("admin"))) {
    throw new HttpsError("permission-denied", "The authenticated account is not authorized for this Mess.");
  }
  return { ...actor, uid, messId, role: globalAdmin ? "admin" : actor.role as Role, globalAdmin };
}

export const listMyMessMemberships = onCall(CALLABLE_OPTIONS, async (request) => {
  const uid = requestUid(request);
  if (request.auth?.token.email_verified !== true) {
    throw new HttpsError("permission-denied", "A verified email is required.");
  }
  const profileSnapshot = await db.doc(`users/${uid}`).get();
  const profile = asProfile(profileSnapshot, uid);
  if (!isActiveMembership(profile)) {
    throw new HttpsError("permission-denied", "This account is inactive.");
  }
  const membershipSnapshot = await db.collectionGroup("memberships")
    .where("uid", "==", uid)
    .limit(100)
    .get();
  const memberships = membershipSnapshot.docs
    .map((item) => item.data())
    .filter((item) => typeof item.messId === "string" && isActiveMembership(item));
  const hasPrimaryMembershipRecord = typeof profile.messId === "string" &&
    membershipSnapshot.docs.some((item) => item.data().messId === profile.messId);
  if (typeof profile.messId === "string" && isActiveMembership(profile) &&
      !hasPrimaryMembershipRecord) {
    memberships.push({
      uid,
      messId: profile.messId,
      role: profile.role,
      status: profile.status ?? "active",
      accountType: profile.accountType ?? "user",
      memberId: profile.memberId ?? null,
      invitationId: profile.invitationId ?? null,
      permissions: profile.permissions ?? [],
      actionPermissions: profile.actionPermissions ?? []
    });
  }
  const unique = new Map<string, Record<string, unknown>>();
  for (const membership of memberships) {
    const messId = String(membership.messId);
    if (!unique.has(messId)) unique.set(messId, membership);
  }
  const entries = [...unique.entries()];
  const messSnapshots = entries.length
    ? await db.getAll(...entries.map(([messId]) => db.doc(`messes/${messId}`)))
    : [];
  return entries.flatMap(([messId, membership], index) => {
    const mess = messSnapshots[index];
    if (!mess.exists || typeof mess.data()?.ownerUid !== "string") return [];
    return [{
      messId,
      messName: String(mess.data()?.name ?? mess.data()?.messName ?? messId),
      role: isRole(membership.role) ? membership.role : "member",
      status: membership.status ?? "active",
      accountType: typeof membership.accountType === "string" ? membership.accountType
        : (profile.accountType ?? "user"),
      memberId: typeof membership.memberId === "string" ? membership.memberId
        : (profile.messId === messId && typeof profile.memberId === "string" ? profile.memberId : null),
      invitationId: typeof membership.invitationId === "string" ? membership.invitationId
        : (profile.messId === messId && typeof profile.invitationId === "string" ? profile.invitationId : null),
      permissions: Array.isArray(membership.permissions) ? membership.permissions : [],
      actionPermissions: Array.isArray(membership.actionPermissions) ? membership.actionPermissions : []
    }];
  });
});

export const listMessAccounts = onCall(CALLABLE_OPTIONS, async (request) => {
  const messId = assertDocumentId(
    (request.data as Record<string, unknown> | undefined)?.messId,
    "messId"
  );
  await requireActor(request, messId, ["admin"]);
  const [membershipSnapshot, legacySnapshot] = await Promise.all([
    db.collection(`messes/${messId}/memberships`).limit(200).get(),
    db.collection("users").where("messId", "==", messId).limit(200).get()
  ]);
  const membershipByUid = new Map<string, Record<string, unknown>>();
  for (const item of membershipSnapshot.docs) {
    membershipByUid.set(item.id, item.data());
  }
  const uids = [...new Set([
    ...membershipSnapshot.docs.map((item) => item.id),
    ...legacySnapshot.docs.map((item) => item.id)
  ])].slice(0, 200);
  const profileSnapshots = uids.length
    ? await db.getAll(...uids.map((uid) => db.doc(`users/${uid}`)))
    : [];
  return profileSnapshots.flatMap((snapshot, index) => {
    const uid = uids[index];
    const profile = snapshot.data();
    const membership = membershipByUid.get(uid);
    if (!profile || (!membership && profile.messId !== messId)) return [];
    const account = membership ? { ...profile, ...membership } : profile;
    const actionPermissions = Array.isArray(account.actionPermissions)
      ? account.actionPermissions
      : [];
    return [{
      uid,
      username: String(account.username ?? account.name ?? ""),
      email: String(account.email ?? ""),
      role: isRole(account.role) ? account.role : "viewer",
      status: ["active", "Active", undefined].includes(profile.status) ? String(account.status ?? "active") : String(profile.status),
      accountType: String(account.accountType ?? "user"),
      memberId: typeof account.memberId === "string" ? account.memberId : null,
      actionPermissions
    }];
  });
});

export const acceptMessInvitation = onCall(CALLABLE_OPTIONS, async (request) => {
  const uid = requestUid(request);
  if (request.auth?.token.email_verified !== true) {
    throw new HttpsError("permission-denied", "Verify your email before accepting a Mess invitation.");
  }
  const data = request.data as Record<string, unknown>;
  const messId = assertDocumentId(data.messId, "messId");
  const invitationId = assertDocumentId(data.invitationId, "invitationId");
  const email = normalizeEmail(String(request.auth.token.email ?? ""));
  if (!email) throw new HttpsError("permission-denied", "A verified account email is required.");
  const invitationRef = db.doc(`messes/${messId}/invitations/${email}`);
  const memberRef = db.doc(`messes/${messId}/members/${assertDocumentId(data.memberId, "memberId")}`);
  const profileRef = db.doc(`users/${uid}`);
  const membershipRef = db.doc(`messes/${messId}/memberships/${uid}`);
  const messRef = db.doc(`messes/${messId}`);
  const auditRef = db.collection(`messes/${messId}/membershipAudit`).doc();
  return db.runTransaction(async (transaction) => {
    const [invitationSnapshot, memberSnapshot, profileSnapshot, membershipSnapshot, messSnapshot] = await Promise.all([
      transaction.get(invitationRef), transaction.get(memberRef), transaction.get(profileRef),
      transaction.get(membershipRef), transaction.get(messRef)
    ]);
    if (!messSnapshot.exists || typeof messSnapshot.data()?.ownerUid !== "string") {
      throw new HttpsError("not-found", "Mess not found.");
    }
    if (!invitationSnapshot.exists || !memberSnapshot.exists) {
      throw new HttpsError("not-found", "Invitation or member record not found.");
    }
    const invitation = invitationSnapshot.data()!;
    const member = memberSnapshot.data()!;
    if (invitation.invitationId !== invitationId || invitation.messId !== messId ||
        invitation.memberId !== memberRef.id ||
        normalizeEmail(String(invitation.email ?? "")) !== email || invitation.status !== "pending") {
      throw new HttpsError("failed-precondition", "Invitation is invalid, replaced, or no longer pending.");
    }
    if (member.status !== "Active" || member.accessStatus !== "pending" ||
        member.invitationId !== invitationId || normalizeEmail(String(member.invitationEmail ?? "")) !== email ||
        (member.authUid && (!membershipSnapshot.exists || member.authUid !== uid))) {
      throw new HttpsError("failed-precondition", "This membership is no longer eligible for acceptance.");
    }
    const existingMembership = membershipSnapshot.exists ? membershipSnapshot.data()! : null;
    if (existingMembership && (
      existingMembership.messId !== messId ||
      (existingMembership.uid && existingMembership.uid !== uid) ||
      existingMembership.memberId !== memberRef.id ||
      !["disabled", "inactive", "deactivated", "suspended"].includes(String(existingMembership.status ?? "").toLowerCase()) ||
      existingMembership.accountType !== "mess_member"
    )) {
      throw new HttpsError("already-exists", "This account already has an active or differently linked membership in the selected Mess.");
    }
    const existingProfile = profileSnapshot.exists ? profileSnapshot.data()! : null;
    if (existingProfile && (
      normalizeEmail(String(existingProfile.email ?? "")) !== email ||
      !["active", "Active", undefined].includes(existingProfile.status)
    )) {
      throw new HttpsError("failed-precondition", "The existing account cannot accept this invitation.");
    }
    if (!existingProfile) {
      transaction.create(profileRef, {
        username: member.name,
        email,
        role: "viewer",
        accountType: "mess_member",
        messId,
        memberId: memberRef.id,
        invitationId,
        invitationEmail: email,
        status: "active",
        createdAt: FieldValue.serverTimestamp()
      });
    }
    const membershipData = {
      uid,
      messId,
      role: "viewer",
      accountType: "mess_member",
      memberId: memberRef.id,
      status: "active",
      permissions: [],
      actionPermissions: [],
      invitationId,
      joinedAt: FieldValue.serverTimestamp(),
      ...(existingMembership
        ? {
            rejoinedAt: FieldValue.serverTimestamp(),
            rejoinCount: Math.max(0, Number(existingMembership.rejoinCount) || 0) + 1
          }
        : { createdAt: FieldValue.serverTimestamp() })
    };
    if (existingMembership) {
      transaction.update(membershipRef, membershipData);
    } else {
      transaction.create(membershipRef, membershipData);
    }
    transaction.update(invitationRef, {
      status: "accepted",
      acceptedUid: uid,
      acceptedAt: FieldValue.serverTimestamp()
    });
    transaction.update(memberRef, {
      authUid: uid,
      accessStatus: "active",
      acceptedAt: FieldValue.serverTimestamp()
    });
    transaction.create(auditRef, {
      messId,
      actorUid: uid,
      actorRole: "viewer",
      targetMemberId: memberRef.id,
      targetUid: uid,
      targetInvitationId: invitationId,
      action: "invitation_accepted",
      beforeStatus: "pending",
      afterStatus: "active",
      createdAt: FieldValue.serverTimestamp()
    });
    return { messId, memberId: memberRef.id, role: "viewer", status: "active" };
  });
});

function hashValue(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalize(value)))
    .digest("hex");
}

function idempotencyRef(messId: string, operation: string, key: string): DocumentReference {
  return db.doc(`messes/${messId}/operationIdempotency/${hashValue(`${operation}:${key}`)}`);
}

function rateLimitRef(messId: string, uid: string, operation: string, bucket: number): DocumentReference {
  return db.doc(`messes/${messId}/securityRateLimits/${hashValue(`${uid}:${operation}:${bucket}`)}`);
}

async function consumeRateLimit(messId: string, uid: string, operation: string): Promise<void> {
  const bucket = Math.floor(Date.now() / 1000 / RATE_LIMIT_WINDOW_SECONDS);
  const ref = rateLimitRef(messId, uid, operation, bucket);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const currentCount = snapshot.exists && Number(snapshot.data()?.count) || 0;
    if (currentCount >= RATE_LIMIT_MAX_REQUESTS) {
      throw new HttpsError("resource-exhausted", "Too many requests. Please retry later.");
    }
    transaction.set(ref, {
      uid,
      operation,
      bucket,
      count: currentCount + 1,
      expiresAt: Timestamp.fromMillis((bucket + 1) * RATE_LIMIT_WINDOW_SECONDS * 1000),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
  });
}

function mapUnexpectedError(error: unknown, context: string): HttpsError {
  if (error instanceof HttpsError) return error;
  logger.error(context, {
    errorType: error instanceof Error ? error.name : "unknown",
    errorCode: error instanceof Error && "code" in error ? String(error.code) : undefined
  });
  return new HttpsError("internal", "The secure backend operation could not be completed.");
}

async function activeAdminCount(
  transaction: Transaction,
  legacySnapshot: QuerySnapshot,
  membershipSnapshot: QuerySnapshot
): Promise<number> {
  const membershipIds = new Set(membershipSnapshot.docs.map((doc) => doc.id));
  const candidates = new Set<string>();
  for (const doc of membershipSnapshot.docs) {
    const data = doc.data();
    if (data.role === "admin" && isActiveMembership(data)) candidates.add(doc.id);
  }
  for (const doc of legacySnapshot.docs) {
    if (membershipIds.has(doc.id)) continue;
    const data = doc.data();
    if (data.role === "admin" && isActiveMembership(data)) candidates.add(doc.id);
  }
  const profiles = await Promise.all(
    [...candidates].map((uid) => transaction.get(db.doc(`users/${uid}`)))
  );
  return profiles.filter((profile) => profile.exists &&
    ["active", "Active", undefined].includes(profile.data()?.status as string | undefined)
  ).length;
}

function parseRoleRequest(data: Record<string, unknown>): {
  messId: string;
  targetUid: string;
  role?: unknown;
  permissions?: unknown;
  idempotencyKey: string;
} {
  try {
    return {
      messId: assertDocumentId(data.messId, "messId"),
      targetUid: assertDocumentId(data.targetUid, "targetUid"),
      role: data.role,
      permissions: data.permissions,
      idempotencyKey: assertIdempotencyKey(data.idempotencyKey)
    };
  } catch (error) {
    throw new HttpsError("invalid-argument", error instanceof Error ? error.message : "Invalid role request.");
  }
}

function parseStatusRequest(data: Record<string, unknown>): {
  messId: string;
  targetUid: string;
  status: "active" | "disabled";
  idempotencyKey: string;
} {
  try {
    const status = data.status;
    if (status !== "active" && status !== "disabled") throw new Error("status is invalid.");
    return {
      messId: assertDocumentId(data.messId, "messId"),
      targetUid: assertDocumentId(data.targetUid, "targetUid"),
      status,
      idempotencyKey: assertIdempotencyKey(data.idempotencyKey)
    };
  } catch (error) {
    throw new HttpsError("invalid-argument", error instanceof Error ? error.message : "Invalid status request.");
  }
}

function roleAuditData(
  messId: string,
  actor: ProfileLike & { uid: string; role: Role },
  targetUid: string,
  action: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  targetMemberId: string | null = null
): Record<string, unknown> {
  return {
    recordType: "role",
    messId,
    actorUid: actor.uid,
    actorRole: actor.role,
    targetUid,
    targetMemberId,
    action,
    before,
    after,
    createdAt: FieldValue.serverTimestamp()
  };
}

import { buildMemberId, buildMessId } from "./core/identifiers.js";

const MESS_CURRENCIES: Record<string, { countryCode: string; symbol: string; name: string }> = {
  BDT: { countryCode: "BD", symbol: "৳", name: "Bangladeshi Taka" },
  INR: { countryCode: "IN", symbol: "₹", name: "Indian Rupee" },
  USD: { countryCode: "US", symbol: "$", name: "US Dollar" },
  GBP: { countryCode: "GB", symbol: "£", name: "British Pound" },
  AED: { countryCode: "AE", symbol: "د.إ", name: "UAE Dirham" },
  SAR: { countryCode: "SA", symbol: "﷼", name: "Saudi Riyal" },
  QAR: { countryCode: "QA", symbol: "ر.ق", name: "Qatari Riyal" },
  KWD: { countryCode: "KW", symbol: "د.ك", name: "Kuwaiti Dinar" },
  OMR: { countryCode: "OM", symbol: "ر.ع.", name: "Omani Rial" },
  BHD: { countryCode: "BH", symbol: "د.ب", name: "Bahraini Dinar" },
  MYR: { countryCode: "MY", symbol: "RM", name: "Malaysian Ringgit" },
  SGD: { countryCode: "SG", symbol: "S$", name: "Singapore Dollar" },
  CAD: { countryCode: "CA", symbol: "C$", name: "Canadian Dollar" },
  AUD: { countryCode: "AU", symbol: "A$", name: "Australian Dollar" },
  EUR: { countryCode: "EU", symbol: "€", name: "Euro" },
  JPY: { countryCode: "JP", symbol: "¥", name: "Japanese Yen" },
  KRW: { countryCode: "KR", symbol: "₩", name: "South Korean Won" },
  TRY: { countryCode: "TR", symbol: "₺", name: "Turkish Lira" },
  PKR: { countryCode: "PK", symbol: "₨", name: "Pakistani Rupee" },
  NPR: { countryCode: "NP", symbol: "रू", name: "Nepalese Rupee" },
  LKR: { countryCode: "LK", symbol: "Rs", name: "Sri Lankan Rupee" },
  ZAR: { countryCode: "ZA", symbol: "R", name: "South African Rand" }
};

function bangladeshYear(): number {
  const year = new Intl.DateTimeFormat("en", { timeZone: "Asia/Dhaka", year: "numeric" }).format(new Date());
  return Number(year);
}

/** Server-only Mess ID allocation. Existing UID-based tenants are returned unchanged. */
export const provisionMess = onCall(CALLABLE_OPTIONS, async (request) => {
  const uid = requestUid(request);
  const authEmail = typeof request.auth?.token.email === "string" ? normalizeEmail(request.auth.token.email) : "";
  const data = inputObject(request.data);
  let managerName: string;
  let messName: string;
  try {
    managerName = assertNonEmptyString(data.managerName, "managerName", 120);
    messName = assertNonEmptyString(data.messName, "messName", 120);
  } catch (error) {
    throw new HttpsError("invalid-argument", error instanceof Error ? error.message : "Manager and Mess names are invalid.");
  }
  if (managerName.length < 2 || messName.length < 2) {
    throw new HttpsError("invalid-argument", "Manager and Mess names must contain at least two characters.");
  }
  const currencyCode = data.currencyCode === undefined ? "BDT" : typeof data.currencyCode === "string" ? data.currencyCode.trim() : "";
  const currency = MESS_CURRENCIES[currencyCode];
  if (!currency) throw new HttpsError("invalid-argument", "Unsupported currency code.");
  const countryCode = data.countryCode === undefined ? currency.countryCode : typeof data.countryCode === "string" ? data.countryCode.trim() : "";
  if (countryCode !== currency.countryCode) throw new HttpsError("invalid-argument", "Country and currency do not match.");
  const language = data.language === "bn" ? "bn" : data.language === "en" || data.language === undefined ? "en" : null;
  if (!language) throw new HttpsError("invalid-argument", "Unsupported language.");
  const year = bangladeshYear();
  const yearCode = String(year).slice(-2);
  const profileRef = db.doc(`users/${uid}`);
  const counterRef = db.doc(`systemCounters/messIds_${yearCode}`);

  try {
    return await db.runTransaction(async (transaction) => {
      const profileSnapshot = await transaction.get(profileRef);
      if (profileSnapshot.exists) {
        const profile = profileSnapshot.data()!;
        if (profile.email && normalizeEmail(profile.email) !== authEmail) {
          throw new HttpsError("permission-denied", "The existing profile belongs to another email.");
        }
        if (profile.accountType !== "mess_manager" || typeof profile.messId !== "string") {
          throw new HttpsError("already-exists", "This account already has a different profile.");
        }
        const existingMessRef = db.doc(`messes/${profile.messId}`);
        const existingMess = await transaction.get(existingMessRef);
        if (!existingMess.exists || existingMess.data()?.ownerUid !== uid) {
          throw new HttpsError("failed-precondition", "The existing Mess ownership record is incomplete. No new Mess was created.");
        }
        return { messId: profile.messId, created: false, legacy: profile.messId === uid };
      }

      const counterSnapshot = await transaction.get(counterRef);
      const currentSerial = Number(counterSnapshot.data()?.lastSerial ?? 0);
      if (!Number.isSafeInteger(currentSerial) || currentSerial < 0 || currentSerial >= 999999) {
        throw new HttpsError("resource-exhausted", "Mess ID serial allocation limit reached.");
      }
      const serial = currentSerial + 1;
      const messId = buildMessId(year, messName, managerName, serial);
      const messRef = db.doc(`messes/${messId}`);
      const collision = await transaction.get(messRef);
      if (collision.exists) {
        throw new HttpsError("aborted", "Mess ID collision detected. Please retry.");
      }
      const now = FieldValue.serverTimestamp();
      transaction.create(messRef, { name: messName, ownerUid: uid, createdAt: now, messId });
      transaction.create(profileRef, {
        username: managerName,
        email: authEmail,
        role: "manager",
        accountType: "mess_manager",
        messId,
        status: "active",
        createdAt: now
      });
      transaction.create(db.doc(`messes/${messId}/memberships/${uid}`), {
        uid,
        messId,
        role: "manager",
        status: "active",
        permissions: [],
        actionPermissions: [],
        joinedAt: now,
        createdAt: now,
        createdBy: uid
      });
      transaction.create(db.doc(`messes/${messId}/settings/mess_settings`), {
        messName,
        adminName: managerName,
        countryCode,
        currencyCode,
        currency: currency.symbol,
        currencyName: currency.name,
        language,
        currencyVersion: 1
      });
      transaction.set(counterRef, { year, lastSerial: serial, updatedAt: now }, { merge: true });
      return { messId, created: true, legacy: false };
    });
  } catch (error) {
    throw mapUnexpectedError(error, "provisionMess failed");
  }
});

/** Allocates a permanent per-Mess Member ID. A failed later write may leave a gap, never reuse an ID. */
export const allocateMemberId = onCall(CALLABLE_OPTIONS, async (request) => {
  const data = inputObject(request.data);
  const actor = await requireActor(request, data.messId, ["admin", "manager"]);
  if (actor.role === "manager" && Object.prototype.hasOwnProperty.call(actor, "actionPermissions")) {
    const permissions = actor.actionPermissions;
    if (!Array.isArray(permissions) || !permissions.includes("members.create")) {
      throw new HttpsError("permission-denied", "This Manager is not allowed to create members.");
    }
  }
  await consumeRateLimit(actor.messId, actor.uid, "allocateMemberId");
  const counterRef = db.doc(`messes/${actor.messId}/systemCounters/memberIds`);
  try {
    return await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(counterRef);
      const currentSerial = Number(snapshot.data()?.lastSerial ?? 0);
      if (!Number.isSafeInteger(currentSerial) || currentSerial < 0 || currentSerial >= 999999) {
        throw new HttpsError("resource-exhausted", "Member ID serial allocation limit reached.");
      }
      const serial = currentSerial + 1;
      const memberId = buildMemberId(actor.messId, serial);
      transaction.set(counterRef, {
        lastSerial: serial,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: actor.uid
      }, { merge: true });
      return { memberId, serial };
    });
  } catch (error) {
    throw mapUnexpectedError(error, "allocateMemberId failed");
  }
});

// Only the UID configured in the trusted Functions environment can activate the
// single Global Admin custom claim. Client profile fields are never sufficient.
export const activateGlobalAdmin = onCall(CALLABLE_OPTIONS, async (request) => {
  const uid = requestUid(request);
  const configuredUid = GLOBAL_ADMIN_UID;
  if (!configuredUid || uid !== configuredUid) {
    throw new HttpsError("permission-denied", "This account is not the configured Global Admin.");
  }
  try {
    const singletonRef = db.doc("system/globalAdmin");
    await db.runTransaction(async (transaction) => {
      const singleton = await transaction.get(singletonRef);
      if (singleton.exists && singleton.data()?.uid !== uid) {
        throw new HttpsError("permission-denied", "The single Global Admin identity has already been assigned.");
      }
      if (!singleton.exists) {
        transaction.create(singletonRef, {
          uid,
          activatedAt: FieldValue.serverTimestamp(),
          activatedBy: uid
        });
      }
    });
    const user = await adminAuth.getUser(uid);
    await adminAuth.setCustomUserClaims(uid, { ...(user.customClaims || {}), globalAdmin: true });
    await db.collection("globalAdminAudit").add({
      actorUid: uid,
      action: "global_admin_claim_activated",
      createdAt: FieldValue.serverTimestamp()
    });
    return { success: true, message: "Global Admin access activated. Refresh your ID token or sign in again." };
  } catch (error) {
    throw mapUnexpectedError(error, "activateGlobalAdmin failed");
  }
});

type GlobalMenuEntry = {
  id: string;
  label: string;
  path: string;
  parentId: string | null;
  icon: string;
  order: number;
  enabled: boolean;
  roles: Array<"admin" | "manager" | "viewer">;
};

function normalizeGlobalMenuRegistry(value: unknown): GlobalMenuEntry[] {
  if (!Array.isArray(value) || value.length > 60) {
    throw new HttpsError("invalid-argument", "Menu registry must be an array with at most 60 entries.");
  }
  const entries = value.map((item): GlobalMenuEntry => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new HttpsError("invalid-argument", "Each menu entry must be an object.");
    }
    const data = item as Record<string, unknown>;
    const id = assertNonEmptyString(data.id, "menu id", 48).toLowerCase();
    if (!/^[a-z][a-z0-9_-]{1,47}$/.test(id)) throw new HttpsError("invalid-argument", "Menu IDs must be safe lowercase identifiers.");
    const label = assertNonEmptyString(data.label, "menu label", 60);
    const path = assertNonEmptyString(data.path, "menu path", 180);
    if (!/^[A-Za-z0-9_./-]+\.html$/.test(path) || path.startsWith("/") || path.includes("..") || path.includes("://")) {
      throw new HttpsError("invalid-argument", "Menu paths must be safe relative HTML paths inside the app.");
    }
    const parentId = data.parentId == null || data.parentId === ""
      ? null : assertNonEmptyString(data.parentId, "parentId", 48).toLowerCase();
    const icon = data.icon == null || data.icon === "" ? "" : assertNonEmptyString(data.icon, "menu icon", 12);
    const order = data.order;
    if (typeof order !== "number" || !Number.isInteger(order) || order < 0 || order > 10000) {
      throw new HttpsError("invalid-argument", "Menu order must be an integer between 0 and 10000.");
    }
    if (typeof data.enabled !== "boolean") throw new HttpsError("invalid-argument", "Menu enabled must be boolean.");
    if (!Array.isArray(data.roles) || data.roles.length < 1 || data.roles.some(role => !["admin", "manager", "viewer"].includes(String(role)))) {
      throw new HttpsError("invalid-argument", "Menu roles must contain supported account roles.");
    }
    const roles = [...new Set(data.roles as Array<"admin" | "manager" | "viewer">)];
    return { id, label, path, parentId, icon, order: Number(order), enabled: data.enabled, roles };
  });
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  if (byId.size !== entries.length) throw new HttpsError("invalid-argument", "Menu IDs must be unique.");
  for (const entry of entries) {
    if (entry.parentId && !byId.has(entry.parentId)) throw new HttpsError("invalid-argument", `Parent menu ${entry.parentId} does not exist.`);
    const visited = new Set([entry.id]);
    let parentId = entry.parentId;
    while (parentId) {
      if (visited.has(parentId)) throw new HttpsError("invalid-argument", "Menu hierarchy cannot contain a cycle.");
      visited.add(parentId);
      parentId = byId.get(parentId)?.parentId ?? null;
    }
  }
  if (!entries.some(entry => entry.enabled && entry.roles.includes("admin") && entry.path === "admin-dashboard.html")) {
    throw new HttpsError("failed-precondition", "Keep the Global Admin Dashboard menu enabled so the navigation can always be recovered.");
  }
  return entries.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
}

export const saveGlobalMenuRegistry = onCall(CALLABLE_OPTIONS, async (request) => {
  const uid = requestUid(request);
  if (!isGlobalAdminRequest(request)) throw new HttpsError("permission-denied", "Only the configured Global Admin can change the application menu registry.");
  const data = inputObject(request.data);
  const menus = normalizeGlobalMenuRegistry(data.menus);
  const registryRef = db.doc("system/uiRegistry");
  try {
    await db.runTransaction(async (transaction) => {
      const beforeSnapshot = await transaction.get(registryRef);
      const before = Array.isArray(beforeSnapshot.data()?.menus) ? beforeSnapshot.data()?.menus : [];
      transaction.set(registryRef, {
        menus,
        updatedBy: uid,
        updatedAt: FieldValue.serverTimestamp()
      });
      const auditRef = db.collection("globalAdminAudit").doc();
      transaction.create(auditRef, {
        actorUid: uid,
        action: "global_menu_registry_updated",
        before,
        after: menus,
        createdAt: FieldValue.serverTimestamp()
      });
    });
    return { success: true, count: menus.length };
  } catch (error) {
    throw mapUnexpectedError(error, "saveGlobalMenuRegistry failed");
  }
});

export const manageRole = onCall(CALLABLE_OPTIONS, async (request) => {
  const data = parseRoleRequest(inputObject(request.data));
  const actor = await requireActor(request, data.messId, ["admin", "manager"]);
  if (actor.uid === data.targetUid) throw new HttpsError("permission-denied", "An account cannot change its own role.");
  await consumeRateLimit(data.messId, actor.uid, "manageRole");

  try {
    const requestHash = hashValue({ actorUid: actor.uid, messId: data.messId, targetUid: data.targetUid, role: data.role, permissions: data.permissions });
    const result = await db.runTransaction(async (transaction) => {
      const operationRef = idempotencyRef(data.messId, "manageRole", data.idempotencyKey);
      const actorSnapshot = await transaction.get(db.doc(`users/${actor.uid}`));
      const actorMembershipSnapshot = await transaction.get(db.doc(`messes/${data.messId}/memberships/${actor.uid}`));
      const targetSnapshot = await transaction.get(db.doc(`users/${data.targetUid}`));
      const targetMembershipRef = db.doc(`messes/${data.messId}/memberships/${data.targetUid}`);
      const targetMembershipSnapshot = await transaction.get(targetMembershipRef);
      const tenantSnapshot = await transaction.get(db.doc(`messes/${data.messId}`));
      if (!tenantSnapshot.exists || typeof tenantSnapshot.data()?.ownerUid !== "string") {
        throw new HttpsError("permission-denied", "Mess ownership could not be verified.");
      }
      const currentActor = actorFromSnapshot(actorSnapshot, actor.uid, data.messId, ["admin", "manager"], isGlobalAdminRequest(request), actorMembershipSnapshot);
      const operationSnapshot = await transaction.get(operationRef);
      if (operationSnapshot.exists) {
        if (operationSnapshot.data()?.requestHash !== requestHash) {
          throw new HttpsError("already-exists", "The idempotency key was already used for another request.");
        }
        return operationSnapshot.data()?.result;
      }
      const target = { ...asProfile(targetSnapshot, data.targetUid), ...(targetMembershipSnapshot.exists ? targetMembershipSnapshot.data() : {}) } as ProfileLike;
      let targetMember: (ProfileLike & { authUid?: string; accessStatus?: string }) | null = null;
      let targetMemberRef: DocumentReference | null = null;
      if (target.memberId) {
        targetMemberRef = db.doc(`messes/${data.messId}/members/${target.memberId}`);
        const targetMemberSnapshot = await transaction.get(targetMemberRef);
        if (targetMemberSnapshot.exists) targetMember = targetMemberSnapshot.data() as ProfileLike & { authUid?: string; accessStatus?: string };
      }
      const [legacyAdmins, messAdmins] = await Promise.all([
        transaction.get(db.collection("users").where("messId", "==", data.messId).where("role", "==", "admin")),
        transaction.get(db.collection(`messes/${data.messId}/memberships`))
      ]);
      const validated = validateRoleMutation(
        currentActor,
        target,
        targetMember,
        data,
        await activeAdminCount(transaction, legacyAdmins, messAdmins)
      );
      const before = {
        role: target.role,
        permissions: normalizePermissions(target.permissions),
        status: target.status ?? "active"
      };
      const after = { role: validated.role, permissions: validated.permissions, status: target.status ?? "active" };
      const update = {
        role: validated.role,
        permissions: validated.permissions,
        roleUpdatedAt: FieldValue.serverTimestamp(),
        roleUpdatedBy: actor.uid
      };
      if (targetMembershipSnapshot.exists) {
        transaction.update(targetMembershipRef, {
          role: validated.role,
          permissions: validated.permissions,
          roleUpdatedAt: FieldValue.serverTimestamp(),
          roleUpdatedBy: actor.uid
        });
      } else {
        transaction.update(db.doc(`users/${data.targetUid}`), update);
      }
      if (targetMemberRef && targetMember) {
        transaction.update(targetMemberRef, {
          role: validated.role,
          permissions: validated.permissions,
          roleUpdatedAt: FieldValue.serverTimestamp(),
          roleUpdatedBy: actor.uid
        });
      }
      const auditRef = db.collection(`messes/${data.messId}/membershipAudit`).doc();
      transaction.create(auditRef, roleAuditData(
        data.messId,
        currentActor,
        data.targetUid,
        validated.action,
        before,
        after,
        target.memberId ?? null
      ));
      const response = {
        messId: data.messId,
        targetUid: data.targetUid,
        role: validated.role,
        permissions: validated.permissions,
        auditId: auditRef.id,
        action: validated.action
      };
      transaction.create(operationRef, {
        operation: "manageRole",
        requestHash,
        result: response,
        createdAt: FieldValue.serverTimestamp()
      });
      return response;
    });
    return result;
  } catch (error) {
    throw mapUnexpectedError(error, "manageRole failed");
  }
});

export const setUserStatus = onCall(CALLABLE_OPTIONS, async (request) => {
  const data = parseStatusRequest(inputObject(request.data));
  const actor = await requireActor(request, data.messId, ["admin", "manager"]);
  await consumeRateLimit(data.messId, actor.uid, "setUserStatus");
  try {
    const requestHash = hashValue({ actorUid: actor.uid, ...data });
    return await db.runTransaction(async (transaction) => {
      const operationRef = idempotencyRef(data.messId, "setUserStatus", data.idempotencyKey);
      const actorSnapshot = await transaction.get(db.doc(`users/${actor.uid}`));
      const actorMembershipSnapshot = await transaction.get(db.doc(`messes/${data.messId}/memberships/${actor.uid}`));
      const tenantSnapshot = await transaction.get(db.doc(`messes/${data.messId}`));
      if (!tenantSnapshot.exists || typeof tenantSnapshot.data()?.ownerUid !== "string") {
        throw new HttpsError("permission-denied", "Mess ownership could not be verified.");
      }
      const currentActor = actorFromSnapshot(actorSnapshot, actor.uid, data.messId, ["admin", "manager"], isGlobalAdminRequest(request), actorMembershipSnapshot);
      const operationSnapshot = await transaction.get(operationRef);
      if (operationSnapshot.exists) {
        if (operationSnapshot.data()?.requestHash !== requestHash) throw new HttpsError("already-exists", "The idempotency key was already used for another request.");
        return operationSnapshot.data()?.result;
      }
      const targetRef = db.doc(`users/${data.targetUid}`);
      const targetMembershipRef = db.doc(`messes/${data.messId}/memberships/${data.targetUid}`);
      const [targetSnapshot, targetMembershipSnapshot] = await Promise.all([
        transaction.get(targetRef), transaction.get(targetMembershipRef)
      ]);
      const target = { ...asProfile(targetSnapshot, data.targetUid), ...(targetMembershipSnapshot.exists ? targetMembershipSnapshot.data() : {}) } as ProfileLike;
      const targetMemberRef = target.accountType === "mess_member" && target.memberId
        ? db.doc(`messes/${data.messId}/members/${target.memberId}`)
        : null;
      const targetInvitationRef = target.accountType === "mess_member" && typeof target.invitationEmail === "string"
        ? db.doc(`messes/${data.messId}/invitations/${normalizeEmail(target.invitationEmail)}`)
        : null;
      const [targetMemberSnapshot, targetInvitationSnapshot, legacyAdmins, messAdmins] = await Promise.all([
        targetMemberRef ? transaction.get(targetMemberRef) : Promise.resolve(null),
        targetInvitationRef ? transaction.get(targetInvitationRef) : Promise.resolve(null),
        transaction.get(db.collection("users").where("messId", "==", data.messId).where("role", "==", "admin")),
        transaction.get(db.collection(`messes/${data.messId}/memberships`).where("role", "==", "admin"))
      ]);
      const validated = validateStatusMutation(
        currentActor,
        target,
        data.messId,
        data.targetUid,
        data.status,
        await activeAdminCount(transaction, legacyAdmins, messAdmins)
      );
      const auditRef = db.collection(`messes/${data.messId}/membershipAudit`).doc();
      const statusUpdate = {
        status: validated.status,
        statusUpdatedAt: FieldValue.serverTimestamp(),
        statusUpdatedBy: actor.uid
      };
      // Keep a member's shared login profile usable when reactivating one Mess.
      // Other Mess memberships retain their own independent status.
      if (target.accountType === "mess_member" && validated.status === "active" &&
          targetSnapshot.exists && targetSnapshot.data()?.status !== "active") {
        transaction.update(targetRef, {
          status: "active",
          statusUpdatedAt: FieldValue.serverTimestamp(),
          statusUpdatedBy: actor.uid
        });
      }
      if (targetMembershipSnapshot.exists) {
        const membership = targetMembershipSnapshot.data()!;
        if (membership.messId !== data.messId || (membership.uid && membership.uid !== data.targetUid)) {
          throw new HttpsError("failed-precondition", "The target membership does not match this Mess and account.");
        }
        transaction.update(targetMembershipRef, statusUpdate);
      } else {
        transaction.update(targetRef, statusUpdate);
      }
      if (targetMemberRef && targetMemberSnapshot?.exists) {
        const member = targetMemberSnapshot.data()!;
        if (member.authUid !== data.targetUid || member.invitationEmail &&
            normalizeEmail(String(member.invitationEmail)) !== normalizeEmail(String(target.invitationEmail ?? ""))) {
          throw new HttpsError("failed-precondition", "The member record is not safely linked to this account.");
        }
        transaction.update(targetMemberRef, {
          accessStatus: validated.status === "active" ? "active" : "deactivated",
          status: validated.status === "active" ? "Active" : "Inactive",
          statusUpdatedAt: FieldValue.serverTimestamp(),
          statusUpdatedBy: actor.uid
        });
      }
      if (targetInvitationRef && targetInvitationSnapshot?.exists) {
        const invitation = targetInvitationSnapshot.data()!;
        if (invitation.messId !== data.messId || invitation.memberId !== target.memberId ||
            normalizeEmail(String(invitation.email ?? "")) !== normalizeEmail(String(target.invitationEmail ?? ""))) {
          throw new HttpsError("failed-precondition", "The invitation does not match the target membership.");
        }
        transaction.update(targetInvitationRef, {
          status: validated.status === "active" ? "accepted" : "deactivated",
          statusUpdatedAt: FieldValue.serverTimestamp(),
          statusUpdatedBy: actor.uid
        });
      }
      transaction.create(auditRef, roleAuditData(
        data.messId,
        currentActor,
        data.targetUid,
        validated.action,
        { status: target.status ?? "active", role: target.role },
        { status: validated.status, role: target.role },
        target.memberId ?? null
      ));
      const response = { messId: data.messId, targetUid: data.targetUid, status: validated.status, auditId: auditRef.id };
      transaction.create(operationRef, { operation: "setUserStatus", requestHash, result: response, createdAt: FieldValue.serverTimestamp() });
      return response;
    });
  } catch (error) {
    throw mapUnexpectedError(error, "setUserStatus failed");
  }
});

export const setUserActionPermissions = onCall(CALLABLE_OPTIONS, async (request) => {
  const data = inputObject(request.data);
  let messId: string, targetUid: string, idempotencyKey: string, permissions: ReturnType<typeof normalizeMessActionPermissions>;
  try {
    messId = assertDocumentId(data.messId, "messId");
    targetUid = assertDocumentId(data.targetUid, "targetUid");
    idempotencyKey = assertIdempotencyKey(data.idempotencyKey);
    permissions = normalizeMessActionPermissions(data.permissions);
  } catch (error) {
    throw new HttpsError("invalid-argument", error instanceof Error ? error.message : "Invalid permission request.");
  }
  const actor = await requireActor(request, messId, ["admin"]);
  if (actor.uid === targetUid) throw new HttpsError("permission-denied", "An account cannot change its own permissions.");
  await consumeRateLimit(messId, actor.uid, "setUserActionPermissions");
  try {
    const requestHash = hashValue({ actorUid: actor.uid, messId, targetUid, permissions });
    return await db.runTransaction(async (transaction) => {
      const operationRef = idempotencyRef(messId, "setUserActionPermissions", idempotencyKey);
      const actorRef = db.doc(`users/${actor.uid}`);
      const targetRef = db.doc(`users/${targetUid}`);
      const tenantRef = db.doc(`messes/${messId}`);
      const permissionRef = db.doc(`messes/${messId}/userPermissions/${targetUid}`);
      const membershipRef = db.doc(`messes/${messId}/memberships/${actor.uid}`);
      const targetMembershipRef = db.doc(`messes/${messId}/memberships/${targetUid}`);
      const [actorSnapshot, targetSnapshot, tenantSnapshot, permissionSnapshot, operationSnapshot, actorMembershipSnapshot, targetMembershipSnapshot] = await Promise.all([
        transaction.get(actorRef), transaction.get(targetRef), transaction.get(tenantRef),
        transaction.get(permissionRef), transaction.get(operationRef), transaction.get(membershipRef),
        transaction.get(targetMembershipRef)
      ]);
      if (!tenantSnapshot.exists || typeof tenantSnapshot.data()?.ownerUid !== "string") {
        throw new HttpsError("permission-denied", "Mess ownership could not be verified.");
      }
      const currentActor = actorFromSnapshot(actorSnapshot, actor.uid, messId, ["admin"], isGlobalAdminRequest(request), actorMembershipSnapshot);
      if (operationSnapshot.exists) {
        if (operationSnapshot.data()?.requestHash !== requestHash) {
          throw new HttpsError("already-exists", "The idempotency key was already used for another request.");
        }
        return operationSnapshot.data()?.result;
      }
      const target = { ...asProfile(targetSnapshot, targetUid), ...(targetMembershipSnapshot.exists ? targetMembershipSnapshot.data() : {}) } as ProfileLike;
      if (target.messId !== messId || target.role !== "manager") {
        throw new HttpsError("failed-precondition", "Action permissions can only be assigned to a Manager in the selected Mess.");
      }
      const before = permissionSnapshot.exists && Array.isArray(permissionSnapshot.data()?.permissions)
        ? normalizeMessActionPermissions(permissionSnapshot.data()?.permissions)
        : [];
      const auditRef = db.collection(`messes/${messId}/userPermissionAudit`).doc();
      const now = FieldValue.serverTimestamp();
      transaction.set(permissionRef, {
        messId, uid: targetUid, permissions,
        updatedBy: actor.uid, updatedByRole: currentActor.role, updatedAt: now
      });
      const permissionUpdate = {
        actionPermissions: permissions,
        actionPermissionsUpdatedBy: actor.uid,
        actionPermissionsUpdatedAt: now
      };
      if (targetMembershipSnapshot.exists) transaction.update(targetMembershipRef, permissionUpdate);
      else transaction.update(targetRef, permissionUpdate);
      transaction.create(auditRef, {
        actorUid: actor.uid, actorRole: currentActor.role, targetUid,
        action: "manager_action_permissions_updated",
        before, after: permissions, createdAt: now
      });
      const response = { messId, targetUid, permissions, auditId: auditRef.id };
      transaction.create(operationRef, {
        operation: "setUserActionPermissions", requestHash, result: response,
        createdAt: FieldValue.serverTimestamp()
      });
      return response;
    });
  } catch (error) {
    throw mapUnexpectedError(error, "setUserActionPermissions failed");
  }
});

function parseProvisionRequest(data: Record<string, unknown>): {
  messId: string;
  targetUid: string;
  username: string;
  role: "admin" | "manager" | "mess_manager";
  mode: "existing_mess" | "new_mess";
  messName?: string;
  idempotencyKey: string;
} {
  try {
    const role = data.role;
    if (role !== "admin" && role !== "manager" && role !== "mess_manager") throw new Error("role is invalid.");
    const mode = data.mode ?? (role === "mess_manager" ? "new_mess" : "existing_mess");
    if (mode !== "existing_mess" && mode !== "new_mess") throw new Error("mode is invalid.");
    if (mode === "new_mess" && role !== "mess_manager") throw new Error("new_mess mode requires mess_manager role.");
    return {
      messId: assertDocumentId(data.messId, "messId"),
      targetUid: assertDocumentId(data.targetUid, "targetUid"),
      username: assertNonEmptyString(data.username, "username", 120),
      role,
      mode,
      messName: mode === "new_mess" ? assertNonEmptyString(data.messName, "messName", 160) : undefined,
      idempotencyKey: assertIdempotencyKey(data.idempotencyKey)
    };
  } catch (error) {
    throw new HttpsError("invalid-argument", error instanceof Error ? error.message : "Invalid user provisioning request.");
  }
}

function safeUserEmail(user: UserRecord): string {
  if (!user.email) throw new HttpsError("failed-precondition", "The target account has no email address.");
  return normalizeEmail(user.email);
}

export const provisionManagedUser = onCall(CALLABLE_OPTIONS, async (request) => {
  const data = parseProvisionRequest(inputObject(request.data));
  const actor = await requireActor(request, data.messId, ["admin"]);
  if (actor.uid === data.targetUid) throw new HttpsError("permission-denied", "An account cannot provision itself.");
  await consumeRateLimit(data.messId, actor.uid, "provisionManagedUser");
  let targetUser: UserRecord;
  try {
    targetUser = await adminAuth.getUser(data.targetUid);
    const email = safeUserEmail(targetUser);
    const requestHash = hashValue({ actorUid: actor.uid, ...data, email });
    return await db.runTransaction(async (transaction) => {
      const operationRef = idempotencyRef(data.messId, "provisionManagedUser", data.idempotencyKey);
      const actorSnapshot = await transaction.get(db.doc(`users/${actor.uid}`));
      const actorMembershipSnapshot = await transaction.get(db.doc(`messes/${data.messId}/memberships/${actor.uid}`));
      const tenantSnapshot = await transaction.get(db.doc(`messes/${data.messId}`));
      if (!tenantSnapshot.exists || typeof tenantSnapshot.data()?.ownerUid !== "string") {
        throw new HttpsError("permission-denied", "Mess ownership could not be verified.");
      }
      const currentActor = actorFromSnapshot(actorSnapshot, actor.uid, data.messId, ["admin"], isGlobalAdminRequest(request), actorMembershipSnapshot);
      const operationSnapshot = await transaction.get(operationRef);
      if (operationSnapshot.exists) {
        if (operationSnapshot.data()?.requestHash !== requestHash) throw new HttpsError("already-exists", "The idempotency key was already used for another request.");
        return operationSnapshot.data()?.result;
      }
      const targetProfileRef = db.doc(`users/${data.targetUid}`);
      const targetProfileSnapshot = await transaction.get(targetProfileRef);
      const existingProfile = targetProfileSnapshot.exists ? targetProfileSnapshot.data() : null;
      const targetMessId = data.mode === "new_mess" ? data.targetUid : data.messId;
      const targetMessRef = db.doc(`messes/${targetMessId}`);
      const targetSettingsRef = db.doc(`messes/${targetMessId}/settings/mess_settings`);
      const targetMembershipRef = db.doc(`messes/${targetMessId}/memberships/${data.targetUid}`);
      const targetMembershipSnapshot = await transaction.get(targetMembershipRef);
      if (targetMembershipSnapshot.exists) throw new HttpsError("already-exists", "The target account is already a member of this Mess.");
      if (existingProfile && (
        typeof existingProfile.email !== "string" || normalizeEmail(existingProfile.email) !== email ||
        existingProfile.status === "disabled" || existingProfile.accountType === "mess_member"
      )) throw new HttpsError("failed-precondition", "The existing account cannot be added to this Mess.");
      if (data.mode === "new_mess" && existingProfile) throw new HttpsError("already-exists", "A profile already exists for the new Mess owner.");
      if (data.mode === "new_mess") {
        const targetMessSnapshot = await transaction.get(targetMessRef);
        const targetSettingsSnapshot = await transaction.get(targetSettingsRef);
        if (targetMessSnapshot.exists || targetSettingsSnapshot.exists) throw new HttpsError("already-exists", "The target Mess already exists.");
      }
      const role = data.mode === "new_mess" ? "manager" : data.role;
      const accountType = data.mode === "new_mess" ? "mess_manager" : "user";
      if (!existingProfile) {
        transaction.create(targetProfileRef, {
          username: data.username,
          email,
          role,
          accountType,
          messId: targetMessId,
          status: "active",
          permissions: [],
          createdAt: FieldValue.serverTimestamp(),
          createdBy: currentActor.uid
        });
      }
      transaction.create(targetMembershipRef, {
        uid: data.targetUid,
        messId: targetMessId,
        role,
        status: "active",
        permissions: [],
        actionPermissions: [],
        joinedAt: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
        createdBy: currentActor.uid
      });
      if (data.mode === "new_mess") {
        transaction.create(targetMessRef, {
          name: data.messName,
          ownerUid: data.targetUid,
          createdAt: FieldValue.serverTimestamp(),
          createdBy: currentActor.uid
        });
        transaction.create(targetSettingsRef, { messName: data.messName, adminName: data.username });
      }
      const auditRef = db.collection(`messes/${targetMessId}/membershipAudit`).doc();
      transaction.create(auditRef, {
        recordType: "role",
        messId: targetMessId,
        actorUid: currentActor.uid,
        actorRole: currentActor.role,
        targetUid: data.targetUid,
        action: "user_provisioned",
        before: null,
        after: { role, accountType, email },
        createdAt: FieldValue.serverTimestamp()
      });
      const response = { targetUid: data.targetUid, messId: targetMessId, role, accountType, auditId: auditRef.id };
      transaction.create(operationRef, { operation: "provisionManagedUser", requestHash, result: response, createdAt: FieldValue.serverTimestamp() });
      return response;
    });
  } catch (error) {
    throw mapUnexpectedError(error, "provisionManagedUser failed");
  }
});

interface RecoveryRef {
  key: string;
  collection: RecoveryCollection;
  id: string;
  ref: DocumentReference;
}

function recoveryRefs(messId: string, payload: BackupPayload): RecoveryRef[] {
  const refs: RecoveryRef[] = [];
  const keys = new Set<string>();
  const add = (collection: RecoveryCollection, id: unknown): void => {
    if (typeof id !== "string") return;
    try { assertDocumentId(id, "related document ID"); } catch { return; }
    const key = `${collection}/${id}`;
    if (keys.has(key)) return;
    keys.add(key);
    refs.push({ key, collection, id, ref: db.doc(`messes/${messId}/${collection}/${id}`) });
  };
  for (const collection of RECOVERY_COLLECTIONS) {
    for (const record of payload.collections[collection] ?? []) {
      add(collection, record.id);
      if (collection === "deposits") {
        add("members", record.memberId);
        add("fundTransactions", record.fundTransactionId);
      } else if (collection === "personalExpenses") {
        add("members", record.payingMemberId ?? record.memberId);
      } else if (collection === "fundTransactions") {
        add("members", record.memberId);
        const relatedCollection = record.type === "member_deposit"
          ? "deposits"
          : record.type === "personal_reimbursement"
            ? "personalExpenses"
            : ["market_payment", "fixed_expense_payment"].includes(String(record.type))
              ? "expenses"
              : ["adjustment_in", "adjustment_out"].includes(String(record.type))
                ? "fundReconciliations"
                : null;
        if (relatedCollection) add(relatedCollection as RecoveryCollection, record.relatedRecordId);
      } else if (collection === "fundReconciliations") {
        add("fundTransactions", record.adjustmentTransactionId);
      }
    }
  }
  return refs;
}

async function existingRecoveryRecords(refs: RecoveryRef[]): Promise<Map<string, Record<string, unknown>>> {
  const snapshots = await Promise.all(refs.map(({ ref }) => ref.get()));
  const existing = new Map<string, Record<string, unknown>>();
  snapshots.forEach((snapshot, index) => {
    if (snapshot.exists) existing.set(refs[index].key, snapshot.data() as Record<string, unknown>);
  });
  return existing;
}

function availableRecoveryIds(
  payload: BackupPayload,
  existing: Map<string, Record<string, unknown>>
): Map<string, Set<string>> {
  const available = new Map<string, Set<string>>();
  for (const collection of RECOVERY_COLLECTIONS) {
    available.set(collection, new Set((payload.collections[collection] ?? []).map((record) => record.id)));
  }
  for (const key of existing.keys()) {
    const separator = key.indexOf("/");
    const collection = key.slice(0, separator);
    const id = key.slice(separator + 1);
    if (!available.has(collection)) available.set(collection, new Set());
    available.get(collection)?.add(id);
  }
  return available;
}

async function prepareRecovery(messId: string, input: unknown): Promise<{
  payload: BackupPayload | null;
  report: RecoveryReport;
  existing: Map<string, Record<string, unknown>>;
  classification: ReturnType<typeof classifyRecovery> | null;
}> {
  const normalized = normalizeBackup(input, messId);
  if (!normalized.payload) return { payload: null, report: normalized.report, existing: new Map(), classification: null };
  const refs = recoveryRefs(messId, normalized.payload);
  if (refs.length > MAX_RECOVERY_REFERENCES) {
    normalized.report.valid = false;
    normalized.report.issues.push({
      code: "recovery_reference_limit",
      message: `Recovery references exceed the safe transaction limit of ${MAX_RECOVERY_REFERENCES}.`
    });
    return { payload: normalized.payload, report: normalized.report, existing: new Map(), classification: null };
  }
  const existing = await existingRecoveryRecords(refs);
  const classification = classifyRecovery(normalized.payload, existing);
  const relationshipIssues = validateFinancialRelationships(normalized.payload, availableRecoveryIds(normalized.payload, existing), existing);
  const report = summarizeClassification(normalized.report, classification);
  report.issues.push(...relationshipIssues);
  report.valid = report.valid && relationshipIssues.length === 0;
  report.digest = hashValue(normalized.payload);
  return { payload: normalized.payload, report, existing, classification };
}

function parseRecoveryRequest(data: Record<string, unknown>, execute = false): {
  messId: string;
  backup: unknown;
  idempotencyKey: string;
  planId?: string;
} {
  try {
    return {
      messId: assertDocumentId(data.messId, "messId"),
      backup: data.backup,
      idempotencyKey: assertIdempotencyKey(data.idempotencyKey),
      planId: execute ? assertDocumentId(data.planId, "planId") : undefined
    };
  } catch (error) {
    throw new HttpsError("invalid-argument", error instanceof Error ? error.message : "Invalid recovery request.");
  }
}

export const createTenantBackup = onCall(CALLABLE_OPTIONS, async (request) => {
  const data = inputObject(request.data);
  const actor = await requireActor(request, data.messId, ["admin", "manager"]);
  await consumeRateLimit(actor.messId, actor.uid, "createTenantBackup");
  try {
    const collections: Record<string, Array<Record<string, unknown>>> = {};
    let totalRecords = 0;
    for (const collection of RECOVERY_COLLECTIONS) {
      const snapshot = await db.collection(`messes/${actor.messId}/${collection}`).get();
      collections[collection] = snapshot.docs.map((doc) => withDocumentId(doc.id, doc.data()));
      totalRecords += collections[collection].length;
      if (totalRecords > 5000) throw new HttpsError("resource-exhausted", "Backup is too large for a callable response.");
    }
    const usersSnapshot = await db.collection("users").where("messId", "==", actor.messId).get();
    collections.users = usersSnapshot.docs.map((doc) => {
      const data = doc.data();
      return withDocumentId(doc.id, {
        username: data.username ?? null,
        email: data.email ?? null,
        role: data.role ?? null,
        accountType: data.accountType ?? null,
        messId: data.messId ?? null,
        memberId: data.memberId ?? null,
        status: data.status ?? "active",
        permissions: data.permissions ?? []
      });
    });
    return {
      metadata: {
        schemaVersion: "2.7.1-P10-backend",
        tenantId: actor.messId,
        createdAt: new Date().toISOString(),
        createdBy: actor.uid,
        recordCount: Object.fromEntries(Object.entries(collections).map(([key, rows]) => [key, rows.length]))
      },
      collections
    };
  } catch (error) {
    throw mapUnexpectedError(error, "createTenantBackup failed");
  }
});

export const dryRunRecovery = onCall(CALLABLE_OPTIONS, async (request) => {
  const data = parseRecoveryRequest(inputObject(request.data));
  const actor = await requireActor(request, data.messId, ["admin", "manager"]);
  await consumeRateLimit(actor.messId, actor.uid, "dryRunRecovery");
  const prepared = await prepareRecovery(actor.messId, data.backup);
  if (!prepared.payload || !prepared.report.valid) return { planId: null, report: prepared.report };
  try {
    const requestHash = hashValue({ actorUid: actor.uid, messId: actor.messId, digest: prepared.report.digest });
    const result = await db.runTransaction(async (transaction) => {
      const operationRef = idempotencyRef(actor.messId, "dryRunRecovery", data.idempotencyKey);
      const actorSnapshot = await transaction.get(db.doc(`users/${actor.uid}`));
      const actorMembershipSnapshot = await transaction.get(db.doc(`messes/${actor.messId}/memberships/${actor.uid}`));
      const tenantSnapshot = await transaction.get(db.doc(`messes/${actor.messId}`));
      if (!tenantSnapshot.exists || typeof tenantSnapshot.data()?.ownerUid !== "string") {
        throw new HttpsError("permission-denied", "Mess ownership could not be verified.");
      }
      const currentActor = actorFromSnapshot(actorSnapshot, actor.uid, actor.messId, ["admin", "manager"], isGlobalAdminRequest(request), actorMembershipSnapshot);
      const operationSnapshot = await transaction.get(operationRef);
      if (operationSnapshot.exists) {
        if (operationSnapshot.data()?.requestHash !== requestHash) throw new HttpsError("already-exists", "The idempotency key was already used for another recovery.");
        return operationSnapshot.data()?.result;
      }
      const planId = `recovery-${randomUUID()}`;
      const planRef = db.doc(`messes/${actor.messId}/recoveryPlans/${planId}`);
      const auditRef = db.collection(`messes/${actor.messId}/membershipAudit`).doc();
      const report = { ...prepared.report, initiatedBy: currentActor.uid, initiatedByRole: currentActor.role, approvalRequired: true };
      transaction.create(planRef, {
        planId,
        messId: actor.messId,
        status: "validated",
        digest: prepared.report.digest,
        report,
        initiatedBy: currentActor.uid,
        initiatedByRole: currentActor.role,
        createdAt: FieldValue.serverTimestamp(),
        expiresAt: Timestamp.fromMillis(Date.now() + RECOVERY_PLAN_TTL_MINUTES * 60 * 1000)
      });
      transaction.create(auditRef, {
        recordType: "recovery",
        messId: actor.messId,
        actorUid: currentActor.uid,
        actorRole: currentActor.role,
        action: "recovery_dry_run",
        recordId: planId,
        before: null,
        after: { digest: prepared.report.digest, candidates: prepared.report.candidates },
        createdAt: FieldValue.serverTimestamp()
      });
      const response = { planId, report };
      transaction.create(operationRef, { operation: "dryRunRecovery", requestHash, result: response, createdAt: FieldValue.serverTimestamp() });
      return response;
    });
    return result;
  } catch (error) {
    throw mapUnexpectedError(error, "dryRunRecovery failed");
  }
});

function recoveryWriteData(record: BackupRecord, recoveryId: string, actorUid: string): Record<string, unknown> {
  return {
    ...stripDocumentId(record),
    recoveredFrom: recoveryId,
    recoveredBy: actorUid,
    recoveredAt: FieldValue.serverTimestamp()
  };
}

export const executeRecovery = onCall(CALLABLE_OPTIONS, async (request) => {
  const data = parseRecoveryRequest(inputObject(request.data), true);
  const actor = await requireActor(request, data.messId, ["admin"]);
  await consumeRateLimit(actor.messId, actor.uid, "executeRecovery");
  const prepared = await prepareRecovery(actor.messId, data.backup);
  if (!prepared.payload || !prepared.report.valid) {
    throw new HttpsError("failed-precondition", "Recovery validation failed. No records were changed.", prepared.report);
  }
  try {
    const planRef = db.doc(`messes/${actor.messId}/recoveryPlans/${data.planId}`);
    const requestHash = hashValue({ actorUid: actor.uid, messId: actor.messId, planId: data.planId, digest: prepared.report.digest });
    return await db.runTransaction(async (transaction) => {
      const operationRef = idempotencyRef(actor.messId, "executeRecovery", data.idempotencyKey);
      const operationSnapshot = await transaction.get(operationRef);
      const currentPlanSnapshot = await transaction.get(planRef);
      if (!currentPlanSnapshot.exists) throw new HttpsError("not-found", "Recovery plan was not found.");
      const currentPlan = currentPlanSnapshot.data() as Record<string, unknown>;
      if (currentPlan.messId !== actor.messId || currentPlan.digest !== prepared.report.digest) {
        throw new HttpsError("failed-precondition", "The recovery payload does not match the validated plan.");
      }
      let initiatorUid: string;
      try {
        initiatorUid = assertDocumentId(currentPlan.initiatedBy, "recovery initiator");
      } catch (error) {
        throw new HttpsError("failed-precondition", error instanceof Error ? error.message : "Recovery initiator is invalid.");
      }
      const approverSnapshot = await transaction.get(db.doc(`users/${actor.uid}`));
      const approverMembershipSnapshot = await transaction.get(db.doc(`messes/${actor.messId}/memberships/${actor.uid}`));
      const initiatorSnapshot = await transaction.get(db.doc(`users/${initiatorUid}`));
      const tenantSnapshot = await transaction.get(db.doc(`messes/${actor.messId}`));
      if (!tenantSnapshot.exists || typeof tenantSnapshot.data()?.ownerUid !== "string") {
        throw new HttpsError("permission-denied", "Mess ownership could not be verified.");
      }
      const currentApprover = actorFromSnapshot(approverSnapshot, actor.uid, actor.messId, ["admin"], isGlobalAdminRequest(request), approverMembershipSnapshot);
      const currentInitiator = asProfile(initiatorSnapshot, initiatorUid);
      try {
        validateRecoveryApproval(currentInitiator, currentApprover, actor.messId);
      } catch (error) {
        throw new HttpsError("permission-denied", error instanceof Error ? error.message : "A different active Admin must approve the recovery.");
      }
      if (operationSnapshot.exists) {
        if (operationSnapshot.data()?.requestHash !== requestHash) throw new HttpsError("already-exists", "The idempotency key was already used for another recovery.");
        return operationSnapshot.data()?.result;
      }
      if (currentPlan.status === "completed") return currentPlan.report;
      if (currentPlan.status !== "validated") throw new HttpsError("failed-precondition", "The recovery plan is no longer executable.");
      if (currentPlan.expiresAt instanceof Timestamp && currentPlan.expiresAt.toMillis() < Date.now()) {
        throw new HttpsError("deadline-exceeded", "The recovery plan has expired or no longer matches its validated payload.");
      }
      const refs = recoveryRefs(actor.messId, prepared.payload as BackupPayload);
      const currentExisting = new Map<string, Record<string, unknown>>();
      const snapshots: DocumentSnapshot[] = [];
      for (const entry of refs) snapshots.push(await transaction.get(entry.ref));
      snapshots.forEach((snapshot, index) => {
        if (snapshot.exists) currentExisting.set(refs[index].key, snapshot.data() as Record<string, unknown>);
      });
      const classification = classifyRecovery(prepared.payload as BackupPayload, currentExisting);
      const relationshipIssues = validateFinancialRelationships(prepared.payload as BackupPayload, availableRecoveryIds(prepared.payload as BackupPayload, currentExisting), currentExisting);
      if (classification.conflicts.length || relationshipIssues.length) {
        throw new HttpsError("aborted", "Recovery detected a concurrent change or conflicting financial relationship. No records were changed.", {
          ...summarizeClassification(prepared.report, classification),
          issues: [...prepared.report.issues, ...relationshipIssues]
        });
      }
      for (const entry of classification.restore) {
        transaction.create(db.doc(`messes/${actor.messId}/${entry.collection}/${entry.record.id}`), recoveryWriteData(entry.record, data.planId as string, actor.uid));
      }
      const recoveryAuditRef = db.collection(`messes/${actor.messId}/membershipAudit`).doc();
      transaction.create(recoveryAuditRef, {
        recordType: "recovery",
        messId: actor.messId,
        actorUid: currentApprover.uid,
        actorRole: currentApprover.role,
        action: "recovery_completed",
        recordId: data.planId,
        before: { status: "validated" },
        after: { status: "completed", restored: classification.restore.length, duplicate: classification.duplicate.length },
        initiatedBy: currentPlan.initiatedBy,
        approvedBy: currentApprover.uid,
        createdAt: FieldValue.serverTimestamp()
      });
      const report = {
        ...summarizeClassification(prepared.report, classification),
        initiatedBy: currentPlan.initiatedBy,
        approvedBy: currentApprover.uid,
        recoveryAuditId: recoveryAuditRef.id,
        completedAt: new Date().toISOString()
      };
      transaction.update(planRef, {
        status: "completed",
        approvedBy: currentApprover.uid,
        completedAt: FieldValue.serverTimestamp(),
        report
      });
      transaction.create(operationRef, { operation: "executeRecovery", requestHash, result: report, createdAt: FieldValue.serverTimestamp() });
      return report;
    });
  } catch (error) {
    throw mapUnexpectedError(error, "executeRecovery failed");
  }
});

export const getRecoveryReport = onCall(CALLABLE_OPTIONS, async (request) => {
  const data = inputObject(request.data);
  const actor = await requireActor(request, data.messId, ["admin", "manager"]);
  let planId: string;
  try {
    planId = assertDocumentId(data.planId, "planId");
  } catch (error) {
    throw new HttpsError("invalid-argument", error instanceof Error ? error.message : "planId is invalid.");
  }
  const snapshot = await db.doc(`messes/${actor.messId}/recoveryPlans/${planId}`).get();
  if (!snapshot.exists) throw new HttpsError("not-found", "Recovery plan was not found.");
  const plan = snapshot.data() as Record<string, unknown>;
  if (plan.messId !== actor.messId) throw new HttpsError("permission-denied", "Cross-Mess recovery access is not allowed.");
  return plan;
});

export { openCurrencyPeriod, closeCurrencyPeriod, reopenCurrencyPeriod } from "./currency-periods.js";
