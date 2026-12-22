import { app, auth, functionsRegion } from "../../firebase/firebase-config.js";
import {
  getFunctions,
  httpsCallable
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js";

const functions = getFunctions(app, functionsRegion);

export function newRequestKey(prefix = "request") {
  const id = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${id}`;
}

async function call(name, data) {
  if (!auth.currentUser) throw new Error("Sign in before using the secure backend.");
  await auth.currentUser.getIdToken(true);
  const callable = httpsCallable(functions, name);
  const response = await callable(data);
  return response.data;
}

export function activateGlobalAdmin(data = {}) { return call("activateGlobalAdmin", data); }
export function saveGlobalMenuRegistry(data) { return call("saveGlobalMenuRegistry", data); }
export function provisionManagedUser(data) { return call("provisionManagedUser", data); }
export function setUserActionPermissions(data) { return call("setUserActionPermissions", data); }
export function manageRole(data) { return call("manageRole", data); }
export function setUserStatus(data) { return call("setUserStatus", data); }
export function createTenantBackup(data) { return call("createTenantBackup", data); }
export function dryRunRecovery(data) { return call("dryRunRecovery", data); }
export function executeRecovery(data) { return call("executeRecovery", data); }
export function getRecoveryReport(data) { return call("getRecoveryReport", data); }

export function listMyMessMemberships(data = {}) { return call("listMyMessMemberships", data); }

export function listMessAccounts(data) { return call("listMessAccounts", data); }

export function acceptMessInvitation(data) { return call("acceptMessInvitation", data); }
