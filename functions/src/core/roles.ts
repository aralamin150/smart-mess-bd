import {
  assertDocumentId,
  isActiveMembership,
  isActiveStatus,
  isRole,
  normalizePermissions,
  type Permission,
  type ProfileLike,
  type Role
} from "./security.js";

export interface RoleMutationInput {
  messId: string;
  targetUid: string;
  role?: unknown;
  permissions?: unknown;
}

export interface RoleMutationResult {
  role: Role;
  permissions: Permission[];
  action: "role_changed" | "permissions_changed";
}

export interface StatusMutationResult {
  status: "active" | "disabled";
  action: "user_activated" | "user_disabled";
}

export interface MemberLike extends ProfileLike {
  authUid?: string;
  accessStatus?: string;
}

function assertSameActiveTenant(actor: ProfileLike, target: ProfileLike, messId: string): void {
  if (!isActiveMembership(actor) || !isActiveMembership(target)) {
    throw new Error("Both accounts must be active.");
  }
  if (actor.messId !== messId || target.messId !== messId) {
    throw new Error("Cross-Mess access is not allowed.");
  }
  if (!isRole(actor.role) || !isRole(target.role)) {
    throw new Error("The account role is invalid.");
  }
}

export function validateRoleMutation(
  actor: ProfileLike,
  target: ProfileLike,
  targetMember: MemberLike | null,
  input: RoleMutationInput,
  activeAdminCount: number
): RoleMutationResult {
  assertDocumentId(input.messId, "messId");
  assertDocumentId(input.targetUid, "targetUid");
  assertSameActiveTenant(actor, target, input.messId);

  if (actor.uid === input.targetUid) {
    throw new Error("An account cannot change its own role or permissions.");
  }
  if (target.accountType === "mess_member" && (!targetMember || targetMember.authUid !== input.targetUid)) {
    throw new Error("The target membership is not linked to the authenticated account.");
  }
  if (target.accountType === "mess_member" && targetMember &&
      (targetMember.accessStatus !== "active" || !isActiveStatus(targetMember.status))) {
    throw new Error("The target membership is not active.");
  }

  const desiredRole = input.role === undefined ? target.role : input.role;
  if (!isRole(desiredRole)) throw new Error("role must be admin, manager, or viewer.");
  const permissions = normalizePermissions(input.permissions === undefined ? target.permissions : input.permissions);

  if (actor.role === "manager" && (target.role !== "viewer" || desiredRole !== "viewer")) {
    throw new Error("Managers may only manage permissions for active viewers.");
  }
  if (desiredRole === "admin" && actor.role !== "admin") {
    throw new Error("Only an Admin can grant Admin access.");
  }
  if (target.role === "admin" && desiredRole !== "admin") {
    if (actor.role !== "admin") throw new Error("Only an Admin can revoke Admin access.");
    if (activeAdminCount <= 1) throw new Error("The last active Admin cannot be removed.");
  }
  if (target.role === "admin" && permissions.length > 0) {
    throw new Error("Admin permissions are role-based and cannot be overridden.");
  }

  return {
    role: desiredRole,
    permissions: desiredRole === "admin" ? [] : permissions,
    action: desiredRole !== target.role ? "role_changed" : "permissions_changed"
  };
}

export function validateStatusMutation(
  actor: ProfileLike,
  target: ProfileLike,
  messId: string,
  targetUid: string,
  status: unknown,
  activeAdminCount: number
): StatusMutationResult {
  if (!isActiveMembership(actor) || actor.messId !== messId || target.messId !== messId ||
      !isRole(actor.role) || !isRole(target.role)) {
    throw new Error("Cross-Mess access is not allowed.");
  }
  assertDocumentId(targetUid, "targetUid");
  if (actor.uid === targetUid) throw new Error("An account cannot disable itself.");
  if (status !== "active" && status !== "disabled") throw new Error("status is invalid.");
  if (actor.role === "manager" && target.role !== "viewer") {
    throw new Error("Managers may only manage viewer accounts.");
  }
  if (target.role === "admin" && status === "disabled") {
    if (actor.role !== "admin") throw new Error("Only an Admin can disable an Admin.");
    if (activeAdminCount <= 1) throw new Error("The last active Admin cannot be disabled.");
  }
  return { status, action: status === "disabled" ? "user_disabled" : "user_activated" };
}
