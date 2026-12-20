import assert from "node:assert/strict";
import test from "node:test";
import { isActiveMembership, subscriptionExpiryMillis, normalizeMessActionPermissions } from "../lib/core/security.js";
import { validateRoleMutation, validateStatusMutation } from "../lib/core/roles.js";

const admin = { uid: "admin-1", messId: "mess-a", role: "admin", status: "active" };
const manager = { uid: "manager-1", messId: "mess-a", role: "manager", status: "active" };
const viewer = { uid: "viewer-1", messId: "mess-a", role: "viewer", status: "active", accountType: "mess_member", memberId: "member-1" };
const viewerMember = { authUid: "viewer-1", accessStatus: "active", status: "Active" };

test("viewer, cross-Mess, and self-escalation attempts are rejected", () => {
  assert.throws(() => validateRoleMutation(viewer, admin, null, {
    messId: "mess-a", targetUid: "admin-1", role: "admin", permissions: []
  }, 1), /Admin|active|role|authorized/i);
  assert.throws(() => validateRoleMutation(admin, { ...viewer, messId: "mess-b" }, null, {
    messId: "mess-a", targetUid: "viewer-1", role: "manager", permissions: []
  }, 1), /Cross-Mess/);
  assert.throws(() => validateRoleMutation(admin, admin, null, {
    messId: "mess-a", targetUid: "admin-1", role: "admin", permissions: []
  }, 1), /own role/);
});

test("Admin can grant and revoke a role and permissions while Manager is limited to viewers", () => {
  const granted = validateRoleMutation(admin, viewer, viewerMember, {
    messId: "mess-a", targetUid: "viewer-1", role: "manager", permissions: ["view_reports"]
  }, 2);
  assert.deepEqual(granted, { role: "manager", permissions: ["view_reports"], action: "role_changed" });

  const revoked = validateRoleMutation(manager, viewer, viewerMember, {
    messId: "mess-a", targetUid: "viewer-1", permissions: []
  }, 2);
  assert.deepEqual(revoked, { role: "viewer", permissions: [], action: "permissions_changed" });

  assert.throws(() => validateRoleMutation(manager, viewer, viewerMember, {
    messId: "mess-a", targetUid: "viewer-1", role: "admin", permissions: []
  }, 2), /Admin|Managers/);
});

test("last active Admin is protected from demotion or disablement", () => {
  assert.throws(() => validateRoleMutation(manager, admin, null, {
    messId: "mess-a", targetUid: "admin-1", role: "viewer", permissions: []
  }, 1), /Only an Admin|Managers/);
  assert.throws(() => validateRoleMutation(admin, { ...admin, uid: "admin-2" }, null, {
    messId: "mess-a", targetUid: "admin-2", role: "viewer", permissions: []
  }, 1), /last active Admin/);
  assert.throws(() => validateRoleMutation(admin, admin, null, {
    messId: "mess-a", targetUid: "admin-1", role: "viewer", permissions: []
  }, 1), /own role/);
  assert.throws(() => validateStatusMutation(admin, { ...admin, uid: "admin-2" }, "mess-a", "admin-2", "disabled", 1), /last active Admin/);
  assert.deepEqual(validateStatusMutation(admin, { ...viewer, status: "disabled" }, "mess-a", "viewer-1", "active", 1), {
    status: "active", action: "user_activated"
  });
});

test("invalid permissions and inactive memberships cannot be granted access", () => {
  assert.throws(() => validateRoleMutation(admin, viewer, viewerMember, {
    messId: "mess-a", targetUid: "viewer-1", permissions: ["grant_admin"]
  }, 2), /Unsupported permission/);
  assert.throws(() => validateRoleMutation(admin, viewer, { ...viewerMember, accessStatus: "deactivated" }, {
    messId: "mess-a", targetUid: "viewer-1", role: "manager", permissions: []
  }, 2), /not active/);
});

test("subscription validation fails closed for malformed and unsupported expiry values", () => {
  assert.equal(isActiveMembership({ status: "active" }), true);
  assert.equal(isActiveMembership({ status: "active", subscriptionStatus: "active" }), true);
  assert.equal(isActiveMembership({ status: "active", subscriptionExpiresAt: new Date(Date.now() + 60_000) }), true);
  assert.equal(isActiveMembership({ status: "active", subscriptionExpiresAt: { toMillis: () => Date.now() + 60_000 } }), true);
  assert.equal(isActiveMembership({ status: "active", subscriptionExpiresAt: new Date(Date.now() - 60_000) }), false);
  assert.equal(isActiveMembership({ status: "active", subscriptionExpiresAt: "not-a-timestamp" }), false);
  assert.equal(isActiveMembership({ status: "active", subscriptionExpiresAt: "2030-01-01T00:00:00.000Z" }), false);
  assert.equal(isActiveMembership({ status: "active", subscriptionExpiresAt: 123 }), false);
  assert.equal(isActiveMembership({ status: "active", subscriptionExpiresAt: null }), false);
  assert.equal(isActiveMembership({ status: "active", subscriptionExpiresAt: { toMillis: () => Number.NaN } }), false);
  assert.equal(isActiveMembership({ status: "active", subscriptionStatus: "expired" }), false);
  assert.equal(subscriptionExpiryMillis("2030-01-01T00:00:00.000Z"), null);
});

test("Manager action permissions accept only registered CRUD operations and normalize deterministically", () => {
  assert.deepEqual(normalizeMessActionPermissions(["menus.create", "menus.update", "menus.create"]), [
    "menus.create", "menus.update"
  ]);
  assert.deepEqual(normalizeMessActionPermissions([]), []);
  assert.throws(() => normalizeMessActionPermissions(["system.erase"]), /Unsupported action permission/);
  assert.throws(() => normalizeMessActionPermissions("menus.create"), /must be an array/);
});
