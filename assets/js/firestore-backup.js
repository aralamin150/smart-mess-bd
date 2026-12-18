import { auth, db }
from "../../firebase/firebase-config.js";

import {
collection,
getDoc,
getDocs,
doc,
runTransaction,
serverTimestamp,
setDoc,
currentMessId
} from "../../firebase/tenant-data.js";

import { getRestorePreflightIssues, getRestoreIdentityIssues } from "./backup-restore-safety.mjs";

/* ============================================================================
   BACKUP FORMAT SPECIFICATION
   ============================================================================

   Backup JSON structure:
   {
     "metadata": {
       "schemaVersion": "2.7.1-P09",
       "tenantId": "<messId>",
       "createdAt": "<ISO timestamp>",
       "createdBy": "<auth.uid>",
       "recordCount": { ... }
     },
     "collections": {
       "members": [...],
       "meals": [...],
       "expenses": [...],
       "deposits": [...],
       "menus": [...],
       "activities": [...],
       "settings": [...],
       "bills": [...],
       "invoices": [...],
       "payments": [...],
       "rooms": [...],
       "notices": [...],
       "reports": [...],
       "personalExpenses": [...],
       "moduleSettings": [...],
       "membershipAudit": [...],
       "fundTransactions": [...],
       "fundReconciliations": [...]
     }
   }

   Key design rules:
   - Integer-cent values (amountCents) preserved as numbers
   - BDT currency string preserved
   - Tenant scoping via currentMessId()
   - Append-only audit records NOT exported (they are append-only)
   - Deprecated/legacy fields handled gracefully
   - Schema version for forward/backward compatibility
   ============================================================================ */

/* DOWNLOAD TENANT-SCOPED BACKUP */

async function downloadBackup(){
console.log("SMART MESS BD BACKUP v2.7.1-P09");

try{
  if(!auth.currentUser){
    throw new Error("Sign in as a Manager/Admin before downloading backup.");
  }

  const messId = currentMessId();
  if(!messId){
    throw new Error("No mess is selected for this account. Select a mess first.");
  }

  const profileSnapshot = await getDoc(doc(db, "users", auth.currentUser.uid));
  const actorProfile = profileSnapshot.exists() ? profileSnapshot.data() : null;

  if(
    !actorProfile ||
    actorProfile.messId !== messId ||
    !["admin", "manager"].includes(actorProfile.role) ||
    !["active", "Active", undefined].includes(actorProfile.status)
  ){
    throw new Error("Only an active Manager/Admin in this mess can download backup.");
  }

  const backupData = {
    metadata: {
      schemaVersion: "2.7.1-P09",
      tenantId: messId,
      createdAt: new Date().toISOString(),
      createdBy: auth.currentUser.uid
    },
    collections: {}
  };

  // Supported collection allowlist (matches isSupportedMessCollection())
  const supportedCollections = [
    "members", "meals", "expenses", "deposits", "menus",
    "activities", "settings", "bills", "invoices", "payments",
    "rooms", "notices", "reports"
  ];

  // Download each supported collection from the selected tenant path only.
  for(const colName of supportedCollections){
    const snap =
      await getDocs(
        collection(db, "messes", messId, colName)
      );

    backupData.collections[colName] = [];
    snap.forEach((d)=>{
      backupData.collections[colName].push({
        ...d.data(),
        id:d.id
      });
    });
  }

  // Download financial collections (tenant-scoped via messes/{messId}/)
  const financialCollections = [
    "personalExpenses", "moduleSettings", "membershipAudit",
    "fundTransactions", "fundReconciliations"
  ];

  for(const colName of financialCollections){
    const snap =
      await getDocs(
        collection(db, "messes", messId, colName)
      );

    backupData.collections[colName] = [];
    snap.forEach((d)=>{
      backupData.collections[colName].push({
        id:d.id,
        ...d.data()
      });
    });
  }

  backupData.metadata.recordCount = Object.fromEntries(
    Object.entries(backupData.collections).map(([name, records])=>[name, records.length])
  );

  // Settings were already exported by the supported collection allowlist above.
  // User profiles are intentionally excluded: they contain account/role data and
  // are not part of the tenant restore schema.
  
  /* DOWNLOAD JSON */

  const blob =
    new Blob(
      [
        JSON.stringify(
          backupData,
          null,
          2
        )
      ],
      {
        type:"application/json"
      }
    );

  const link =
    document.createElement("a");

  link.href =
    URL.createObjectURL(blob);

  link.download =
   `SmartMessBD-Backup-${
    new Date()
      .toISOString()
      .slice(0,10)
   }-${messId}.json`;

  link.click();

  alert(
    `Backup Download Complete\n\n` +
    `Tenant: ${messId}\n` +
    `Schema Version: 2.7.1-P09\n` +
    `Records: ` +
    `members=${backupData.collections.members.length}, ` +
    `fundTransactions=${backupData.collections.fundTransactions.length}, ` +
    `fundReconciliations=${backupData.collections.fundReconciliations.length}`
  );

  if(typeof saveActivity !== "undefined"){
    saveActivity(
      '📥',
      'Database Backup Downloaded'
    );
  }

  console.log("Backup downloaded successfully:", messId);

}catch(error){

console.error(error);

alert(error.message);

}
}

/* RESTORE SAFE RECOVERY WORKFLOW */

// Restore timestamp helper - handles Firestore timestamp, JS Date, or number
function restoreTimestamp(value, label){
  if(value && typeof value.toDate === "function") return value;
  if(typeof value === "string"){
    const date = new Date(value);
    if(!Number.isNaN(date.getTime())) return date;
  }
  if(
    value &&
    Number.isFinite(value.seconds) &&
    Number.isFinite(value.nanoseconds)
  ){
    return new Date(value.seconds * 1000 + value.nanoseconds / 1000000);
  }
  throw new Error(`Backup ${label} timestamp is invalid.`);
}

// Expense audit snapshot builder
function expenseAuditSnapshot(record){
  return {
    expenseType:record.expenseType,
    amountCents:record.amountCents,
    category:record.category,
    status:record.status,
    paymentSource:record.paymentSource,
    allocationMethod:record.allocationMethod || null,
    allocationSnapshot:record.allocationSnapshot || null,
    memberId:record.memberId || null
  };
}

// Check if a record ID already exists in the target collection
async function recordExists(collectionName, recordId, messId = currentMessId()){
  // Tenant-scoped lookup. Permission/network errors must abort restore, not look absent.
  if(typeof messId !== "string" || !messId.trim()) throw new Error("A valid tenant is required for restore.");
  const ref = doc(db, "messes", messId, collectionName, recordId);
  const snap = await getDoc(ref);
  return snap.exists();
}

// Validate that member references exist in the current tenant
async function validateMemberReferences(memberIds, messId){
  const validIds = new Set();
  const invalidIds = [];

  for(const memberId of memberIds){
    if(typeof memberId !== "string" || !memberId.trim()){
      invalidIds.push(memberId);
      continue;
    }

    const ref = doc(db, "messes", messId, "members", memberId);
    const snap = await getDoc(ref);
    if(snap.exists() && snap.data().messId === messId){
      validIds.add(memberId);
    }else{
      invalidIds.push(memberId);
    }
  }

  return { validIds: [...validIds], invalidIds };
}

// Validate deposit references and linked transactions
async function validateDepositReferences(deposits, messId){
  const issues = [];

  for(const deposit of deposits){
    // Check that linked transaction exists if fundTransactionId is present
    if(deposit.fundTransactionId){
      const txRef = doc(db, "messes", messId, "fundTransactions", deposit.fundTransactionId);
      const txSnap = await getDoc(txRef);
      if(!txSnap.exists()){
        issues.push({
          depositId: deposit.id,
          issue: `Linked fund transaction ${deposit.fundTransactionId} not found`
        });
      }
    }

    // Check member exists
    if(deposit.memberId){
      const memberRef = doc(db, "messes", messId, "members", deposit.memberId);
      const memberSnap = await getDoc(memberRef);
      if(!memberSnap.exists() || memberSnap.data().messId !== messId){
        issues.push({
          depositId: deposit.id,
          issue: `Member ${deposit.memberId} not found in tenant`
        });
      }
    }
  }

  return issues;
}

// Validate fund transaction references
async function validateFundTransactionReferences(transactions, messId){
  const issues = [];

  for(const tx of transactions){
    // Verify related records exist based on type
    if(tx.type === "member_deposit" && tx.relatedRecordId){
      const depositRef = doc(db, "messes", messId, "deposits", tx.relatedRecordId);
      const depositSnap = await getDoc(depositRef);
      if(!depositSnap.exists()){
        issues.push({
          transactionId: tx.transactionId,
          issue: `Related deposit ${tx.relatedRecordId} not found`
        });
      }
    }

    if(tx.type === "market_payment" && tx.relatedRecordId){
      const expenseRef = doc(db, "messes", messId, "expenses", tx.relatedRecordId);
      const expenseSnap = await getDoc(expenseRef);
      if(!expenseSnap.exists()){
        issues.push({
          transactionId: tx.transactionId,
          issue: `Related expense ${tx.relatedRecordId} not found`
        });
      }
    }

    // Verify integer-cent precision
    if(typeof tx.amountCents === "number" && !Number.isInteger(tx.amountCents)){
      issues.push({
        transactionId: tx.transactionId,
        issue: `Non-integer amountCents: ${tx.amountCents}`
      });
    }
  }

  return issues;
}

// ============================================================================
// SAFE RESTORE - Preview and Validation Phase
// ============================================================================

async function validateBackup(data, messId){
  const validationReport = {
    isValid: true,
    issues: [],
    stats: {
      totalRecords: 0,
      byCollection: {},
      financialRecords: {
        transactions: 0,
        reconciliations: 0,
        deposits: 0
      }
    }
  };

  if(!data || !data.collections){
    validationReport.isValid = false;
    validationReport.issues.push("Invalid backup format: missing collections");
    return validationReport;
  }

  // If present, record counts must match the actual backup payload.
  if(data.metadata?.recordCount !== undefined){
    if(!data.metadata.recordCount || typeof data.metadata.recordCount !== "object" || Array.isArray(data.metadata.recordCount)){
      validationReport.isValid = false;
      validationReport.issues.push("Backup recordCount metadata is invalid.");
    }else{
      for(const [name, count] of Object.entries(data.metadata.recordCount)){
        const actual = data.collections[name];
        if(!Array.isArray(actual) || !Number.isSafeInteger(count) || count < 0 || count !== actual.length){
          validationReport.isValid = false;
          validationReport.issues.push(`Backup record count mismatch for ${name}; restore stopped before writing.`);
        }
      }
    }
  }

  // Fail closed before any writes when the backup contains records whose
  // Firestore rules require an atomic audit-linked restore workflow.
  const restoreBlockers = getRestorePreflightIssues(data.collections);
  if(restoreBlockers.length){
    validationReport.isValid = false;
    validationReport.issues.push(...restoreBlockers);
  }

  // Identity is mandatory: never import a backup with missing or foreign tenant metadata.
  const identityIssues = getRestoreIdentityIssues(data.metadata, messId);
  if(identityIssues.length){
    validationReport.isValid = false;
    validationReport.issues.push(...identityIssues);
  }

  // Validate and count each collection
  const collections = {
    "members": "members",
    "meals": "meals",
    "expenses": "expenses",
    "deposits": "deposits",
    "menus": "menus",
    "activities": "activities",
    "settings": "settings",
    "bills": "bills",
    "invoices": "invoices",
    "payments": "payments",
    "rooms": "rooms",
    "notices": "notices",
    "reports": "reports",
    "personalExpenses": "personalExpenses",
    "moduleSettings": "moduleSettings",
    "membershipAudit": "membershipAudit",
    "fundTransactions": "fundTransactions",
    "fundReconciliations": "fundReconciliations"
  };

  for(const [key, collectionName] of Object.entries(collections)){
    const items = data.collections[collectionName] || [];
    validationReport.stats.byCollection[collectionName] = items.length;
    validationReport.stats.totalRecords += items.length;

    // Collection-specific validation
    for(const item of items){
      // Check for required ID
      if(!item || !item.id){
        validationReport.issues.push(
          `Collection ${collectionName}: record missing ID, skipped`
        );
        continue;
      }

      // Tenant scoping check for tenant-scoped collections
      if(key !== "settings" && key !== "users" && key !== "reports"){
        if(item.messId && item.messId !== messId){
          validationReport.issues.push(
            `Collection ${collectionName}: record ${item.id} has messId "${item.messId}" which does not match current mess "${messId}", skipped`
          );
          continue;
        }
      }

      // Financial record integer-cent validation
      if(key === "fundTransactions" || key === "fundReconciliations"){
        if(item.amountCents !== undefined && typeof item.amountCents === "number" && !Number.isInteger(item.amountCents)){
          validationReport.issues.push(
            `Collection ${collectionName}: record ${item.id} has non-integer amountCents: ${item.amountCents}, skipped`
          );
          continue;
        }
      }

      // Deposit validation
      if(key === "deposits"){
        if(item.fundTransactionId && !item.memberId){
          validationReport.issues.push(
            `Collection ${collectionName}: record ${item.id} has fundTransactionId but no memberId, may be incomplete`
          );
        }
      }
    }
  }

  // Financial record cross-validation
  const ftCount = validationReport.stats.byCollection.fundTransactions || 0;
  const frCount = validationReport.stats.byCollection.fundReconciliations || 0;
  const depCount = validationReport.stats.byCollection.deposits || 0;

  validationReport.stats.financialRecords = {
    transactions: ftCount,
    reconciliations: frCount,
    deposits: depCount
  };

  // Validation findings are fatal. Never start writes from a backup that
  // contains malformed records, tenant mismatches or invalid financial values.
  if(validationReport.issues.length > 0){
    validationReport.isValid = false;
  }

  return validationReport;
}

// ============================================================================
// SAFE RESTORE - Recovery Phase with conflict detection
// ============================================================================

async function safeRestoreBackup(){
  const file =
    document.getElementById("restoreFile").files[0];

  if(!file){
    alert("Select Backup File");
    return;
  }

  const reader = new FileReader();

  reader.onload = async function(e){
    try{
      const data = JSON.parse(e.target.result);
      const messId = currentMessId();

      if(!messId){
        throw new Error("No mess is selected for this account.");
      }
      if(!auth.currentUser || auth.currentUser.emailVerified !== true){
        throw new Error("A verified Manager/Admin account is required to restore a backup.");
      }
      const profileSnapshot = await getDoc(doc(db, "users", auth.currentUser.uid));
      const actorProfile = profileSnapshot.exists() ? profileSnapshot.data() : null;
      const allowedStatus = actorProfile?.status === undefined || ["active", "Active"].includes(actorProfile.status);
      const allowedSubscription = actorProfile?.subscriptionStatus === undefined || ["active", "trial", "paid"].includes(actorProfile.subscriptionStatus);
      const expiry = actorProfile?.subscriptionExpiresAt;
      const expiryMs = expiry && typeof expiry.toDate === "function" ? expiry.toDate().getTime() : null;
      const validExpiry = expiry === undefined || (expiryMs !== null && expiryMs >= Date.now());
      if(!actorProfile || actorProfile.messId !== messId || !["admin", "manager"].includes(actorProfile.role)
        || !allowedStatus || !allowedSubscription || !validExpiry){
        throw new Error("Only an active, eligible Manager/Admin in the selected mess can restore backups.");
      }

      // Step 1: Validate backup
      const validation = await validateBackup(data, messId);

      if(!validation.isValid){
        const issueSummary = validation.issues.slice(0, 10).join("\n");
        alert(
          `Backup Validation Failed\n\n` +
          `Found ${validation.issues.length} issue(s):\n${issueSummary}\n\n` +
          `Cannot proceed with safe recovery. Please review the backup file.`
        );
        return;
      }

      // Step 2: Preview and get manager confirmation
      const totalRecords = validation.stats.totalRecords;
      const financialStats = validation.stats.financialRecords;

      const confirmRestore = confirm(
        `Smart Mess BD Recovery Preview\n\n` +
        `Tenant: ${messId}\n\n` +
        `Backup contains ${totalRecords} records total:\n` +
        `• ${financialStats.transactions} fund transactions\n` +
        `• ${financialStats.reconciliations} reconciliations\n` +
        `• ${financialStats.deposits} deposits\n\n` +
        `All existing financial records will be preserved. ` +
        `No records will be overwritten or replayed. ` +
        `Only new records (without existing IDs) will be imported.\n\n` +
        `Do you want to proceed with recovery?`
      );

      if(!confirmRestore){
        alert("Recovery cancelled by user.");
        return;
      }

      // Step 3: Perform safe restore
      let restoredCount = 0;
      let skippedCount = 0;
      let conflictCount = 0;
      const skipReasons = [];

      // Helper: safely set document only if it doesn't exist
      async function safeSetDoc(collectionName, documentId, data){
        const ref = doc(db, "messes", messId, collectionName, documentId);
        const snap = await getDoc(ref);

        if(snap.exists()){
          conflictCount++;
          skipReasons.push(
            `Collection ${collectionName}: record ${documentId} already exists, skipped`
          );
          return false;
        }

        await setDoc(ref, data);
        restoredCount++;
        return true;
      }

      // 1. RESTORE MEMBERS
      for(const item of (data.collections.members || [])){
        if(!item || !item.id) continue;

        const exists = await recordExists("members", item.id, messId);
        if(exists){
          skipReasons.push(`members: ${item.id} already exists, skipped`);
          skippedCount++;
          continue;
        }

        const memberRef = doc(db, "messes", messId, "members", item.id);
        const memberData = {};

        const memberFields = [
          "name", "mobile", "room", "rent", "advance",
          "joiningDate", "cookBill", "due", "status", "accessStatus"
        ];

        for(const field of memberFields){
          if(Object.prototype.hasOwnProperty.call(item, field)){
            memberData[field] = item[field];
          }
        }

        // Set default status if not present
        if(!memberData.status) memberData.status = "Active";

        await setDoc(memberRef, memberData);
        restoredCount++;
      }

      // 2. RESTORE MEALS
      for(const item of (data.collections.meals || [])){
        if(!item || !item.id) continue;

        const exists = await recordExists("meals", item.id, messId);
        if(exists){
          skipReasons.push(`meals: ${item.id} already exists, skipped`);
          skippedCount++;
          continue;
        }

        await safeSetDoc("meals", item.id, item);
      }

      // 3. RESTORE EXPENSES (non-financial fields only, with conflict detection)
      for(const item of (data.collections.expenses || [])){
        if(!item || !item.id) continue;

        const expenseType = item.expenseType;

        if(expenseType === "fixed"){
          // Fixed expense - check if exists, only write if new
          const exists = await recordExists("expenses", item.id, messId);
          if(exists){
            skipReasons.push(`expenses (fixed): ${item.id} already exists, skipped`);
            skippedCount++;
            continue;
          }

          const expenseRef = doc(db, "messes", messId, "expenses", item.id);
          const expenseData = {
            expenseType: item.expenseType,
            title: item.title || "Fixed Expense",
            amountCents: item.amountCents || 0,
            category: item.category || "general",
            date: item.date,
            paymentSource: item.paymentSource || "mess_fund",
            description: item.description,
            messId: messId,
            createdAt: item.createdAt,
            updatedAt: item.updatedAt
          };

          // Check for fundPaymentStatus - if already paid, don't overwrite
          if(item.fundPaymentStatus === "paid"){
            skipReasons.push(`expenses (fixed): ${item.id} already paid, preserving existing record`);
            skippedCount++;
            continue;
          }

          await setDoc(expenseRef, expenseData, { merge: true });
          restoredCount++;
        }else{
          // Regular expense - check if exists
          const exists = await recordExists("expenses", item.id, messId);
          if(exists){
            skipReasons.push(`expenses: ${item.id} already exists, skipped`);
            skippedCount++;
            continue;
          }

          await safeSetDoc("expenses", item.id, item);
        }
      }

      // 4. RESTORE PERSONAL EXPENSES (audited, conflict-detected)
      for(const item of (data.collections.personalExpenses || [])){
        if(!item || !item.id) continue;

        const exists = await recordExists("personalExpenses", item.id, messId);
        if(exists){
          skipReasons.push(`personalExpenses: ${item.id} already exists, skipped (preserving audit trail)`);
          skippedCount++;
          continue;
        }

        // Verify member exists
        if(item.memberId){
          const memberRef = doc(db, "messes", messId, "members", item.memberId);
          const memberSnap = await getDoc(memberRef);
          if(!memberSnap.exists() || memberSnap.data().messId !== messId){
            skipReasons.push(`personalExpenses: ${item.id} references member ${item.memberId} not found in tenant, skipped`);
            skippedCount++;
            continue;
          }
        }

        // Verify setting is enabled (personal expense module must be enabled)
        if(item.paymentSource !== "member_personal_money"){
          // Only check setting for non-personal-payment sources
          const settingRef = doc(db, "messes", messId, "moduleSettings", "personalExpense");
          const settingSnap = await getDoc(settingRef);
          if(settingSnap.exists() && settingSnap.data().enabled !== true){
            skipReasons.push(`personalExpenses: ${item.id} - personal expense module disabled, skipped`);
            skippedCount++;
            continue;
          }
        }

        const personalRef = doc(db, "messes", messId, "personalExpenses", item.id);
        const personalData = {
          ...item,
          messId: messId,
          lastAuditId: crypto.randomUUID()
        };

        await setDoc(personalRef, personalData);
        restoredCount++;
      }

      // 5. RESTORE DEPOSITS (never replay, just import if new)
      for(const item of (data.collections.deposits || [])){
        if(!item || !item.id) continue;

        const exists = await recordExists("deposits", item.id, messId);
        if(exists){
          skipReasons.push(`deposits: ${item.id} already exists, skipped (prevents replay)`);
          skippedCount++;
          continue;
        }

        // Check for linked fund transaction - if exists, don't recreate
        if(item.fundTransactionId){
          const txRef = doc(db, "messes", messId, "fundTransactions", item.fundTransactionId);
          const txSnap = await getDoc(txRef);
          if(txSnap.exists()){
            skipReasons.push(`deposits: ${item.id} has linked fund transaction ${item.fundTransactionId} already exists, skipped (prevents replay)`);
            skippedCount++;
            continue;
          }
        }

        const depositRef = doc(db, "messes", messId, "deposits", item.id);
        const depositData = {
          ...item,
          messId: messId,
          createdAt: item.createdAt ? restoreTimestamp(item.createdAt, "created") : new Date()
        };

        await setDoc(depositRef, depositData);
        restoredCount++;
      }

      // 6. RESTORE MENUS
      for(const item of (data.collections.menus || [])){
        if(!item || !item.id) continue;

        const exists = await recordExists("menus", item.id, messId);
        if(exists){
          skipReasons.push(`menus: ${item.id} already exists, skipped`);
          skippedCount++;
          continue;
        }

        await safeSetDoc("menus", item.id, item);
      }

      // 7. RESTORE ACTIVITIES
      for(const item of (data.collections.activities || [])){
        if(!item || !item.id) continue;

        const exists = await recordExists("activities", item.id, messId);
        if(exists){
          skipReasons.push(`activities: ${item.id} already exists, skipped`);
          skippedCount++;
          continue;
        }

        await safeSetDoc("activities", item.id, item);
      }

      // 8. RESTORE SETTINGS (global, merge only)
      for(const item of (data.collections.settings || [])){
        if(!item || !item.id) continue;

        const exists = await recordExists("settings", item.id, messId);
        if(exists){
          skipReasons.push(`settings: ${item.id} already exists, skipped`);
          skippedCount++;
          continue;
        }

        const settingRef = doc(db, "messes", messId, "settings", item.id);
        await setDoc(settingRef, item, { merge: true });
        restoredCount++;
      }

      // 9. RESTORE BILLS
      for(const item of (data.collections.bills || [])){
        if(!item || !item.id) continue;

        const exists = await recordExists("bills", item.id, messId);
        if(exists){
          skipReasons.push(`bills: ${item.id} already exists, skipped`);
          skippedCount++;
          continue;
        }

        await safeSetDoc("bills", item.id, item);
      }

      // 10. RESTORE INVOICES
      for(const item of (data.collections.invoices || [])){
        if(!item || !item.id) continue;

        const exists = await recordExists("invoices", item.id, messId);
        if(exists){
          skipReasons.push(`invoices: ${item.id} already exists, skipped`);
          skippedCount++;
          continue;
        }

        await safeSetDoc("invoices", item.id, item);
      }

      // 11. RESTORE PAYMENTS
      for(const item of (data.collections.payments || [])){
        if(!item || !item.id) continue;

        const exists = await recordExists("payments", item.id, messId);
        if(exists){
          skipReasons.push(`payments: ${item.id} already exists, skipped`);
          skippedCount++;
          continue;
        }

        await safeSetDoc("payments", item.id, item);
      }

      // 12. RESTORE ROOMS
      for(const item of (data.collections.rooms || [])){
        if(!item || !item.id) continue;

        const exists = await recordExists("rooms", item.id, messId);
        if(exists){
          skipReasons.push(`rooms: ${item.id} already exists, skipped`);
          skippedCount++;
          continue;
        }

        await safeSetDoc("rooms", item.id, item);
      }

      // 13. RESTORE NOTICES
      for(const item of (data.collections.notices || [])){
        if(!item || !item.id) continue;

        const exists = await recordExists("notices", item.id, messId);
        if(exists){
          skipReasons.push(`notices: ${item.id} already exists, skipped`);
          skippedCount++;
          continue;
        }

        await safeSetDoc("notices", item.id, item);
      }

      // 14. RESTORE REPORTS
      for(const item of (data.collections.reports || [])){
        if(!item || !item.id) continue;

        const exists = await recordExists("reports", item.id, messId);
        if(exists){
          skipReasons.push(`reports: ${item.id} already exists, skipped`);
          skippedCount++;
          continue;
        }

        await safeSetDoc("reports", item.id, item);
      }

      // 15. RESTORE MEMBERSHIP AUDIT (append-only, only new records)
      for(const item of (data.collections.membershipAudit || [])){
        if(!item || !item.id) continue;

        const exists = await recordExists("membershipAudit", item.id, messId);
        if(exists){
          skipReasons.push(`membershipAudit: ${item.id} already exists, skipped (append-only preservation)`);
          skippedCount++;
          continue;
        }

        // Only restore if it's a new audit record (not overwriting existing)
        const auditRef = doc(db, "messes", messId, "membershipAudit", item.id);
        await setDoc(auditRef, {
          ...item,
          messId: messId,
          recordType: item.recordType || "membership"
        });
        restoredCount++;
      }

      // 16. RESTORE FUND TRANSACTIONS (never replay - only if new)
      for(const item of (data.collections.fundTransactions || [])){
        if(!item || !item.id) continue;

        const exists = await recordExists("fundTransactions", item.id, messId);
        if(exists){
          skipReasons.push(`fundTransactions: ${item.id} already exists, skipped (prevents replay/overwrite)`);
          skippedCount++;
          continue;
        }

        // Verify integer-cent precision
        if(typeof item.amountCents === "number" && !Number.isInteger(item.amountCents)){
          skipReasons.push(`fundTransactions: ${item.id} has non-integer amountCents, skipped`);
          skippedCount++;
          continue;
        }

        // Verify BDT currency
        if(item.currency && item.currency !== "BDT"){
          skipReasons.push(`fundTransactions: ${item.id} has non-BDT currency: ${item.currency}, skipped`);
          skippedCount++;
          continue;
        }

        const txRef = doc(db, "messes", messId, "fundTransactions", item.id);
        const txData = {
          ...item,
          messId: messId,
          createdAt: item.createdAt ? restoreTimestamp(item.createdAt, "created") : new Date()
        };

        await setDoc(txRef, txData);
        restoredCount++;
      }

      // 17. RESTORE FUND RECONCILIATIONS (never replay)
      for(const item of (data.collections.fundReconciliations || [])){
        if(!item || !item.id) continue;

        const exists = await recordExists("fundReconciliations", item.id, messId);
        if(exists){
          skipReasons.push(`fundReconciliations: ${item.id} already exists, skipped (prevents replay)`);
          skippedCount++;
          continue;
        }

        // Verify integer-cent precision
        if(typeof item.differenceCents === "number" && !Number.isInteger(item.differenceCents)){
          skipReasons.push(`fundReconciliations: ${item.id} has non-integer differenceCents, skipped`);
          skippedCount++;
          continue;
        }

        const rcRef = doc(db, "messes", messId, "fundReconciliations", item.id);
        const rcData = {
          ...item,
          messId: messId,
          createdAt: item.createdAt ? restoreTimestamp(item.createdAt, "created") : new Date()
        };

        await setDoc(rcRef, rcData);
        restoredCount++;
      }

      // Final summary
      const totalSkipped = skippedCount + conflictCount;
      const message = `
Restore Complete. ${restoredCount} records imported.
${skippedCount} records skipped (already exist or would overwrite financial history).
${conflictCount} records had conflicts.
${totalSkipped} total records not modified.

Financial records preserved intact:
• ${financialStats.transactions} fund transactions (append-only, not replayed)
• ${financialStats.reconciliations} reconciliations (append-only, not replayed)
• ${financialStats.deposits} deposits (linked transactions preserved)

Skip reasons: ${skipReasons.slice(0, 5).join("; ")}${skipReasons.length > 5 ? ` + ${skipReasons.length - 5} more` : ""}
      `.trim();

      alert(message);

      if(typeof saveActivity !== "undefined"){
        saveActivity(
          '♻️',
          'Database Restored Successfully'
        );
      }

      console.log("Backup restored successfully:", { restoredCount, skippedCount, conflictCount });

    }catch(error){
      console.error(error);
      alert(error.message);
    }
  };

  reader.readAsText(file);
}

/* BUTTONS */

document
.getElementById("downloadBackupBtn")
.addEventListener("click", downloadBackup);

document
.getElementById("restoreBackupBtn")
.addEventListener("click", safeRestoreBackup);
