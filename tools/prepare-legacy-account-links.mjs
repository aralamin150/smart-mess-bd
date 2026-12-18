import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

function emailKey(email){
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

function groupByEmail(rows){
  const groups = new Map();
  for(const row of rows){
    const key = emailKey(row.email);
    if(key && !key.includes("/")){
      const group = groups.get(key) || [];
      group.push(row);
      groups.set(key, group);
    }
  }
  return groups;
}

export function buildLegacyAccountIndex({ profiles, authAccounts }){
  if(!Array.isArray(profiles) || !Array.isArray(authAccounts)){
    throw new Error("Supply complete profiles and authAccounts metadata arrays.");
  }
  const legacy = profiles.filter(profile => profile.id && profile.id === profile.username && !Object.hasOwn(profile, "accountType"));
  const legacyByEmail = groupByEmail(legacy);
  const authByEmail = groupByEmail(authAccounts);
  const entries = [];
  for(const [email, candidates] of legacyByEmail){
    const accounts = authByEmail.get(email) || [];
    const original = candidates[0];
    const account = accounts[0];
    const profileStatus = Object.hasOwn(original, "status") ? original.status : "active";
    const messId = Object.hasOwn(original, "messId") ? original.messId : "legacy_default";
    let data = { state: "pending" };

    if(candidates.length > 1 || accounts.length > 1){
      data = { state: "ambiguous" };
    }else if(account?.emailVerified === true && account.disabled !== true
      && account.uid && account.uid !== original.id
      && ["active", "Active"].includes(profileStatus)
      && ["admin", "manager", "viewer", "user"].includes(original.role)
      && typeof messId === "string" && messId.trim() && !messId.includes("/")){
      data = {
        state: "approved",
        uid: account.uid,
        legacyUsername: original.username,
        role: original.role,
        profileStatus,
        messId
      };
    }
    entries.push({ path: `legacyAccountLinks/${email}`, data });
  }
  const withoutEmail = legacy.filter(profile => !legacyByEmail.has(emailKey(profile.email))).length;
  return { entries, withoutEmail };
}

if(import.meta.url === pathToFileURL(process.argv[1] || "").href){
  if(process.argv.length !== 3){
    console.error("Usage: node tools/prepare-legacy-account-links.mjs <metadata-inventory.json>");
    process.exitCode = 1;
  }else{
    try{
      const inventory = JSON.parse(await readFile(process.argv[2], "utf8"));
      console.log(JSON.stringify(buildLegacyAccountIndex(inventory), null, 2));
    }catch{
      console.error("Could not prepare the legacy account index from the supplied inventory.");
      process.exitCode = 1;
    }
  }
}
