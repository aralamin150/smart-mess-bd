import { copyFileSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = realpathSync(fileURLToPath(new URL("../", import.meta.url)));
const publicDirectory = "hosting-public";
const destination = join(root, publicDirectory);
const { hosting } = JSON.parse(readFileSync(join(root, "firebase.json"), "utf8"));
if (hosting?.public !== publicDirectory) {
  throw new Error(`Firebase Hosting must publish the generated ${publicDirectory} directory.`);
}

const scripts = [
  "activity.js", "backup-restore-safety.mjs", "currency-period-ui.js", "bazar-duty.js", "admin-activity.js", "admin-dashboard.js", "admin-users.js", "auth-flow-helpers.mjs", "backend-client.js", "bills.js", "dashboard.js", "deposit.js",
  "display-controls.js", "due-report.js", "expense-helpers.mjs", "expense-management.js", "mess-config-helpers.mjs", "expense-category-helpers.mjs",
  "expense-report.js", "expenses.js", "firestore-backup.js", "fixed-expense-report.js",
  "forgot-password.js", "fund-helpers.mjs", "fund-management.js", "history.js", "invoice.js",
  "language.js", "legacy-account-link.js", "loader.js", "login.js", "manager-registration.js",
  "meal-helpers.mjs", "meal-report.js", "meals.js", "member-dashboard-helpers.mjs",
  "member-dashboard.js", "member-invitation-helpers.mjs", "member-invite.js", "member-report.js",
  "members.js", "menu.js", "mess-register.js", "monthly-close-helpers.mjs",
  "monthly-close-store.mjs", "monthly-close.js", "notifications.js", "offline-queue.js", "pwa-register.js", "password-reset-helpers.mjs",
  "personal-expense-settings.js", "profit-loss.js", "receipt.js", "report-branding.js",
  "report-dashboard.js", "report-export.js", "report-helpers.mjs", "reports.js", "room-report.js",
  "security.js", "settings.js", "sidebar.js", "subscription.js", "tenant-transaction.mjs", "toast.js", "users.js", "currency-display.js"
];

const publicFiles = [
  "index.html", "login.html", "offline.html", "manifest.webmanifest", "service-worker.js", "forgot-password.html", "mess-register.html",
  "member-invite.html", "dashboard.html", "admin-dashboard.html", "admin-activity.html", "admin-users.html", "subscription.html", "developer.html",
  "pages/bazar-duty/bazar-duty.html", "pages/deposits/deposit.html", "pages/expenses/expenses.html", "pages/meals/meals.html",
  "pages/members/dashboard.html", "pages/members/members.html", "pages/menu/menu.html",
  "pages/reports/Bills.html", "pages/reports/due-report.html", "pages/reports/expense-report.html",
  "pages/reports/history.html", "pages/reports/invoice.html", "pages/reports/meal-report.html",
  "pages/reports/member-report.html", "pages/reports/monthly-close.html", "pages/reports/monthly-report.html",
  "pages/reports/profit-loss.html", "pages/reports/receipt.html", "pages/reports/reports.html",
  "pages/reports/room-report.html", "pages/settings/backup.html", "pages/settings/settings.html",
  "pages/users/users.html",
  "assets/css/darkmode.css", "assets/css/responsive.css", "assets/css/style.css",
  "assets/images/bg.jpg", "assets/images/developer.jpg", "assets/images/logo.png",
  "firebase/firebase-config.js", "firebase/tenant-data.js",
  ...scripts.map((filename) => `assets/js/${filename}`)
];

// Validate every input before replacing the previous generated directory.
for (const filename of publicFiles) {
  const source = join(root, filename);
  if (realpathSync(source) !== source || !lstatSync(source).isFile()) {
    throw new Error(`Expected a regular Hosting source file at ${filename}.`);
  }
}

const existing = lstatSync(destination, { throwIfNoEntry: false });
if (existing && (!existing.isDirectory() || realpathSync(destination) !== destination)) {
  throw new Error(`Refusing to replace an unexpected path at ${destination}.`);
}
rmSync(destination, { recursive: true, force: true });

for (const filename of publicFiles) {
  const output = join(destination, filename);
  mkdirSync(dirname(output), { recursive: true });
  copyFileSync(join(root, filename), output);
}

// Add PWA metadata and registration to every published HTML page.
for (const filename of publicFiles.filter((name) => name.endsWith(".html"))) {
  const output = join(destination, filename);
  let html = readFileSync(output, "utf8");
  if (!html.includes('rel="manifest"')) {
    html = html.replace("</head>", '  <link rel="manifest" href="/manifest.webmanifest">\n  <meta name="theme-color" content="#008f4c">\n</head>');
  }
  if (!html.includes("/assets/js/pwa-register.js")) {
    html = html.replace("</body>", '  <script src="/assets/js/pwa-register.js"></script>\n</body>');
  }
  if (!html.includes("/assets/js/currency-display.js")) {
    html = html.replace("</body>", '  <script type="module" src="/assets/js/currency-display.js"></script>\n</body>');
  }
  writeFileSync(output, html);
}
console.log(`Prepared ${publicFiles.length} runtime files in ${publicDirectory}.`);
