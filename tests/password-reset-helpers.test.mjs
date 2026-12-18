import test from "node:test";
import assert from "node:assert/strict";

import {
  getPasswordResetFeedback,
  normalizePasswordResetEmail
} from "../assets/js/password-reset-helpers.mjs";

test("trims surrounding whitespace and preserves the reset email casing", ()=>{
  assert.equal(
    normalizePasswordResetEmail("  Member@Example.COM "),
    "Member@Example.COM"
  );
});

test("rejects malformed reset addresses", ()=>{
  assert.throws(
    ()=>normalizePasswordResetEmail("not-an-email"),
    /Invalid email address/
  );
  assert.throws(()=>normalizePasswordResetEmail(""), /Invalid email address/);
});

test("does not reveal whether an account exists", ()=>{
  assert.deepEqual(
    getPasswordResetFeedback(),
    getPasswordResetFeedback("auth/user-not-found")
  );
  assert.equal(
    getPasswordResetFeedback("auth/user-not-found").status,
    "success"
  );
  assert.match(getPasswordResetFeedback().message, /After the change is confirmed/);
});

test("reports Firebase configuration, throttling and network failures", ()=>{
  assert.equal(
    getPasswordResetFeedback("auth/invalid-email").message,
    "Invalid email address"
  );
  assert.equal(
    getPasswordResetFeedback("auth/operation-not-allowed").status,
    "error"
  );
  assert.equal(
    getPasswordResetFeedback("auth/too-many-requests").message,
    "Too many reset attempts. Try again later."
  );
  assert.equal(
    getPasswordResetFeedback("auth/network-request-failed").message,
    "Network unavailable. Check your connection and try again."
  );
});
