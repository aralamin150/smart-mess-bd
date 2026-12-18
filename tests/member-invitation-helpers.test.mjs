import test from "node:test";
import assert from "node:assert/strict";

import {
  assertInvitationCanBeAccepted,
  normalizeInvitationEmail
} from "../assets/js/member-invitation-helpers.mjs";

test("normalizes invited email and rejects malformed identities", ()=>{
  assert.equal(
    normalizeInvitationEmail("  Member@Example.COM "),
    "member@example.com"
  );
  assert.throws(
    ()=>normalizeInvitationEmail("not-an-email"),
    /Invalid email address/
  );
  assert.throws(
    ()=>normalizeInvitationEmail("member/example.com"),
    /Invalid email address/
  );
});

test("accepts only a pending invitation for a matching verified identity", ()=>{
  const invitation = {
    status: "pending",
    email: "member@example.com",
    messId: "mess-1",
    memberId: "member-1",
    invitationId: "invite-1"
  };

  assert.doesNotThrow(()=>assertInvitationCanBeAccepted(
    invitation,
    {email: "Member@example.com", emailVerified: true},
    "mess-1"
  ));
  assert.throws(()=>assertInvitationCanBeAccepted(
    {...invitation, status: "revoked"},
    {email: "member@example.com", emailVerified: true},
    "mess-1"
  ), /no longer pending/);
  assert.throws(()=>assertInvitationCanBeAccepted(
    invitation,
    {email: "member@example.com", emailVerified: false},
    "mess-1"
  ), /Verify your email/);
  assert.throws(()=>assertInvitationCanBeAccepted(
    invitation,
    {email: "other@example.com", emailVerified: true},
    "mess-1"
  ), /does not match/);
  assert.throws(()=>assertInvitationCanBeAccepted(
    invitation,
    {email: "member@example.com", emailVerified: true},
    "mess-2"
  ), /different mess/);
});
