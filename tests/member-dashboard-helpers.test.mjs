import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

import {
  buildMemberDashboardModel,
  resolveMemberDashboardAccess
} from "../assets/js/member-dashboard-helpers.mjs";

const user = {
  uid: "auth-user-1",
  email: "member@example.com",
  emailVerified: true
};

const profile = {
  accountType: "mess_member",
  role: "viewer",
  status: "active",
  email: "MEMBER@example.com",
  messId: "mess-1",
  memberId: "member-1",
  invitationId: "invite-1",
  username: "Member One"
};

const membership = {
  authUid: user.uid,
  invitationEmail: user.email,
  invitationId: profile.invitationId,
  accessStatus: "active",
  status: "Active",
  role: "viewer",
  name: "Member One",
  permissions: [],
  joiningDate: "2026-01-10",
  acceptedAt: "2026-01-11T00:00:00.000Z"
};

test("allows only an active verified member with matching tenant membership", ()=>{
  assert.equal(resolveMemberDashboardAccess(user, profile, membership), "active");
  assert.equal(resolveMemberDashboardAccess(null, profile, membership), "unauthenticated");
  assert.equal(resolveMemberDashboardAccess(user, null, null), "not-accepted");
  assert.equal(
    resolveMemberDashboardAccess(user, {...profile, accountType: "mess_manager"}, membership),
    "other-account"
  );
  assert.equal(
    resolveMemberDashboardAccess({...user, emailVerified: false}, profile, membership),
    "email-unverified"
  );
  assert.equal(
    resolveMemberDashboardAccess(user, {...profile, status: "disabled"}, membership),
    "inactive"
  );
  assert.equal(
    resolveMemberDashboardAccess(user, profile, {...membership, accessStatus: "pending"}),
    "inactive"
  );
  assert.equal(
    resolveMemberDashboardAccess(user, profile, {...membership, authUid: "other-user"}),
    "membership-mismatch"
  );
  assert.equal(
    resolveMemberDashboardAccess(user, profile, {
      ...membership,
      invitationEmail: "another@example.com"
    }),
    "membership-mismatch"
  );
  assert.equal(
    resolveMemberDashboardAccess(user, profile, {
      ...membership,
      invitationId: "another-invitation"
    }),
    "membership-mismatch"
  );
  assert.equal(
    resolveMemberDashboardAccess(user, {...profile, memberId: ""}, membership),
    "profile-incomplete"
  );
});

test("dashboard model exposes profile fields without internal identifiers", ()=>{
  const model = buildMemberDashboardModel(user, profile, {
    ...membership,
    permissions: ["view_meals", "unknown_permission"]
  }, "Verified Mess");

  assert.deepEqual(model, {
    name: "Member One",
    email: "member@example.com",
    verificationStatus: "Verified",
    role: "Member — Read Only",
    membershipStatus: "Active",
    invitationStatus: "Accepted",
    acceptedAt: membership.acceptedAt,
    joiningDate: membership.joiningDate,
    messName: "Verified Mess",
    permissions: ["View meals"]
  });
  assert.equal("uid" in model, false);
  assert.equal("messId" in model, false);
  assert.equal("memberId" in model, false);
  assert.equal("invitationId" in model, false);
});

test("dashboard page has status and activity states without manager actions", async()=>{
  const html = await readFile(
    new URL("../pages/members/dashboard.html", import.meta.url),
    "utf8"
  );

  assert.match(html, /id="memberDashboardState"/);
  assert.match(html, /id="memberDashboardContent"/);
  assert.match(html, /id="personalActivityNotice"/);
  assert.doesNotMatch(html, /Create Invitation|Manage Members|Change Permissions/);
});
