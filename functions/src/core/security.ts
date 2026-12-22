export const ROLES = ["admin", "manager", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "view_meals",
  "view_expenses",
  "view_market",
  "view_deposits",
  "view_reports",
  "view_member_directory"
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const MESS_ACTION_PERMISSIONS = [
  "meals.create",
  "meals.update",
  "meals.delete",
  "menus.create",
  "menus.update",
  "menus.delete",
  "activities.create",
  "activities.update",
  "activities.delete",
  "bills.create",
  "bills.update",
  "bills.delete",
  "invoices.create",
  "invoices.update",
  "invoices.delete",
  "payments.create",
  "payments.update",
  "payments.delete",
  "rooms.create",
  "rooms.update",
  "rooms.delete",
  "notices.create",
  "notices.update",
  "notices.delete",
  "reports.create",
  "reports.update",
  "reports.delete",
  "settings.create",
  "settings.update",
  "settings.delete",
  "bazarDutySchedules.create",
  "bazarDutySchedules.update",
  "expenses.create",
  "expenses.update",
  "personalExpenses.create",
  "personalExpenses.update",
  "deposits.create",
  "fundTransactions.create",
  "fundReconciliations.create",
  "members.create",
  "members.update",
  "invitations.create",
  "invitations.update"
] as const;
export type MessActionPermission = (typeof MESS_ACTION_PERMISSIONS)[number];
const MESS_ACTION_PERMISSION_SET = new Set<string>(MESS_ACTION_PERMISSIONS);

const ROLE_SET = new Set<string>(ROLES);
const PERMISSION_SET = new Set<string>(PERMISSIONS);

export interface ProfileLike {
  uid?: string;
  messId?: string;
  role?: string;
  status?: string;
  accountType?: string;
  memberId?: string;
  invitationId?: string;
  invitationEmail?: string;
  permissions?: unknown;
  actionPermissions?: unknown;
  subscriptionStatus?: string;
  subscriptionExpiresAt?: { toMillis?: () => number } | Date | string | number | boolean | null;
}

export const SUPPORTED_SUBSCRIPTION_STATUSES = ["active", "trial", "paid"] as const;

function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

export function subscriptionExpiryMillis(value: unknown): number | null {
  if (value instanceof Date) {
    const milliseconds = value.getTime();
    return Number.isSafeInteger(milliseconds) ? milliseconds : null;
  }
  if (value && typeof value === "object" && typeof (value as { toMillis?: unknown }).toMillis === "function") {
    const milliseconds = (value as { toMillis: () => unknown }).toMillis();
    return typeof milliseconds === "number" && Number.isSafeInteger(milliseconds)
      ? milliseconds
      : null;
  }
  return null;
}

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && ROLE_SET.has(value);
}

export function isActiveStatus(value: unknown): boolean {
  return value === undefined || value === null || value === "active" || value === "Active";
}

export function isActiveMembership(profile: ProfileLike): boolean {
  if (!isActiveStatus(profile.status)) return false;
  if (hasOwn(profile, "subscriptionStatus")) {
    if (typeof profile.subscriptionStatus !== "string" ||
        !(SUPPORTED_SUBSCRIPTION_STATUSES as readonly string[]).includes(profile.subscriptionStatus)) {
      return false;
    }
  }
  if (hasOwn(profile, "subscriptionExpiresAt")) {
    const expiry = subscriptionExpiryMillis(profile.subscriptionExpiresAt);
    if (expiry === null || expiry < Date.now()) return false;
  }
  return true;
}

export function normalizePermissions(value: unknown): Permission[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error("Permissions must be an array.");
  const normalized = [...new Set(value.map((permission) => {
    if (typeof permission !== "string" || !PERMISSION_SET.has(permission)) {
      throw new Error(`Unsupported permission: ${String(permission)}`);
    }
    return permission as Permission;
  }))];
  return normalized.sort();
}

export function normalizeMessActionPermissions(value: unknown): MessActionPermission[] {
  if (!Array.isArray(value)) throw new Error("Action permissions must be an array.");
  const normalized = [...new Set(value.map((permission) => {
    if (typeof permission !== "string" || !MESS_ACTION_PERMISSION_SET.has(permission)) {
      throw new Error(`Unsupported action permission: ${String(permission)}`);
    }
    return permission as MessActionPermission;
  }))];
  return normalized.sort();
}

export function assertNonEmptyString(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== "string") throw new Error(`${field} must be a string.`);
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength) throw new Error(`${field} is invalid.`);
  return normalized;
}

export function assertDocumentId(value: unknown, field = "document ID"): string {
  const normalized = assertNonEmptyString(value, field, 128);
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(normalized)) {
    throw new Error(`${field} contains unsupported characters.`);
  }
  return normalized;
}

export function assertIdempotencyKey(value: unknown): string {
  const normalized = assertNonEmptyString(value, "idempotencyKey", 160);
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{7,159}$/.test(normalized)) {
    throw new Error("idempotencyKey must be 8-160 safe characters.");
  }
  return normalized;
}

export function normalizeEmail(value: unknown): string {
  const email = assertNonEmptyString(value, "email", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("email is invalid.");
  return email;
}

export function roleRank(role: unknown): number {
  return role === "admin" ? 3 : role === "manager" ? 2 : role === "viewer" ? 1 : 0;
}

export function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nested]) => [key, canonicalize(nested)])
    );
  }
  return value;
}
