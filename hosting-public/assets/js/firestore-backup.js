import { auth } from "../../firebase/firebase-config.js";
import {
  createTenantBackup,
  dryRunRecovery,
  executeRecovery,
  newRequestKey
} from "./backend-client.js";
import { currentMessId } from "../../firebase/tenant-data.js";

const reportElement = document.getElementById("recoveryReport");

function notify(message, type = "info") {
  if (typeof showToast === "function") showToast(message, type === "error" ? "error" : "success");
  else alert(message);
}

function showReport(report) {
  if (!reportElement) return;
  reportElement.textContent = JSON.stringify(report, null, 2);
}

function reportMessage(report) {
  const counts = Object.entries(report?.byCollection || {})
    .filter(([, value]) => value?.total)
    .map(([name, value]) => `${name}: ${value.total} total, ${value.restore || 0} new, ${value.duplicate || 0} duplicate, ${value.conflict || 0} conflict`);
  return [
    `Records: ${report?.totalRecords ?? 0}`,
    `New records: ${report?.candidates ?? 0}`,
    `Issues: ${report?.issues?.length ?? 0}`,
    `Conflicts: ${report?.conflicts?.length ?? 0}`,
    ...counts.slice(0, 8)
  ].join("\n");
}

async function downloadBackup() {
  try {
    if (!auth.currentUser) throw new Error("Sign in as a Manager/Admin before downloading backup.");
    const messId = currentMessId();
    const backup = await createTenantBackup({ messId });
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `SmartMessBD-Backup-${new Date().toISOString().slice(0, 10)}-${messId}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
    notify(`Secure backup downloaded. ${Object.keys(backup.collections || {}).length} collections exported.`);
  } catch (error) {
    console.error("Secure backup export failed", error);
    notify(error.message || "Backup export failed.", "error");
  }
}

async function readBackupFile() {
  const file = document.getElementById("restoreFile")?.files?.[0];
  if (!file) throw new Error("Select a backup file first.");
  if (file.size > 10 * 1024 * 1024) throw new Error("Backup file is too large for secure recovery.");
  return JSON.parse(await file.text());
}

async function safeRestoreBackup() {
  try {
    const messId = currentMessId();
    const backup = await readBackupFile();
    const preview = await dryRunRecovery({
      messId,
      backup,
      idempotencyKey: newRequestKey("recovery-preview")
    });
    showReport(preview.report);
    if (!preview.report?.valid || !preview.planId) {
      notify(`Recovery validation failed.\n\n${reportMessage(preview.report)}`, "error");
      return;
    }
    if (!confirm(
      `Secure recovery preview\n\n${reportMessage(preview.report)}\n\n` +
      "Existing records will never be overwritten. A conflicting record stops the atomic recovery.\n\nContinue?"
    )) return;
    const result = await executeRecovery({
      messId,
      planId: preview.planId,
      backup,
      idempotencyKey: newRequestKey("recovery-execute")
    });
    showReport(result);
    notify(`Recovery completed. ${result.candidates ?? 0} new records were restored.`);
  } catch (error) {
    console.error("Secure recovery failed", error);
    showReport(error.details || { error: error.message });
    notify(error.message || "Recovery failed. No partial client-side restore was attempted.", "error");
  }
}

document.getElementById("downloadBackupBtn")?.addEventListener("click", downloadBackup);
document.getElementById("restoreBackupBtn")?.addEventListener("click", safeRestoreBackup);

window.downloadBackup = downloadBackup;
window.safeRestoreBackup = safeRestoreBackup;
