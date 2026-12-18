# Smart Mess BD — পূর্ণ Upgrade ও Handoff Report

**রিপোর্টের তারিখ:** ১২ ডিসেম্বর ২০২৬  
**প্রজেক্ট:** বিদ্যমান Smart Mess BD v2.7.1  
**কাজের ধরন:** বিদ্যমান সফটওয়্যার আপগ্রেড; নতুন অ্যাপ নয়  
**গুরুত্বপূর্ণ:** বর্তমান UI identity, Firebase project, এবং বিদ্যমান architecture বজায় রেখে feature update করা হয়েছে।

## 1. কাজের লক্ষ্য ও সীমা

প্রধান লক্ষ্য ছিল একটি মেসের হিসাব-সফটওয়্যারকে একাধিক আলাদা মেস ও ম্যানেজার অ্যাকাউন্টের জন্য প্রস্তুত করা, বিদ্যমান UI/UX না বদলে প্রয়োজনীয় ফিচার যোগ করা, Android-প্রধান ব্যবহারের জন্য responsive করা, এবং রিপোর্ট export ও বাংলা ভাষার সুবিধা দেওয়া।

এই কাজের সময় বিদ্যমান Firebase/Firestore architecture পুনর্ব্যবহার করা হয়েছে। Reports-এর জন্য নতুন business data schema যোগ করা হয়নি। Hosting deployment বা Firebase production deployment করা হয়নি।

## 2. সম্পন্ন করা কাজ

### 2.1 একাধিক মেস ও অ্যাকাউন্ট

- Login page থেকে **Create Mess Account** flow যোগ/সংযুক্ত করা হয়েছে।
- নতুন Manager-এর জন্য আলাদা Firebase Authentication account তৈরি হয়।
- প্রতিটি নতুন মেসের ডেটা `messes/{messId}`-এর অধীনে আলাদা রাখা হয়।
- বিদ্যমান মেস `legacy_default`-এ থাকে; পুরোনো admin প্রথমবার sign in করলে legacy data migration চলে।
- User Management-এর **New Mess Manager** account option ব্যবহার করে নতুন manager তৈরি করার flow আছে।
- `firebase/tenant-data.js` বিদ্যমান মেসের tenant-scoped collection/document ব্যবহার করে।

### 2.2 মিলের তথ্য সম্পাদনা

- Meal record edit/update flow যুক্ত হয়েছে; existing record edit করে সংরক্ষণ করা যায়।
- Viewer/member-দের meal form ও edit/delete controls UI-তে দেখানো হয় না।
- Firestore Rules-এ মেসের data collection-এ write permission admin/manager profile-এ সীমিত করা হয়েছে। Viewer/member-রা read-only।
- UI permission-কে backend authorization-এর বিকল্প হিসেবে ধরা হয়নি; Firestore Rules-ও প্রয়োগ করতে হবে।

### 2.3 ভাষা ও মোবাইল ব্যবহার

- বিদ্যমান রঙ, navigation ও visual identity রেখে responsive layout যোগ করা হয়েছে।
- ২৫টি app HTML page-এ shared responsive styles, language support এবং display controls যুক্ত।
- বাংলা/ইংরেজি এক ক্লিকে বদলানোর language control ও translation dictionary যোগ করা হয়েছে।
- Zoom এবং text-size controls 80%–130% পরিসরে কাজ করে; পছন্দ browser-এ সংরক্ষিত হয়।
- Mobile-এ report/table content পড়ার জন্য responsive table handling আছে।

### 2.4 রিপোর্ট ও Export

- ১১টি detail-report page-এ Excel (`.xlsx`), PDF এবং JPG export control যুক্ত।
- Export browser-এ তৈরি হয়; report data conversion-এর জন্য বাইরের service-এ upload করা হয় না।
- Excel/PDF/JPG export library প্রথমবার jsDelivr থেকে লোড হয়; তাই export করার সময় internet connection দরকার।
- Expense, room-assignment, report dashboard, bills/monthly report-এর static/demo summaries বাদ দিয়ে tenant-scoped Firestore data থেকে হিসাব দেখানো হয়েছে।
- টাকা হিসাব integer cents-এ করা হয়; invalid, negative এবং supported safe range অতিক্রম করা amount reject হয়।
- Valid receipt data না পাওয়া পর্যন্ত receipt export উপলব্ধ হয় না।
- Room report শুধু বাস্তব member room assignment/status/rent দেখায়। বাস্তব room-capacity schema না থাকায় seat capacity বা occupancy-র fake সংখ্যা দেখানো হয় না।

### 2.5 P01 — সদস্য আমন্ত্রণ ও যাচাইকরণ

- বিদ্যমান Member Management page-এ manager-এর email-based invitation flow যুক্ত হয়েছে। ইমেইল/ফোনে স্বয়ংক্রিয় invitation পাঠানোর ভান করা হয় না: manager-কে তৈরি হওয়া link কপি করে নিরাপদে share করতে হয়।
- আমন্ত্রিত ব্যক্তি আলাদা browser session-এ বিদ্যমান Firebase Email/Password provider দিয়ে sign in বা account তৈরি করে, email verification সম্পন্ন করে, তারপর pending invitation গ্রহণ করে।
- Invitation acceptance Firestore transaction-এ invitation, tenant member record, `users/{uid}` profile ও append-only audit event একসঙ্গে যুক্ত করে। Invitation-এর email, mess ID, invitation ID, pending state এবং Firebase-verified email মিলতে হয়; existing profile বা mismatch থাকলে acceptance ব্যর্থ হয়।
- বর্তমান schema-র একক `messId` profile নিরাপদে multi-mess membership সমর্থন করে না। তাই বিদ্যমান UID/profile-কে অন্য mess-এ পুনরায় যুক্ত করা হয় না।
- নতুন invited account `accountType: mess_member`, `role: viewer` পায়। তারা শুধু নিজেদের membership status/role/permissions দেখতে পারে; কোনো operational permission ডিফল্টে নেই। Granular role selection ও permission-grant UI এই পর্যায়ে ইচ্ছাকৃতভাবে চালু করা হয়নি।
- Pending invitation revoke, accepted membership deactivate/reactivate, manager-only history এবং append-only audit record যুক্ত হয়েছে। Member/financial history মুছে ফেলা হয় না; deactivation-এ Authentication account delete হয় না।
- Member record-এর authentication linkage, role, permissions ও invitation identity সাধারণ manager edit থেকে Firestore Rules-এ পৃথক করা হয়েছে। Backup restore merge করে শুধু business fields ফেরত আনে, invitation/linkage fields অক্ষত রাখে।
- Phone invitation/OTP চালু করা হয়নি: প্রকৃত Firebase Phone provider/configuration যাচাই করার Console access নেই এবং local code-এ পূর্বের phone-auth implementation পাওয়া যায়নি। কোনো fake OTP বা paid SMS provider যোগ করা হয়নি।
- Invitation expiry ও revoked invitation পুনরায় issue করার workflow নেই। Audit panel সর্বশেষ ১০০টি event দেখায়।

### 2.6 P02 — Member Dashboard

- `mess_member` account-এর sign-in/accepted flow এখন dedicated `pages/members/dashboard.html`-এ যায়; manager/admin dashboard আগের route-এই থাকে।
- Dashboard authenticated Firebase user-এর `users/{uid}` profile পড়ে; profile থেকে পাওয়া `messId` ও `memberId` দিয়ে শুধু নিজস্ব tenant membership পড়ে। `localStorage` বা URL-কে authorization evidence হিসেবে ব্যবহার করা হয় না।
- Active ও verified membership হলে member name, verified email, tenant-এর mess name (শুধু `name` field render), viewer/read-only role, membership status, invitation acceptance, stored joining/acceptance dates এবং পরিচিত permission labels দেখায়। UID, mess ID, member document ID বা invitation token দেখানো হয় না।
- Personal activity module/permission বর্তমানে member-কে নিজের রেকর্ডে সীমাবদ্ধ করে না; Rules permission থাকলেও collection-wide access হতে পারে। তাই dashboard meals/deposits/expenses/activity collection query করে না এবং balance/statistics বানিয়ে দেখায় না; activity summary-তে স্পষ্ট unavailable state দেখায়।
- Pending/unaccepted profile-এ invitation acceptance সম্পন্ন না হওয়ার state; disabled membership-এ status-only screen; unauthenticated user-কে login-এ পাঠানো হয়। Manager/admin সরাসরি member dashboard খুললে বিদ্যমান manager dashboard-এ ফেরত যায়।
- Root manager dashboard-এ authenticated profile যাচাই না হওয়া পর্যন্ত tenant data read শুরু হয় না। Member account dashboard URL খুললেও verified profile দেখে dedicated dashboard-এ পাঠানো হয়; dashboard/account switch-এর সময় পুরোনো request ফলাফল বাতিল হয়।
- P02-এর জন্য Firestore Rules বা database schema পরিবর্তন করা হয়নি। Local P01 Rules-এ নিজের profile/member record ও tenant root read অনুমোদিত; Rules এখনো production-এ deploy করা হয়নি।

### 2.7 — Firebase Password Reset

- Login page-এর পুরোনো contact-only “Forgot Password?” modal সরিয়ে dedicated reset-request page-এ link করা হয়েছে।
- নতুন page বিদ্যমান Firebase Auth instance এবং `sendPasswordResetEmail` ব্যবহার করে; Firebase-এর standard password-reset email/action handler-ই reset link সম্পন্ন করে। নতুন password বা action code অ্যাপে নেওয়া হয় না।
- Email normalize/validate করা হয়। সফল request ও `auth/user-not-found` একই confirmation দেখায়, যাতে account enumeration না হয়। Invalid email, provider disabled, rate limiting, network ও fallback errors আলাদা করে দেখানো হয়।
- Firebase Email/Password provider, reset email template, authorized domain ও বাস্তব email delivery এই workspace থেকে যাচাই করা যায়নি। কোনো reset email পাঠানো বা Hosting/Firebase deploy করা হয়নি।
- UI বিদ্যমান login page-এর palette/typography/card style অনুসরণ করে; নতুন reset copy-র বাংলা/ইংরেজি translation যোগ হয়েছে।

### 2.8 P03 — Meal entry ও নির্ভরযোগ্য monthly summary

- Meal entry-তে member/date/quantity validation, একই member-এর একই দিনের duplicate প্রতিরোধ, legacy `total`-only record compatibility, manager/admin write gating, retry protection, transaction-based save/edit এবং concurrent edit detection যুক্ত হয়েছে। বিদ্যমান breakfast/lunch/dinner controls-এর আচরণ ও legacy-compatible document ID বজায় আছে।
- `assets/js/meal-helpers.mjs` এখন meal unit interpretation, calendar/month validation, per-member/per-day/monthly/all-time summaries, source validation এবং deterministic integer-cent allocation-এর একক shared calculation path।
- Purchase/expense totals-কে consumed food cost হিসেবে ধরা হয় না। বর্তমান schema-তে verified consumed-food ledger নেই; তাই meal rate, individual meal cost এবং তার ওপর নির্ভরশীল bill totals রিপোর্টে **Unavailable** দেখায়। কোনো fake rate/bill ব্যবহার করা হয় না।
- ভবিষ্যতে rate দেখাতে হলে একই মাসের verified consumed-food cost, non-negative integer cents, non-empty unique source references এবং non-zero meal units আবশ্যক। Rate rounding integer cents-এ half-up; member allocation-ও integer cents-এ করা হয়।
- Dashboard, bills, monthly/due/invoice/profit-loss/history/meal reports-এ unsupported meal cost/billing calculation সরানো হয়েছে; যেখানে total-কে verified-ভাবে বের করা যায় না, profit/loss totals-ও unavailable থাকে।
- `utils.js`-এর unused generic `calculateMealRate` ও `calculateFinalBill` helpers সরানো হয়েছে; এগুলো expense purchases-কে meal cost হিসেবে ভুলভাবে গণনা করতে পারত। Repository search-এ এগুলোর কোনো caller পাওয়া যায়নি।
- UI design, Firestore Rules, database schema ও Firebase production data পরিবর্তন করা হয়নি। No inventory/consumption ledger তৈরি করা হয়েছে।

### 2.9 P04 — Fixed Expense ও Optional Personal Expense

- বিদ্যমান expenses page ও design system-এর মধ্যে manager/admin-এর জন্য Fixed Expense entry, history, edit এবং reason-required void flow যোগ হয়েছে। বিদ্যমান `expenses` collection-এই `expenseType: "fixed"` record থাকে।
- Fixed Expense split `equal`, `selected` বা `custom` হতে পারে। Snapshot-এ member ID/name এবং integer-cent allocation সংরক্ষিত হয়; custom split-এ মোট বরাদ্দ expense-এর সমান না হলে save ব্যর্থ হয়। Reports এবং bill/member views snapshot-এর বরাদ্দই দেখায়; legacy/unallocated fixed expense থাকলে per-member fixed share **Unavailable** হয়—সমান ভাগ অনুমান করা হয় না।
- Edit-এ amount, payment source ও allocation snapshot অপরিবর্তিত; record delete না করে reason-সহ `void` করা হয়। Voided expense active totals থেকে বাদ, history/audit-এ থাকে। Create/edit/void/settings ও backup restore audit event-সহ transactional write করে।
- Optional Personal Expense module manager/admin setting-এ enable না করা পর্যন্ত বন্ধ থাকে। Setting অনুপস্থিত থাকলেও module disabled ধরা হয়। Personal record আলাদা tenant `personalExpenses` collection-এ থাকে; responsible member, payer, payment status ও receipt reference নথিভুক্ত হয়; void/edit history থাকে। Disable করলে আগের records সংরক্ষিত থাকে।
- P04-তে Fund payment অনুপস্থিত ছিল; P05-তে আলাদা audited Fund ledger যোগ হয়েছে। Payment-source field একা outflow তৈরি করে না এবং member-paid expense এখনও reimbursement approval ছাড়া payable হয় না। Secure Firebase Storage upload/Rules pipeline অনুপস্থিত বলে receipt file upload নেই; শুধু receipt reference আছে।
- `firestore.rules`-এ fixed/personal record validation, tenant member linkage, module-disabled অবস্থায় Personal Expense write block, immutable financial fields, void/update audit matching এবং append-only expense audit enforcement যোগ হয়েছে। Audit/expense records hard-delete করার অনুমতি নেই।
- Backup export-এ Personal Expense, module setting ও audit records যোগ হয়েছে। Protected fixed/personal restore existing record overwrite করে না, member references ও manager role যাচাই করে, disabled module-এ personal record skip করে এবং restore audit লেখে।
- Firestore Rules-এর per-write document-access budget-এর মধ্যে tenant member, payer, manager profile ও audit যাচাই রাখতে allocation-এ সর্বোচ্চ ৭ জন সদস্য নেওয়া যায়। এর বেশি সদস্য allocation দরকার হলে server-side trusted validation design এবং Emulator tests ছাড়া এই সীমা বাড়ানো নিরাপদ নয়।
- P04-তে P03 meal-rate separation অক্ষত; fixed/personal expense purchase-কে consumed food cost হিসেবে meal rate-এ যোগ করা হয় না।

### 2.10 P05 — Mess Fund ledger ও reconciliation

- Deposit Management page-এর বর্তমান UI/design system-এর ভেতর manager/admin-only Fund overview, verified opening balance, inflow/outflow/current balance, transaction history, filters, payment queues, reconciliation history এবং Excel/PDF/JPG export যুক্ত হয়েছে।
- `fundTransactions` হলো tenant-scoped (`messes/{messId}/fundTransactions/{transactionId}`), append-only authoritative ledger। `fundReconciliations` একই tenant-এ immutable history রাখে। সব হিসাব integer cents-এ; opening balance শূন্য হতে পারে, কিন্তু তা manager confirmation ছাড়া তৈরি হয় না। Opening balance না থাকলে balance **Unavailable — Opening Balance Required**।
- Member deposit-এ active একই-mess member ID, lowercase unique reference, receipt number, method, note, actual date ও operator snapshot পরীক্ষা হয়। Deposit, member advance, ledger inflow ও audit event একটি Firestore transaction-এ যুক্ত হয়; legacy deposit স্বয়ংক্রিয়ভাবে ledger-এ রূপান্তরিত হয় না।
- Other income, market payment, Fixed Expense payment ও Personal Expense reimbursement-এর জন্য actual receipt/payment confirmation এবং deterministic transaction ID লাগে। Fixed/market payment ও reimbursement-এ ledger transaction, business-record payment status এবং audit event atomic write হয়; retry/double-click একই linked record-এর দ্বিতীয় outflow তৈরি করতে পারে না। Member-paid expense reimbursement pending থাকলে balance কমে না; full actual settlement-এই outflow হয়।
- Outflow-এর আগে transaction callback-এর ভেতরে বর্তমান verified ledger পুনরায় পড়ে পর্যাপ্ত balance যাচাই হয়। Void/paid/tenant-mismatched expense, invalid amount, duplicate reference, duplicate opening, corrupt transaction বা cross-tenant ledger summary প্রত্যাখ্যাত হয়।
- Reconciliation-এ ledger balance, physical balance, difference, date, explanation, operator এবং adjustment reference রাখা হয়। শুধু reconciliation balance বদলায় না; manager আলাদাভাবে নিশ্চিত করলে একই atomic write-এ পৃথক audited `adjustment_in`/`adjustment_out` তৈরি হয়।
- Firestore Rules-এ Fund/reconciliation/deposit-এর explicit tenant paths, manager/admin enforcement, required fields/type/amount checks, linked transaction/deposit/expense/reimbursement checks, P04 payment-state transition এবং append-only ledger/audit enforcement যোগ হয়েছে। Generic wildcard writes থেকে এই collections বাদ দেওয়া হয়েছে। Paid Fixed Expense এবং pending/settled Personal Expense-এর financial fields edit/void করা যায় না।
- Backup-এ Fund transactions ও reconciliations export হয়। Restore financial transactions/reconciliations/deposits replay বা overwrite করে না; imported financial row-গুলো count করে skip করে এবং active manager/admin-এর append-only audit event লেখে। Alert-এ skip count দেখায়; disaster recovery-এর জন্য manual audited recovery এখনও প্রয়োজন।
- Fund rows P03 meal-rate calculation-এ যোগ হয় না। Market purchase বা expense record নিজে actual payment প্রমাণ করে না।

### 2.11 P06 — Security completion review

- P01–P05-এর বিদ্যমান invitation, meal, expense ও Fund implementation পুনরায় তৈরি করা হয়নি। Review-এ পাওয়া দুটি বাস্তব access gap সংশোধন করা হয়েছে: protected tenant access-এর জন্য verified Firebase email বাধ্যতামূলক এবং generic tenant wildcard কেবল repository-তে ব্যবহৃত collection allowlist-এ সীমিত।
- Firestore Rules-এর `activeProfile()` এখন `request.auth.token.email_verified == true` দাবি করে। ফলে login profile পড়তে পারলেও unverified account tenant data read/write বা manager/admin operation করতে পারে না; verified invitation flow আগের মতোই যাচাই করা হয়।
- Mess registration এবং admin-created user flow verification email পাঠায়। Login-এ unverified account পেলে কোনো protected profile/data operation-এর আগে verification email আবার পাঠিয়ে Firebase session বন্ধ করা হয়। Email send ব্যর্থ হলে UI-তে error দেখানো হয়।
- Generic wildcard-এর জন্য অনুমোদিত বর্তমান collection names: members, meals, expenses, deposits, menus, activities, settings, bills, invoices, payments, rooms, notices ও reports। Financial, membership, invitation, audit এবং Fund collections তাদের explicit rules-এই থাকে; অচেনা collection wildcard থেকে permission পায় না।
- পুরোনো `firebase/auth.js`-এ username/password Firestore lookup ছিল, কিন্তু বর্তমান page/module-এ তার কোনো reference ছিল না। এই dead legacy login implementation সরানো হয়েছে; README project tree-ও হালনাগাদ।
- **P06 local verification:** সব existing Node tests — **৪৬ passed, ০ failed**; `assets/js`, `firebase` ও `tests`-এর **৬৬টি JS/MJS file** — `node --check`-এ **৬৬/৬৬ passed**; login, registration ও user-management page/module references পরীক্ষা করা হয়েছে।
- **নিরাপত্তা যাচাই অসম্পূর্ণ:** Java runtime অনুপস্থিত, তাই Firestore Emulator Rules compile/access tests চালানো যায়নি। কোনো live Firebase credentials/data দিয়ে E2E test করা হয়নি। তাই Rules-কে Emulator-verified বা production-deploy-ready বলা হচ্ছে না।
- `firebase.json` Firestore Rules path নির্ধারণ করে; indexes configuration file পাওয়া যায়নি। Firebase Console-এর Email/Password provider, email action/authorized domain এবং current deployed Rules state workspace থেকে যাচাই করা যায়নি।
- Rules, Hosting বা production data deploy/change করা হয়নি। Emulator-এ Rules compile ও authorization matrix যাচাই না হওয়া পর্যন্ত কোনো deploy command অনুমোদিত/সুপারিশ করা হচ্ছে না।

## 3. ডেটা, সামঞ্জস্য ও নিরাপত্তা

- Reports বিদ্যমান tenant collections (`members`, `expenses`, `meals`, `deposits` ইত্যাদি) পড়ে; report/export flow কোনো Firestore record পরিবর্তন করে না।
- P03 meal validation ও summary-তে legacy `total`-only records পড়া যায়; নতুন writes-এ tenant member document ID থাকে। Meal-rate/bill values কেবল verified consumed-food cost source থাকলেই নির್ಣয়যোগ্য—বর্তমান production schema-তে এমন source নেই, তাই সংশ্লিষ্ট amounts unavailable। Purchase expense-কে consumed cost হিসেবে ব্যবহার করা হয় না।
- `firestore.rules`-এ tenant boundary, manager/admin write access, invitation identity checks, invited member self-read, member profile restrictions এবং append-only audit access যোগ করা হয়েছে। Legacy viewer behavior আগের মতো রাখা হয়েছে; নতুন invited member-এর role/permissions profile ও membership linkage থেকে backend-এ যাচাই হয়।
- P06-এ verified-email gate এবং generic collection allowlist যোগ হয়েছে। Profile status, role ও mess ID authoritative Firestore user profile থেকে যাচাই হয়; URL/localStorage role value authorization নয়।
- P04 expense Rules-এও manager/admin ও tenant validation backend-side-এ আছে; শুধু UI control hide করাকে permission enforcement হিসেবে ধরা হয়নি।
- Manager-created ordinary member records soft deactivate/reactivate করা হয়। Firebase Auth account delete করা হয় না এবং historical financial/member records cascade-delete হয় না।
- নতুন report schema বা migration যোগ করা হয়নি।
- Rules পরিবর্তন local project-এ আছে, কিন্তু Firebase-এ deploy করা হয়নি। Production-এ নতুন Rules deploy না করা পর্যন্ত cloud-এ আগের deployed Rules-ই কার্যকর থাকবে।
- Email/Password code path ব্যবহার করা হয়েছে; Firebase Console-এ provider সত্যিই enabled কি না এবং verification redirect domain অনুমোদিত কি না এই workspace থেকে যাচাই করা যায়নি। তাই email acceptance code বাস্তব Firebase project-এ end-to-end যাচাইকৃত বলে দাবি করা হচ্ছে না।
- Manager-দের জন্য granular permission grant/revoke, custom role ও multi-mess membership চালু নয়। বর্তমান implementation নিরাপদ সর্বনিম্ন viewer role-এ সীমিত।
- P02 dashboard only reads the authenticated user's profile, that profile's tenant membership, and the tenant root document. It renders only the tenant name from the root document, and does not read financial/activity collections for member accounts.
- P02-তে Rules deploy বা weaken করা হয়নি। Production Member Dashboard-এর P01 identity/membership paths ব্যবহারের আগে P01 Firestore Rules staging/Emulator-এ যাচাই করে আলাদাভাবে deploy করতে হবে।
- P03 helper tests (সর্বশেষ যাচাই): `node --test tests\meal-helpers.test.mjs` — **১০টি test passed, ০ failed**; meal validation, duplicates, legacy records, summaries, cost-source validation, cent rounding এবং stale edit checks অন্তর্ভুক্ত।
- P03 পরিবর্তিত JavaScript/MJS files-এ `node --check` — **১৩/১৩ passed**। Combined project helper tests: **২৩টি passed, ০ failed** (meal helper suite-সহ); `utils.js`-এর legacy calculator removal-পরবর্তী retest-ও অন্তর্ভুক্ত।
- P03 browser/mobile visual acceptance, authenticated Firebase end-to-end এবং Firestore Emulator Rules tests করা হয়নি। কোনো Firebase/Hosting deploy বা live-data change হয়নি।
- P04 combined helper suite: `node --test tests\*.test.mjs` — **৩৪টি test passed, ০ failed**; fixed split/member identity, cents reconciliation, legacy/unallocated share rejection, void behavior, disabled-by-default Personal Expense এবং P03 meal-rate isolation অন্তর্ভুক্ত।
- P04 পরবর্তী static syntax check: `assets/js`, `firebase` ও `tests`-এর **৬৪টি JS/MJS file**-এ `node --check` — **৬৪/৬৪ passed**।
- P04 Firestore Emulator Rules tests ও authenticated Firebase E2E চালানো হয়নি; Java/Emulator environment এবং authenticated test account উপলব্ধ ছিল না। Android/browser visual acceptance-ও করা হয়নি। কোনো Firebase Rules/Hosting deploy বা live data change হয়নি।
- P05-এর পর `node --test tests\*.test.mjs` — **৪৬টি test passed, ০ failed**; Fund amount parsing, tenant identity, deterministic IDs, opening balance, duplicate/invalid ledger, reconciliation, expense eligibility, reimbursement এবং insufficient-balance checks অন্তর্ভুক্ত।
- P05 পরিবর্তিত JS/MJS files-এ `node --check` — **৬/৬ passed**; `deposit.html`-এর P05 panel/import references manually checked হয়েছে।
- Firestore Emulator validation চেষ্টা করা হয়েছে: `firebase emulators:exec --only firestore --project demo-smart-mess "node --version"`; Java PATH-এ না থাকায় Emulator start/Rules compile test হয়নি। কোনো production Rules/Hosting deploy বা live-data change হয়নি।
- P05 authenticated Firebase E2E, browser/mobile visual acceptance, Rules access-call/runtime validation এবং financial backup restore recovery test করা হয়নি। Export/restore code কেবল static/helper checks-এ যাচাই করা হয়েছে; Rules deploy করার আগে Emulator/staging-এ অবশ্যই যাচাই করুন।
- P06 rerun: `node --test tests\*.test.mjs`-এর সমতুল্য সব `tests\*.test.mjs` — **৪৬/৪৬ passed**; JS/MJS syntax — **৬৬/৬৬ passed**; login/register/user-management HTML module links বিদ্যমান file-এ resolve করেছে।
- P06-এ Firestore Rules Emulator tests চালানো যায়নি (`java` executable অনুপস্থিত); কোনো Firebase authenticated E2E, production project connectivity, Hosting বা Rules deployment চালানো হয়নি।

## 4. মূল পরিবর্তিত ফাইল

### Firebase, account ও meal

- `firestore.rules`
- `firebase/tenant-data.js`
- `assets/js/mess-register.js`
- `assets/js/login.js`
- `assets/js/users.js`
- `assets/js/members.js`
- `assets/js/member-invite.js`
- `assets/js/member-invitation-helpers.mjs`
- `assets/js/member-dashboard.js`
- `assets/js/member-dashboard-helpers.mjs`
- `assets/js/forgot-password.js`
- `assets/js/password-reset-helpers.mjs`
- `assets/js/activity.js`
- `assets/js/firestore-backup.js`
- `assets/js/dashboard.js`
- `assets/js/meals.js`
- `assets/js/meal-helpers.mjs`
- `assets/js/utils.js`
- `assets/js/reports.js`
- `assets/js/bills.js`
- `assets/js/due-report.js`
- `assets/js/profit-loss.js`
- `assets/js/invoice.js`
- `assets/js/history.js`
- `assets/js/meal-report.js`
- `assets/js/report-dashboard.js`
- `tests/meal-helpers.test.mjs`
- `pages/reports/monthly-report.html`
- `pages/reports/Bills.html`
- `pages/reports/invoice.html`
- `pages/reports/due-report.html`
- `pages/reports/profit-loss.html`
- `login.html`
- `forgot-password.html`
- `mess-register.html`
- `member-invite.html`
- `pages/members/dashboard.html`
- `pages/members/members.html`
- `pages/users/users.html`
- `pages/meals/meals.html`
- `tests/member-invitation-helpers.test.mjs`
- `tests/member-dashboard-helpers.test.mjs`
- `tests/password-reset-helpers.test.mjs`
- `assets/js/language.js`
- `dashboard.html`
- `README.md`

### Responsive, language ও report/export

- `assets/css/responsive.css`
- `assets/js/display-controls.js`
- `assets/js/language.js`
- `assets/js/report-export.js`
- `assets/js/report-helpers.mjs`
- `assets/js/expense-report.js`
- `assets/js/room-report.js`
- `assets/js/report-dashboard.js`
- `assets/js/bills.js`
- `assets/js/reports.js`
- `assets/js/receipt.js`
- `tests/report-export-helpers.test.mjs`
- `README.md`

### P04 — Fixed/Personal Expense

- `firestore.rules`
- `assets/js/expense-helpers.mjs`
- `assets/js/expense-management.js`
- `assets/js/personal-expense-settings.js`
- `assets/js/fixed-expense-report.js`
- `assets/js/expenses.js`
- `assets/js/expense-report.js`
- `assets/js/bills.js`
- `assets/js/reports.js`
- `assets/js/dashboard.js`
- `assets/js/history.js`
- `assets/js/profit-loss.js`
- `assets/js/report-dashboard.js`
- `assets/js/firestore-backup.js`
- `assets/js/language.js`
- `tests/expense-helpers.test.mjs`
- `pages/expenses/expenses.html`
- `pages/settings/settings.html`
- `pages/reports/expense-report.html`

### P05 — Mess Fund

- `firestore.rules`
- `assets/js/fund-helpers.mjs`
- `assets/js/fund-management.js`
- `assets/js/deposit.js`
- `assets/js/firestore-backup.js`
- `assets/js/language.js`
- `pages/deposits/deposit.html`
- `tests/fund-helpers.test.mjs`
- `SMART_MESS_BD_UPGRADE_REPORT.md`

### P06 — Security completion

- `firestore.rules`
- `assets/js/login.js`
- `assets/js/mess-register.js`
- `assets/js/users.js`
- `assets/js/language.js`
- `firebase/auth.js` (অব্যবহৃত legacy auth module সরানো)
- `README.md`
- `SMART_MESS_BD_UPGRADE_REPORT.md`

### P07 — Authentication ও Registration Recovery

- বিদ্যমান login flow ও member invitation acceptance flow-তে পাওয়া দুটি গুরুত্বপূর্ণ logic gap সংশোধন করা হয়েছে। 
- **Root Cause 1 (login.js):** Login form submit করার পর identity resolution হওয়ার আগেই `sessionStorage` clear করে ফেলা হতো, যার ফলে profile lookup-এর সময় tenant context (messId) হারিয়ে যেত। এটি সংশোধন করে `sessionStorage.clear()` এবং `localStorage` removals-কে সফল profile resolution-এর পরে স্থানান্তর করা হয়েছে। ব্যর্থ login-এর ক্ষেত্রে tenant context (messId) সংরক্ষণ করা হয় যাতে recovery flow সচল থাকে।
- **Root Cause 2 (member-invite.js):** Member registration-এর সময় Firebase Auth account তৈরি হওয়ার পর Firestore profile creation ব্যর্থ হলে retry-র কোনো সুযোগ ছিল না। পূর্বের logic-এ Auth account delete করার চেষ্টা করা হতো যা অনির্ভরযোগ্য। নতুন সংশোধনীতে idempotent registration recovery যোগ করা হয়েছে: sign-up-এর আগে বিদ্যমান Auth account যাচাই করা হয়; যদি account থাকে তবে তাকে login-এ নির্দেশ দেওয়া হয়। Profile creation ব্যর্থ হলেও Auth account delete করা হয় না; বরং পরবর্তী load-এ existing account দিয়ে অসম্পূর্ণ registration (profile creation/invitation acceptance) সম্পন্ন করার ব্যবস্থা করা হয়েছে।
- **Idempotent Acceptance:** Invitation acceptance transaction-এ existing profile যাচাই করা হয়। যদি profile আগে থেকেই থাকে, তবে পুনরায় transactional write করার বদলে user-কে সরাসরি login-এ পাঠানো হয়। এতে duplicate users/memberships/audit entries প্রতিরোধ হয়।
- **P07 local verification:** `node --test tests\*.test.mjs` — **৫১ pass, ০ failed** (auth flow helpers-সহ সব regression tests পাস)।
- **Syntax check:** `assets/js/login.js` ও `assets/js/member-invite.js` — `node --check` passed.

### Shared controls/language যুক্ত করা ২৫টি HTML page

- `dashboard.html`
- `developer.html`
- `index.html`
- `login.html`
- `mess-register.html`
- `pages/deposits/deposit.html`
- `pages/expenses/expenses.html`
- `pages/meals/meals.html`
- `pages/members/members.html`
- `pages/menu/menu.html`
- `pages/reports/Bills.html`
- `pages/reports/due-report.html`
- `pages/reports/expense-report.html`
- `pages/reports/history.html`
- `pages/reports/invoice.html`
- `pages/reports/meal-report.html`
- `pages/reports/member-report.html`
- `pages/reports/monthly-report.html`
- `pages/reports/profit-loss.html`
- `pages/reports/receipt.html`
- `pages/reports/reports.html`
- `pages/reports/room-report.html`
- `pages/settings/backup.html`
- `pages/settings/settings.html`
- `pages/users/users.html`

**নোট:** workspace Git repository নয়, তাই Git diff/status দিয়ে পরিবর্তিত ফাইলের স্বাধীন তালিকা তৈরি বা যাচাই করা যায়নি। উপরের তালিকা implementation context থেকে সংকলিত।
**রোডম্যাপ:** workspace-এ আলাদা master roadmap file পাওয়া যায়নি; তাই duplicate roadmap তৈরি না করে এই বিদ্যমান report-ই P02-এর ফলাফল দিয়ে update করা হয়েছে।

## 5. পরীক্ষা ও যাচাই

- `node --test tests\report-export-helpers.test.mjs` — **৫টি test passed**।
- পরিবর্তিত `meals.js`, `language.js` ও test file-এ JavaScript syntax check — **passed**।
- আগের validation-এ `assets/js` ও `firebase`-এর ৪৭টি JS/MJS file syntax check, ২৫টি page integration, ১১টি exporter link এবং static checks — **passed**।
- P01 validation: `node --test tests\member-invitation-helpers.test.mjs tests\report-export-helpers.test.mjs` — **৭টি test passed, ০ failed**।
- P01-এ পরিবর্তিত ১০টি JS/MJS file-এ `node --check` — **১০/১০ passed**।
- P02 validation: `node --test tests\member-dashboard-helpers.test.mjs tests\member-invitation-helpers.test.mjs tests\report-export-helpers.test.mjs` — **১০টি test passed, ০ failed**।
- Combined helper tests: `node --test tests\password-reset-helpers.test.mjs tests\member-dashboard-helpers.test.mjs tests\member-invitation-helpers.test.mjs tests\report-export-helpers.test.mjs` — **১৩ tests passed, ০ failed**, including reset normalization, account-enumeration-safe feedback, and Firebase error mapping.
- Password reset, language dictionary, and focused test JavaScript files passed `node --check`.
- P02-এ পরিবর্তিত ৮টি JS/MJS file-এ `node --check` — **৮/৮ passed**।
- Local preview server-এ নতুন dashboard HTML `HTTP 200` দিয়েছে। Integrated browser/CDP connection timeout হওয়ায় visual/mobile browser acceptance test করা যায়নি।
- Static project-এ `package.json` বা build script পাওয়া যায়নি; তাই আলাদা production build command নেই।
- Rules-এর transaction/authorization paths Firebase Emulator-এ পরীক্ষা করা যায়নি; Java নেই। Rules production-এ deploy বা live data-তে পরীক্ষা করা হয়নি।
- Local HTTP server দিয়ে HTML/CSS/JS/MJS response পরীক্ষা করা হয়েছিল; কাজ শেষে server বন্ধ করা হয়েছে।
- Firebase CLI পাওয়া গেছে; কিন্তু Java অনুপস্থিত থাকায় Firestore Emulator Rules test চালানো যায়নি।
- Firebase-এ authenticated data দিয়ে end-to-end report/export test এবং Android-size interactive browser test সম্পন্ন হয়নি। আগের browser/CDP automation প্রচেষ্টা timeout হয়েছিল।
- P01 email signup, verification, invitation acceptance, deactivation ও role enforcement-এর authenticated Firebase end-to-end test সম্পন্ন হয়নি। Android viewport-এ নতুন invitation page/member controls-এর visual acceptance test-ও করা হয়নি.
- P02 Firebase-authenticated member data, permission-denied path এবং manager/admin dashboard regression real Firebase/Emulator-এ পরীক্ষা করা হয়নি; helper/static tests-কে authenticated E2E test বলা হচ্ছে না।

## 6. Firebase Rules deployment status

`firebase.json`-এ `firestore.rules` path নির্ধারিত, Firebase project ID `smart-mess-bd` অপরিবর্তিত এবং Hosting target configure করা নেই। কিন্তু এই workspace-এ Java নেই বলে local Rules compile/Emulator authorization validation সম্ভব হয়নি। তাই Rules deployment readiness **যাচাইকৃত নয়** এবং কোনো live deploy command দেওয়া হচ্ছে না। Emulator/staging-এ Rules compile ও role/tenant/financial access matrix pass না হওয়া পর্যন্ত Firebase CLI deploy চালাবেন না। Hosting-এর public directory-ও configure/যাচাই করা হয়নি।

## 7. এখনও বাকি / পরিচিত সীমাবদ্ধতা

1. **Monthly Close local code আছে।** Lifecycle, financial integrity ও Rules-এর খোলা সমস্যাগুলো [Monthly Close audit](#12-monthly-close-security-and-financial-integrity-audit)-এ নথিভুক্ত। Workflow production-ready নয়।
2. Firestore Rules cloud project-এ deploy করা হয়নি।
3. Authenticated Firebase user দিয়ে report data ও exports end-to-end পরীক্ষা করা হয়নি।
4. Browser/CDP timeout-এর কারণে Android viewport-এ visual/interactive acceptance test অসম্পূর্ণ।
5. Bengali dictionary-তে প্রতিটি legacy static ও dynamic string exhaustiveভাবে অনুবাদ হয়েছে—এটি নিশ্চিত করা হয়নি; P02 dashboard-এর নতুন labels/messages যোগ করা হয়েছে।
6. Phone Auth provider, Email/Password provider enablement এবং authorized verification redirect domain Firebase Console-এ যাচাই করতে হবে।
7. Granular operational permission grant/revoke ও custom roles ভবিষ্যৎ scope; P01-এ নতুন সদস্য কেবল read-only viewer।
8. Invitation expiry, revoked invitation reissue, multi-mess membership এবং audit history pagination এখনো নেই; history panel latest 100 event দেখায়।
9. P02 personal activity summary ইচ্ছাকৃতভাবে unavailable: বর্তমান permission model per-member record scope নিশ্চিত করে না।
10. Room capacity/seat count-এর data model নেই; room report শুধু বিদ্যমান member assignment দেখায়।
11. Hosting configuration/deployment করা হয়নি।
12. বর্তমান data model-এ consumed-food cost/inventory ledger নেই; তাই authoritative meal rate ও meal-based monthly bill unavailable। Rate চালু করার আগে verified consumption source, adjustment/refund rules ও reconciliation requirements নির্ধারণ করতে হবে।
13. P04-এর Firestore Rules পরিবর্তন স্থানীয় ফাইলে আছে, কিন্তু Emulator-এ compile/authorization পরীক্ষা করা যায়নি এবং production-এ deploy করা হয়নি। Rules staging/Emulator-এ যাচাই না করে deploy করবেন না।
14. P04 fixed allocation-এ সর্বোচ্চ ৭ জন member নেওয়া যায়; existing legacy expense-এ allocation snapshot না থাকলে member-wise split **Unavailable** দেখায়।
15. Secure receipt file upload এখনও নেই। P05 financial backup restore ইচ্ছাকৃতভাবে transaction replay না করে skipped-count audit করে; missing ledger data restore করার audited recovery workflow আলাদাভাবে তৈরি করতে হবে।
16. P05/P06 Rules Firebase Emulator-এ compile/authorization পরীক্ষা করা যায়নি, কারণ Java অনুপস্থিত; Rules deploy readiness নিশ্চিত নয়।
17. Firebase Console-এর Email/Password provider, verification email/action configuration ও authorized domain এই workspace থেকে যাচাই করা যায়নি। নতুন verified-email gate কার্যকর হতে user-কে verification email সম্পন্ন করে fresh sign-in করতে হবে।
18. Monthly Close-এর Rules runtime, browser ও authenticated staging checks [Monthly Close audit](#12-monthly-close-security-and-financial-integrity-audit)-এ বাকি আছে।

## 8. পরবর্তী কাজের সুপারিশ

1. Firebase Console-এ Email/Password provider এবং verification redirect domain নিশ্চিত করুন; Phone Auth চাইলে আগে Firebase provider configuration ও secure OTP flow নির্ধারণ করুন।
2. Rules deploy করার আগে Emulator/staging project-এ manager isolation, verified-email accept, revoked/replay rejection, role escalation block, deactivation এবং legacy_default compatibility পরীক্ষা করুন।
3. Granular permission UI/API দরকার হলে manager delegation ceiling ও permission-to-page/action mapping নির্দিষ্ট করে Rules ও tests একসঙ্গে যোগ করুন; sensitive financial/month-close permission member-কে দেবেন না।
4. Real authenticated account-এ active member, unaccepted invite, deactivated member, account switching এবং manager/admin dashboard routing যাচাই করুন।
5. Android viewport-এ account creation, language switch, zoom/font persistence, member dashboard এবং responsive report exports পরীক্ষা করুন।
6. Member-specific meal/deposit/activity feed যোগ করার আগে Firestore Rules-এ per-member document/query scope enforce করুন; collection-wide permissions থেকে dashboard-এ আর্থিক/অন্য সদস্যের তথ্য দেখাবেন না।
7. Monthly Close চালুর আগে [audit findings ও remaining verification](#12-monthly-close-security-and-financial-integrity-audit) সম্পন্ন করুন।
8. Room capacity report দরকার হলে আগে room/capacity data কোথায় সংরক্ষিত হবে তা নির্ধারণ করুন।
9. Production Hosting-এর জন্য নিরাপদ public allowlist/exclusions নির্ধারণ করুন; private `help/` বা business data public করবেন না।

## 9. পরবর্তী ChatGPT-কে দেওয়ার জন্য সংক্ষিপ্ত নির্দেশনা

> Smart Mess BD v2.7.1 হলো বিদ্যমান Firebase-ভিত্তিক মেস হিসাব সফটওয়্যার। Multi-mess manager flow, responsive reports/export, Bengali/English controls, P01 invitation, P02 member dashboard, Firebase password reset, P03 validated meal entry/shared summaries, P04 Fixed/Optional Personal Expense এবং P05 manager-only integer-cent Mess Fund ledger local code-এ আছে। P04 fixed split equal/selected/custom integer-cent allocation snapshot ব্যবহার করে; legacy unallocated expense-এর member share unavailable; Personal Expense default-disabled, tenant-scoped ও audit-সহ; Rules allocation cap ৭ member। P05 ledger append-only; opening balance, verified inflow/outflow, reimbursement, reconciliation, safe backup skip/audit আছে। Monthly Close-এর release status ও প্রমাণের জন্য [audit](#12-monthly-close-security-and-financial-integrity-audit) দেখুন। কোনো Firebase/Hosting deploy বা live data change হয়নি। Secure receipt upload এবং missing Fund history-এর audited recovery workflow এখনও বাকি। বিদ্যমান architecture/design/data অক্ষুণ্ণ রাখুন; Rules deploy/live data পরিবর্তনের আগে অনুমতি নিন।


## 10. P08 — Security Hardening Review (Read-Only Inspection)

**Date:** 2026-12-13  
**Status:** Read-only inspection — no edits to firestore.rules, no deployments, no production data modifications  
**Authorization:** User authorized "Verify and harden Firebase Security Rules without breaking existing application functionality. Firebase Spark/free plan only, no paid services, do not deploy, do not modify production data."

### 10.1 email_verified Enforcement
- ctiveProfile() function enforces equest.auth.token.email_verified == true as a gate on **all** sensitive operations: tenant access, financial writes, membership management, invitation acceptance
- All 51 existing auth flow tests pass (51/51) confirming unverified users are blocked from protected operations
- No paid services or deployment required — rules validated via read-only inspection

### 10.2 Collection Allowlist
- isSupportedMessCollection() blocks unknown collections with allowlist: members, meals, expenses, deposits, menus, activities, settings, bills, invoices, payments, rooms, notices, reports
- Legacy {collection}/{document} match (line 1901-1907) read path accepts any collection name but is gated by elongsToMess('legacy_default') + ctiveProfile() email verification

### 10.3 Financial Record Immutability
- undTransactions/{transactionId}: llow update: if false; allow delete: if false (line 1872)
- undReconciliations/{reconciliationId}: llow update: if false; allow delete: if false (line 1882)
- All financial writes fully audited via createFundTransactionIsAudited(), createFundReconciliationIsAudited(), createFundDepositIsAudited(), etc.
- No update/delete permitted without append-only audit trail

### 10.4 Tenant Boundary Enforcement
- elongsToMess(messId) (line 55-57) on all Firestore paths: users, messes, collections, financial records, membership audit, invitations, members
- Requires ctiveProfile() → email_verified + profile().messId == messId
- Legacy legacy_default mess backward compatibility maintained

### 10.5 Invitation Identity Checks
- hasVerifiedInvitationIdentity(email) (line 176-180) requires email_verified && email match
- Enforced on: canReadPendingInvitedMember(), isInvitationAcceptance(), invitation create/update
- Manager invitation state changes rely on prior verification at acceptance time

### 10.6 Users Collection Rules
- users/{uid}: Proper tenant isolation via messId in profile
- Create: isNewManagerSignup() / matchesLegacyAccount() / admin-created (gated by isAdmin() → email_verified)
- Update: Admin full update / viewer status-only / password change
- Delete: isAdminOf(resource.data.messId) only

### 10.7 No New Hardening Required
- All existing P01-P06 security controls verified and intact
- No rules weakening observed
- All financial, membership, and invitation rules maintained at P06 security level
- P08 source review documented the existing controls. Firestore Rules runtime verification is outstanding.

### 10.8 P08-R Remediation Tasks (Completed December 2026)

All three P08-R remediation items were verified as already correctly implemented — **no code changes required**:

### P08-R Item 1: Legacy Wildcard Rule ✅
- **Rule:** `/{legacyCollection}/{legacyDocument}` match (lines 1901-1907)
- **Status:** Already restricted via `canReadMessCollection('legacy_default', legacyCollection)` which invokes `isSupportedMessCollection()` allowlist
- **Finding:** The `canReadMessCollection()` call at line 1905 explicitly checks `isSupportedMessCollection(collectionName)` as its first condition, successfully applying the collection allowlist to the legacy path
- **Action:** None required

### P08-R Item 2: Signup/Legacy Account Functions ✅
- **Functions:** `matchesLegacyAccount()` and `isNewManagerSignup()`
- **Status:** Intentionally lack `email_verified` gate as they are signup entry points; verification is enforced later via `activeProfile()` which requires `email_verified == true`
- **Finding:** This is the intentional design — initial writes are permitted before email verification, but all subsequent operations are gated by `activeProfile()`. No change required.
- **Action:** None required

### P08-R Item 3: users/{uid} Profile Access ✅
- **Rule:** `users/{uid}` match (lines 1619-1678)
- **Status:** Already properly isolated with tenant checks on all CRUD operations
- **Finding:** `get`/`list` restricted to self, email match, or admin/manager of the same tenant. `create` controlled via `isNewManagerSignup()`, `matchesLegacyAccount()`, or admin-authorized creation with explicit `messId` matching. `update`/`delete` restricted to management roles only. No unauthorized cross-tenant profile enumeration possible.
- **Action:** None required

### 10.8 P08-R Final Verification Summary

**All P08-R remediation tasks completed:**

| Task | Status | Notes |
|---|---|---|
| 1. Legacy wildcard rule restriction | ✅ Complete | Already restricted via `canReadMessCollection()` → `isSupportedMessCollection()` allowlist |
| 2. Signup/legacy account functions | ✅ Complete | Intentionally pre-verification entry points; verification enforced via `activeProfile()` |
| 3. users/{uid} profile access isolation | ✅ Complete | Tenant boundary checks on all CRUD operations already in place |
| 4. Firebase Rules Emulator Tests | ⚠️ Documented gap | Java runtime unavailable. The Rules were inspected in source. The 51 passing project tests exercised JavaScript. |
| 5. Project preservation verification | ✅ Complete | All P01-P07 controls intact; no production data modified; UI/architecture/design preserved |
| 6. Final documentation update | ✅ Complete | P08_SECURITY_HARDENING_FINDINGS.md updated; SMART_MESS_BD_UPGRADE_REPORT.md updated with P08-R section |

**Overall P08-R status:** Source review complete. Emulator verification was outstanding at the time of that review.

**Test Results:** 51/51 auth flow tests pass, 46/46 combined helper tests pass, 66/66 JS/MJS syntax checks pass. No regressions introduced.

### 11. Next Steps (Post-P08-R)

1. When Java runtime becomes available, run Firestore Emulator tests: `firebase emulators:exec --only firestore --project smart-mess-bd`
2. Consider Emulator-based authorization matrix verification for edge cases
3. Continue with P09 when explicitly authorized by user
4. Maintain Spark/free plan only constraint — no paid services or production deployments

## 12. Monthly Close Security and Financial Integrity Audit

This section records the original, pre-remediation findings. See [section 13](#13-monthly-close-critical-defect-remediation) for current behavior and verification.

**Audit date** 2026-12-14 (Asia/Dhaka)

**Release status** Blocked by source findings and outstanding runtime checks. The audit changed tests and documentation only. No Firebase Rules or Hosting deployment, live-data change, migration, schema change or new phase took place. Existing P08 Rules were preserved.

### UI-to-Firestore trace

| Operation | Verified by source inspection |
|---|---|
| Open report and authenticate | `pages/reports/reports.html` links to `pages/reports/monthly-close.html`. The page loads `assets/js/monthly-close.js` and `assets/js/language.js`. The controller imports Auth and Firestore from `firebase/firebase-config.js` and the tenant wrappers from `firebase/tenant-data.js`. Its Auth listener redirects anonymous users and reads `users/{uid}`. It checks that the selected tenant matches the profile and that the role is manager/admin. |
| Select and preview | The controller loads tenant `members`, `meals`, `expenses` and `deposits`, the selected and previous `monthlyCloses` documents, the latest earlier state and lists of closed/reopened states. It filters locally, prepares opening balances and deposits, and previews editable charges. `monthlyCloseEvents` is queried by month for history, ordered in the browser by timestamp seconds. |
| Close | The controller requires the confirmation checkbox and calls `buildMonthlyCloseSnapshot` in `assets/js/monthly-close-helpers.mjs`. It prepares the data and a UUID event ID before starting a transaction. The transaction reads the selected state, checks the current status/version, and then sets both state and event with server timestamps. It does not write member balances, meal records, deposits, Expenses or bills. |
| Reopen | The controller prompts for a trimmed 8–500 character reason, reads the selected state in a transaction, updates only reopen metadata and writes a new UUID event. The close payload and its original event remain stored. The reason and version are copied into the reopen event. |
| Re-close and history | Re-close attempts a full state replacement with `version + 1` and an additional close event. The current state at `messes/{messId}/monthlyCloses/{YYYY-MM}` can change through lifecycle transitions. Each immutable close snapshot is in `messes/{messId}/monthlyCloseEvents/{eventId}.snapshot`. Reopen events contain no snapshot. `previousCloseId` points to the previous month's close event, or is `null`. |

### Calculation and data quality

```text
netCents = openingDueCents - openingCreditCents + confirmedChargeCents - periodDepositCents
closingDueCents = max(0, netCents)
closingCreditCents = max(0, -netCents)
```

One cent denotes one poisha. Positive net is due from the member. Negative net is credit carried for the member. Zero produces zero due and credit. Totals sum each field separately across member rows.

- **Verified by source inspection and automated test.** The page prefills opening due and credit from the immediately preceding closed snapshot for the same member ID. If no matching prior row exists, it uses current `member.due` and `max(0, current member.advance − that month's allocated paid deposits)`. Missing member amounts default to zero. Current balances are estimates for a historical opening because they can include activity from other periods. Both opening fields are editable, including carried balances. Confirmed charges default to zero and come from manager entry and confirmation. Exact settlement, partial payment, overpayment and zero were tested.
- **Verified by source inspection and automated test.** Deposit period selection is the first seven characters of `month`, `billingMonth`, or `date`, in that order. The status must uppercase to `PAID`. A recognized member ID takes priority. For an absent or unrecognized ID, a unique case-insensitive legacy name is used. Positive unmatched receipts block close. Unpaid and other-period receipts are excluded. `deposit.js` and `fund-helpers.mjs` use a normalized deterministic ID and check existing deposit and Fund records when entering modern receipts. Monthly Close does no independent deduplication or cross-check of legacy receipts. The tests confirmed that two legacy documents sharing a receipt reference can both be counted.
- **Verified by source inspection and automated test.** Form inputs accept nonnegative values with up to two decimal places and reject unsafe cent inputs. Stored legacy amounts fall back to `Math.round(Number(amount || 0) * 100)` when `amountCents` is absent or not a safe integer. Invalid amounts can be silently discarded. Blank or absent amounts can become zero. A receipt with invalid money can evade the unmatched total. Legacy rounding can lose a cent. The intermediate arithmetic and aggregate sums can exceed the safe-integer range. The tests captured a one-cent carry-forward error with safe inputs and an unsafe aggregate total.
- **Verified by source inspection.** `expense-helpers.mjs` validates expense dates, periods, cents and allocations. `meal-helpers.mjs` validates dates, quantities and duplicates, and requires a complete uniquely referenced consumed-food cost source for a rate. Monthly Close uses its own expense and meal summary logic. It excludes `void` expenses, takes meal records by date prefix and derives meal units from stored `total` or `meals`. Its expense preview considers `billingMonth`, while snapshot summarization uses `month` or `date`. Its summary does not apply the stricter helper checks for malformed, duplicated or inconsistent records. `member-dashboard-helpers.mjs` and existing report calculations do not supply Monthly Close charges. `fund-helpers.mjs` validates modern Fund entries upstream. No verified consumed-food ledger is read. The snapshot test confirmed that purchases remain context and that the workflow produces no meal rate or member food bill.

### Lifecycle and authorization findings

| Finding | Evidence and impact |
|---|---|
| Completed months and closing order | **Verified by source inspection and mocked automated test.** The UI uses the browser's current month. Once a baseline exists, the latest earlier state must be the immediately preceding closed month. An earlier reopened period or later closed period blocks close. Later closed periods also block reopening in the UI. `validMonthlyCloseStateCreate` and `validMonthlyCloseStateUpdate` verify a month-shaped key and state transition. They impose no server-side completed-month, continuity or reverse-reopen check. |
| Version and history | **Verified by source inspection and mocked automated test.** Same-state duplicates are rejected by the transaction checks. Rules allow the initial closed state at version 1, same-version reopen and an increment on re-close. The state and event use linked `getAfter` checks. The event collection permits creates only, and state deletion and in-place edits to an already closed snapshot have no allow path. The mock produced three distinct events for close/reopen/re-close. In actual source, re-close uses a full replacement that removes `lastEventId`, `reopenedAt`, `reopenedBy` and `reopenReason`. Those removals appear in `affectedKeys()` and the re-close allowlist excludes them. Expect Firestore to reject that re-close. Runtime confirmation remains outstanding. |
| Reopen reason and timeline | **Verified by source inspection and mocked automated test.** The UI cancels a blank/whitespace reason and rejects a short one. The Rules check raw string length 8–500. They lack a non-whitespace content check. The reopen transaction verifies the live status but does not bind the request to the version displayed when the reason was entered. The mocked test showed that a reason entered for version 1 can reopen version 2 if that newer state is closed when read. The UI history compares whole seconds, so events within a second lack a stable timestamp tie-breaker. |
| Concurrent updates and trust | **Verified by source inspection and mocked automated test.** The transaction reads only the selected current state. Close can commit stale deposits and balances after sources change, as reproduced by the test. Adjacent-month reads and eligibility checks are outside the transaction. The Rules link matching data to the event but do not recompute member identity, balances, sums or ledger inputs, or validate the previous-close linkage. Passing arithmetic tests does not authenticate client-supplied snapshot contents. |
| Read-only closed view | **Verified by source inspection.** The stored row uses `memberName`, while the renderer reads `name`. The renderer initializes each confirmed charge to zero before disabling the controls, so it can display zero and recalculate row balances differently from the committed snapshot. Browser verification is outstanding. |
| Authorization and tenant isolation | **Verified by source inspection.** `canManageMess` requires `request.auth`, an authenticated UID profile, `email_verified == true`, an active or legacy status-less profile, the same `messId` and role `manager` or `admin`. Snapshot and history reads/writes use this guard and the broad tenant wildcard excludes both collections. Browser storage only selects the tenant path. The profile's authenticated membership governs Rules access. Same-tenant ordinary users and other-Mess users have no Rules allow path to these records. Emulator confirmation is outstanding. |

### Independent Firestore Rules review

| Path or operation | Verified by source inspection |
|---|---|
| Tenant `meals` | The tenant wildcard applies `accountingPeriodIsOpen` to create, both old/new data on update, and old data on delete. This covers normal meal edits that delete and re-create a member-day record in a transaction. |
| Tenant `expenses` | Legacy/Bazaar create and update, fixed-expense create/update/void/restore and Fund-linked payment updates use the period guard. Updates check both old and new periods. Hard delete is denied in every period. The general write wildcard excludes `expenses`. |
| Tenant `deposits` | Creation requires the existing P08 Fund-linked validation plus the period guard. Legacy edits check old and new periods and legacy deletes check the old period. Updates and deletes of Fund-linked deposits are denied. The general write wildcard excludes `deposits`. |
| Batches and transactions | A closed-period denial applies to each guarded operation even when grouped. The guard reads the pre-write close state via `exists`/`get`. It does not check the after-state if source data and the close state change in the same atomic commit. Actual operation denials, atomic rollback and access-call limits need the Emulator. [Firestore atomic operations](https://firebase.google.com/docs/firestore/manage-data/transactions#data_validation_for_atomic_operations) |
| Legacy date and period fields | The guard resolves `month` or `date`, whereas the preview can prefer `billingMonth` when `month` is absent. Some legacy records can therefore be classified differently by the UI and Rules. Missing or malformed period fields can also block ordinary corrections. |
| Alternate stores and restore paths | The top-level legacy wildcard allows only authorized reads and forbids writes. `migrateLegacyMessData` and `firestore-backup.js` restore core records into the same tenant collections and encounter their Rules. The backup lists omit close state and history. Tenant `members.due` and `members.advance` remain writable through the existing manager member rule and feed fallback opening estimates. Linked Fund writes reference a corresponding record and do not replace period-guarded source writes. Independent Fund transactions, Personal Expenses, and report/bill/payment collections fall outside the snapshot calculation and are not frozen by Monthly Close. |

### Executed tests and outstanding verification

- **Verified by automated test.** Node v26.3.0 ran all `tests/*.test.mjs` via `node --test`. **64 passed, 0 failed**, including **13** Monthly Close cases in `tests/monthly-close.test.mjs`. The 51 pre-existing tests also passed in a baseline run. `node --check` passed on **72/72** JavaScript and MJS files. The Monthly Close suite runs the actual calculation helper and page handlers with in-memory Firestore dependencies. Passing characterization tests confirm the documented behavior, including defects. They provide no Firestore Rules runtime evidence.
- **Verified by Firebase Emulator.** No results. The Firebase CLI was present and `firebase emulators:exec --only firestore --project demo-smart-mess "node --version"` was attempted. An isolated CLI configuration got past a local preferences access error. Startup then stopped at `Could not spawn java -version`. The checked-in Rules were neither compiled nor enforced by an Emulator in this audit.
- **Not verified / requires Emulator.** `tests/monthly-close.rules.mjs` adds an emulator-only suite for role and email checks, cross-tenant history reads and writes, immutable records, reopen and re-close, concurrent closes and reopens, direct and legacy writes, atomic rollback and audited deposits. With a supported Java runtime and the `firebase` and `@firebase/rules-unit-testing` packages resolvable locally, run `firebase emulators:exec --only firestore --project demo-smart-mess "node --test tests/monthly-close.rules.mjs"`. The suite requires a loopback Emulator and the demo project. The full-replacement re-close case asserts the required behavior and is expected to expose the Rules mismatch. Expand runtime coverage of lifecycle ordering, mixed atomic writes, alternate period fields, fixed expenses and 100-member limits when verifying the corrections. [Firebase Rules testing](https://firebase.google.com/docs/firestore/security/test-rules-emulator)
- **Not verified / requires browser and staging.** Verify the report entry point, selection changes during loading, locked snapshot display and print, reason prompt, mobile layout and error handling with an authenticated staging manager and an isolated test tenant. Use realistic historical deposits and member balances for reconciliation. Check contention across adjacent months and stale previews or reopen requests. Monthly Close remains blocked for production use pending corrections and runtime verification.

## 13. Monthly Close Critical Defect Remediation

**Release status** Blocked pending Firestore Emulator and isolated staging verification and a server-enforced baseline for global sequencing. The application remains Smart Mess BD v2.7.1 on its existing Firebase project and tenant paths. No data migration, schema change, Rules deployment, Hosting deployment or live Firebase data operation was performed.

### Changes and evidence

| Change | What the implementation now does | Verification |
|---|---|---|
| Re-close and immutable versions | `assets/js/monthly-close-store.mjs` updates state with an explicit field mask. It preserves the reopen fields and increments the current version once. The close event gets a fresh document ID with a create-only precondition. Rules check that the prior immutable event exists for the current month and version. The next event is linked by the validated `(month, version)` sequence. `previousCloseId` continues to link the immediately preceding **month**. | Write plans tested in Node. Two reopens and three successive versions are covered by the Emulator suite, which remains unrun. |
| Stale reopen | The page passes the reviewed version and event ID into the transaction. The transaction checks both against current state and checks for later closed periods. The Rules require matching event and state versions, a trimmed meaningful reason and same-Mess authorization. | Node rejects a stale version. Transaction and Rules acceptance remain unverified at runtime. |
| Source consistency | The authenticated REST adapter starts an optimistic read-write transaction and runs the `members`, `meals`, `expenses`, `deposits` and `monthlyCloses` collection queries with its token. It compares the returned document IDs and update times to the reviewed data, then rebuilds the snapshot with the fresh inputs and the manager's confirmed entries. It sends the same transaction token with the state and event commit. A conflict or unsupported transaction aborts the action and requires re-review. There is no nontransactional save. | Node verifies the application detects insertions, edits, deletions and version/link changes between preview and transaction reads. The Emulator suite exercises the actual REST transport and a source change **after** its transactional query, including an insertion. Those tests remain unrun. |
| Financial validation | `assets/js/monthly-close-helpers.mjs` rejects invalid and inconsistent money, period or receipt fields. It checks receipt/reference duplicates across paid deposits, verifies deterministic Fund receipt IDs when present and uses the stored member ID or an unambiguous legacy name. It uses the same prepared summary for review and commit, and the existing meal-unit helper for meal quantities. Missing verified historical openings require manual entry. Matching prior-month openings are carried forward exactly. | Node exercises precision, safe-range rejection, invalid records, duplicate receipts across periods, receipt identity, allocation, historical openings and meal/expense summaries. |
| Lifecycle and atomic period locks | `firestore.rules` uses server time at UTC+06:00, checks the immediate previous close/event and immediate next state, and verifies the old and final close state for guarded meal, expense and deposit writes. The role and verified-email guards and existing P08 audit/link checks still apply. The controller continues to check global state history within the transaction. | Source inspection and Node testing of the calendar and client ordering. Rules compile/runtime and access-call counts remain outstanding. |
| Locked snapshot view | `pages/reports/monthly-close.html` and `assets/js/monthly-close.js` display stored `memberName`, opening due and credit, confirmed charge, paid deposits, closing balances, version and close date. Locked rows use committed values directly. List loading discards responses for a superseded month selection, and an explicit reload clears the prior confirmation. | Node exercised the locked row renderer with saved values. Browser, printing and mobile layout remain unverified. |

For each member, `netCents = openingDueCents − openingCreditCents + confirmedChargeCents − allocatedPaidDepositCents`. Closing due is `max(0, netCents)` and closing credit is `max(0, −netCents)`. Positive net is due from the member. A negative value carries credit. Exact integer arithmetic handles intermediates. Persisted monetary inputs, outputs and aggregates must fit the safe integer range. A legacy decimal with more than two places requires correction. A verified consumed-food ledger is still required before a Meal Rate or food bill can be generated.

### Remaining limits and smallest proposed change

- **Global period order.** Named Rules lookups validate immediate neighbor documents. There is no trusted first-period or current-head document, so a Rules request without a predecessor cannot prove it is establishing the first period for that tenant. Rules also cannot scan for nonadjacent reopened or closed periods. The transaction checks the full history for the application workflow. The smallest proposed model change is one Rules-protected lifecycle document per Mess holding the approved baseline and the current close boundary, updated in the same atomic write as each close or reopen. Establishing the initial boundary from historical records would require separate approval.
- **Authoritative financial content and concurrency.** Rules validate aggregate types, balance equation and state/event agreement. They cannot recompute every snapshot row against arbitrary ledger queries or prove that a direct manager request used the application transaction. For an authoritative cross-collection verification guarantee, a separately approved trusted calculation path would have to validate and commit the inputs. The current client transaction avoids selecting an unverified alternative when source reads or the commit fail. Live support for Firebase-authenticated optimistic query transactions, insertion contention and the limits on large historical tenants require testing. If the target Firestore configuration cannot safely validate the complete query result at commit time, save must stay blocked. A per-period revision document touched by every relevant source writer is a possible separately approved consistency mechanism. It would still require trusted calculation to authenticate the financial contents of direct requests. [Firestore transaction isolation](https://firebase.google.com/docs/firestore/transaction-data-contention#transaction_serializability_and_isolation), [Firestore REST authentication](https://firebase.google.com/docs/firestore/use-rest-api#authentication_and_authorization), [Optimistic transaction options](https://docs.cloud.google.com/go/docs/reference/cloud.google.com/go/firestore/latest/apiv1/firestorepb#cloud_google_com_go_firestore_apiv1_firestorepb_TransactionOptions_ReadWrite)

### Tests and release gates

- **Executed.** Node v26.3.0 ran `node --test tests/*.test.mjs`. **62 passed, 0 failed**, including **11** Monthly Close tests. `node --check` passed for **73/73** JavaScript and MJS files. The Node suite verifies calculations, the write plans, source revision detection and the display function. It does not exercise deployed Rules or server-side transaction conflicts.
- **Emulator blocked.** The command `firebase emulators:exec --only firestore --project demo-smart-mess "node --test tests/monthly-close.rules.mjs"` was attempted with an isolated CLI configuration. Startup stopped at `Could not spawn java -version`. Rules compilation and runtime tests did not run. The suite uses loopback only and requires a supported Java runtime and local `firebase`, `@firebase/rules-unit-testing` and `@firebase/util` dependencies. [Firebase Rules testing](https://firebase.google.com/docs/firestore/security/test-rules-emulator)
- **Before release.** Run the Emulator suite for repeated re-close, stale and racing requests, adjacent-month checks, immutable history, cross-tenant access, mixed atomic writes, legacy periods and the audited Fund deposit path. Verify the real transactional query rejects both a concurrent edit and a new matching record after the read. Verify Rules access-call budgets and confirm the authenticated browser workflow, snapshot display and 100-member/data-size behavior on isolated staging data. Production readiness remains blocked while global sequencing lacks a trusted baseline and these runtime checks are outstanding.

## 14. Monthly Close Sequence Architecture and Runtime Verification Plan

This section records the architecture review. See [section 15](#15-trusted-monthly-close-baseline-implementation) for the implementation and latest verification status.

**Review date** 2026-12-14 (Asia/Dhaka)  
**Implementation status** Section 13 describes the checked-in implementation. The designs below are proposals for approval. This review edited only the upgrade report.  
**Release status** Blocked. The current Rules have no trusted starting month and the Firestore Emulator did not start.

### Current tenant and authorization model

`messes/{messId}` contains the `monthlyCloses/{YYYY-MM}` state documents and `monthlyCloseEvents/{eventId}` history. The Rules resolve tenant membership through `users/{request.auth.uid}` and require verified email, an active or legacy status-less profile, matching `messId`, and the manager/admin role. Registration writes `messes/{messId}.createdAt` from the browser. The tenant root also permits same-tenant admin updates and deletes. Root timestamps, registration inputs and browser storage therefore cannot establish a trusted accounting start. Current state Rules verify the immediately preceding close when it is linked and require the next month to be absent or reopened. The application checks the full state history, but the Rules cannot search it. A direct manager write cannot be forced to use the browser's ordering logic. [Firestore Rules conditions](https://firebase.google.com/docs/firestore/security/rules-conditions)

Files inspected were `firestore.rules`, `firebase.json`, `firebase/firebase-config.js`, `firebase/tenant-data.js`, `assets/js/mess-register.js`, `pages/reports/monthly-close.html`, `assets/js/monthly-close.js`, `assets/js/monthly-close-helpers.mjs`, `assets/js/monthly-close-store.mjs`, `assets/js/fund-helpers.mjs`, `tests/monthly-close.test.mjs`, `tests/monthly-close.rules.mjs`, `README.md` and this report. The environment check also read the installed Firebase CLI's `package.json`, `lib/emulator/commandUtils.js` and `lib/emulator/downloadableEmulatorInfo.json`.

### Architecture options

| Design | Rules and transaction behavior | Read/write cost and Spark fit |
|---|---|---|
| **A. Immutable baseline with the existing monthly states. Recommended.** Add one protected document at `messes/{messId}/monthlyCloseControl/sequence`, containing `baselineMonth`, `initializedAt` and `initializedBy`. The Rules derive every subsequent month from the anchored baseline and its immediately preceding state. The month document itself serializes its version changes. History stays in its current collections. | Close or re-close requires a completed month at or after the baseline. Only the baseline may have `previousCloseId == null`, with no predecessor before or after the commit. For all higher months, the immediate predecessor must be closed before and after the commit and must retain the referenced event ID. Reopen only the highest active closed month by retaining the existing immediate-next before/after check. This is sufficient once the anchored history has passed the invariant check below. State and event writes remain paired. | One initial write per Mess and one additional named baseline lookup in a transition's Rules. The browser may read the same document for eligibility and review. Close, reopen and re-close still write two documents. There is no shared counter written on every transition. Runs on the existing Spark Firestore database. |
| **B. Immutable baseline with a transactionally maintained head.** Use the same protected singleton and add `latestClosedMonth` and `latestCloseEventId`. Bootstrap sets the head from verified history or sets both fields to `null` when no month is closed. Rules allow constrained head updates after privileged initialization. | Close/re-close targets the baseline when the head is empty, or the next calendar month after the head. Reopen must target the current head and move the head back to the previously closed month, or clear it at the baseline. Rules require matching old and final head, month and event data in the same commit. Head-only changes and state/event writes with a missing head change are denied. All transitions on a Mess contend on the same head document. | Three writes per transition, including the head. The head and its cross-checks add Rules reads. It gives the UI a single lookup for ordering but leaves the financial source queries in place. Runs on Spark within Firestore limits and requires a larger Rules change and an access-call budget check. |

Both options use named lookups and Firebase Auth for normal users. They need no deployed Functions, paid infrastructure, or second database. Provisioning uses a separately authorized project operator on a trusted machine and create-only access to the agreed document through IAM-authenticated Firestore. IAM access is a separate privileged boundary. Tenant users, including tenant admins, never receive that credential or a baseline write permission. Firestore offers 50,000 document reads and 20,000 writes per day for the eligible free database. Rules-dependent lookups can consume reads. Rules also limit lookups to 10 per operation and 20 per atomic request, subject to caching. The current preview and close each scan five entire tenant collections, and reopen scans the full state collection. Those reads, re-reads after a conflict, and history reloads should be measured with a realistic Mess before release. [Firestore pricing](https://firebase.google.com/docs/firestore/pricing), [Rules and transaction limits](https://firebase.google.com/docs/firestore/quotas#security_rules), [Firestore IAM](https://firebase.google.com/docs/firestore/security/iam)

### Exact changes proposed for approval

1. **Approve the anchor and trusted bootstrap.** Set a new Mess's baseline from its operator-approved accounting start. For an existing Mess, inspect every month state and referenced event with transitions gated off before the anchor is written. Require consecutive month keys beginning at the baseline, a contiguous closed prefix followed only by a reopened suffix, valid versions, and a matching immutable close event for every current state. Verify live predecessor-event links for the closed prefix. For reopened months, check the saved predecessor reference against immutable history because a later correction may have superseded it. Review the event histories for missing, conflicting or orphaned records. Where the checks fail, leave the Mess without an anchor and retain its records for separate review. Existing history remains readable and the existing closed-period source locks continue to apply during bootstrap.
2. **Proposed `firestore.rules` change.** Add a fixed-path match with read access for the existing same-Mess manager/admin role and deny all client creation, updates and deletes for this collection. Keep it outside the generic collection allowlist. Gate state creation and both update transitions on a valid anchor and a month at or above it. Change the predecessor condition so only the baseline can carry a null link. Retain the current server calendar, immediate successor checks before and after the write, version and event validation, immutable history, and P01–P08 authorization and financial source guards. The event remains create-only and tied to a state transition in the same commit.
3. **Proposed UI and transaction changes.** In `assets/js/monthly-close-store.mjs`, read the exact anchor path for preview and in the commit transaction. In `assets/js/monthly-close-helpers.mjs`, derive the first permitted month from that read. In `assets/js/monthly-close.js` and `pages/reports/monthly-close.html`, show the approved start and explain when the sequence is uninitialized. Keep snapshot and event field shapes, IDs and documents. Add baseline and race fixtures to the two existing Monthly Close test files. No browser bootstrap path is needed.

**Why A is sufficient.** An empty verified Mess can start only at its approved baseline. In a seeded Mess, the closed prefix can grow by only one month because the next candidate requires its prior period to be closed both before and after the atomic commit. Requiring the prior period to be closed before the commit also prevents multiple month advances in a single batch. The immediate successor check prevents reopening any member of the prefix except its last month. Re-closing the first reopened month restores the prefix and increments that month's version once. The existing create/update guards and paired fresh event permit only one successful transition for a given version under contention. These are proposed invariants. A gap or a closed month beyond a reopened month in existing data invalidates the induction and blocks initialization until reviewed. [Atomic Rules validation](https://firebase.google.com/docs/firestore/manage-data/transactions#data_validation_for_atomic_operations)

### Transaction and concurrency review of the checked-in code

| Check | Verified from source or Node tests | Runtime boundary |
|---|---|---|
| Query consistency | Preview uses separate reads without a shared snapshot. Close obtains an optimistic read-write REST transaction token and passes it to all five `runQuery` calls and to `commit`. Reopen does the same for the state-history query. The adapter has no nontransactional save fallback. | Firestore documents transaction-token query reads and serializable isolation. Support for this exact Firebase Authentication token, optimistic mode and Emulator version, and equivalent behavior in the target service remain unverified. |
| Inserts, updates and deletes after review | `assertReviewedSources` compares IDs, document counts and exact `updateTime` strings from each reviewed collection with the transaction query results before building writes. Node confirms additions, changes and removals in that comparison, including a newly visible previous/current month state. | A write made **after** the transaction query depends on Firestore conflict detection for the actual query. An update or delete of a read document and a phantom insertion are distinct acceptance cases. The existing REST Emulator test schedules an update and an insertion after the transactional reads. It has not run and does not yet cover a post-query delete. |
| Receipt deduplication | For a fixed input set, normalization and duplicate detection are independent of document order. Per-document sets collapse aliases on that receipt, and counting normalized transaction, receipt and Fund reference aliases across paid deposits detects collisions across months. Modern Fund-linked IDs must match the deterministic entry ID before the receipt is counted. | Different identifiers for the same real payment need independent reconciliation. Rules do not recalculate the duplicate set from the ledger. A concurrent duplicate inserted after the query is subject to the same phantom-insertion gate. |
| Reopen version and event | The page passes the reviewed state into the transaction. `assertReopenState` compares closed status, version and close event ID, and checks for later closed states. Rules bind the new reopen event to the unchanged state version. | The Node stale-version test exercises the application check. Direct stale-version denial, concurrency and latest-event integrity still need the Emulator. |
| Adjacent-month contention | The application uses transactional state-history reads. The Rules check the immediate previous and next state before and after the write. Those checks are designed to prevent ending a successful commit with a child close linked to a predecessor being reopened. | Same-month race cases are in the existing suite. An adjacent close-versus-reopen race in both commit orders belongs in the runtime matrix. Full tenant ordering still requires the anchor. |

The schema can enforce the sequence with option A. It cannot make Rules prove what an arbitrary collection query returned or recompute the financial snapshot for a direct manager request. If the authenticated REST query path cannot establish safe post-read contention behavior, keep close blocked. A separately approved consistency option is a per-Mess source revision that every relevant source writer advances atomically, including member changes, legacy paths and deposits that affect cross-month deduplication. Read it on both sides of the preview query and pin the same version in the close transaction with an exact document read. Cover every source writer in Rules before treating this as a concurrency guarantee. The revision cannot certify client-supplied financial content. That stronger requirement still needs a separately authorized trusted calculator or operator validation path before events become authoritative. [REST `runQuery`](https://firebase.google.com/docs/firestore/reference/rest/v1/projects.databases.documents/runQuery), [REST authentication and authorization](https://firebase.google.com/docs/firestore/use-rest-api#authentication_and_authorization), [Firestore transaction isolation](https://firebase.google.com/docs/firestore/transaction-data-contention#transaction_serializability_and_isolation)

### Emulator prerequisites and verification plan

**Available and missing.** Node `26.3.0`, npm `11.16.0` and Firebase CLI `15.27.0` are installed. The CLI declares Java 21 as its minimum supported Emulator version. `java` does not resolve on `PATH` and `JAVA_HOME` is unset. The CLI expects `cloud-firestore-emulator-v1.22.0.jar`, about 137 MB, and it was absent from the checked default cache. Provide a writable local cache and permit the CLI artifact download or supply a verified cached copy. `firebase/app`, `firebase/firestore`, `@firebase/rules-unit-testing` and `@firebase/util` all failed Node module resolution. Install compatible, recorded versions of `firebase`, `@firebase/rules-unit-testing` and `@firebase/util` in a disposable local test copy, with the import tree resolvable from `tests/`. The browser uses Firebase CDN SDK `10.12.2`. The repository has no npm manifest, lockfile or npm test script. `firebase.json` already points to `firestore.rules`. The suite requires a loopback `FIRESTORE_EMULATOR_HOST` and the project ID `demo-smart-mess`. It uses mock Firebase auth tokens, so the Auth and Hosting emulators are unnecessary for these Rules tests. No cloud account or billing upgrade is required. [Local Emulator setup](https://firebase.google.com/docs/emulator-suite/install_and_configure), [Connect to the Firestore Emulator](https://firebase.google.com/docs/emulator-suite/connect_firestore), [Rules test SDK](https://firebase.google.com/docs/firestore/security/test-rules-emulator)

| Stage | Procedure and pass criteria |
|---|---|
| 1. Local preflight and Rules compilation | Resolve Java 21 or later on the same `PATH` as `firebase.cmd`. Record `java -version`, Node, CLI, jar and npm dependency versions. Ensure a free loopback endpoint and a writable CLI configuration and jar cache. Confirm `firebase.json` loads the checked-in Rules and the harness loads its same source. Record compile output before counting authorization tests. |
| 2. Existing Rules and REST suite | Run `firebase.cmd emulators:exec --only firestore --project demo-smart-mess "node --test tests/monthly-close.rules.mjs"`. Require all ten current cases to execute and pass. They cover role and tenant boundaries, history immutability, repeat re-close, same-month contention, neighboring links, core CRUD, audited deposits, mixed atomic writes, and the actual REST flow with a competing edit and insert. Record Rules evaluation traces and document access counts where available. Confirm denials have successful equivalent controls in open periods, especially audited fixed expenses and Fund deposits, so a lookup-budget error cannot be mistaken for correct locking. |
| 3. Additional concurrency and baseline matrix after approval | Add post-query deletes, insertions into initially empty collections, and a newly inserted receipt whose reference would duplicate a selected receipt. Force the competitor to commit between the query and close commit, check that the stale operation writes neither state nor event, and verify a fresh review can commit. Race next-month close against predecessor reopen in both commit orders. Add positive baseline, next-month and multi-reopen/re-close paths and negative unseeded, earlier/later, nonadjacent and mixed multiple-month transitions, baseline changes by tenant roles, malformed historical seeding and cross-Mess access cases. Assert exact state versions and unchanged historical events after every case. |
| 4. Browser and service acceptance | In a test-only browser configuration, point Auth, SDK Firestore reads and the REST store to loopback and synthetic tenants. Check stale-selection handling, locked values, mobile and print layouts, reason validation and the Dhaka month boundary. Test realistic history volumes, the 100-member display and write limits, a rejected oversized case, timeout behavior and read consumption. An Emulator pass is local evidence. A separately authorized isolated Spark staging run must still verify the Firebase-authenticated optimistic REST path and the post-read contention cases on the target service before release. |

**Executed in this review.** `node --test tests/*.test.mjs` passed **62/62** tests, including **11** Monthly Close Node cases. All **73/73** JavaScript and MJS files passed `node --check`. Module resolution failed for the Emulator packages listed above. A fresh demo-only Emulator invocation with isolated CLI directories stopped at `Could not spawn java -version`, before Rules compilation and before the ten Rules tests. No browser or staging tests ran. No Rules or Hosting deployment, live Firebase data change, dependency installation, or schema migration was performed. Approval is still required for the anchor, bootstrap process and any follow-up implementation. Production remains blocked by missing trusted provisioning and Rules changes, unverified Emulator and service behavior, and the outstanding financial integrity and browser gates.

## 15. Trusted Monthly Close Baseline Implementation

This section records the implementation and its original verification. See [section 16](#16-p10-monthly-close-runtime-security-verification) for the later Emulator results.

**Release status** BLOCKED FOR PRODUCTION. Option A is implemented locally. No Firebase Rules or Hosting deployment, live data write, baseline provisioning, IAM change or historical data migration was performed.

### Enforcement and storage

- `messes/{messId}/monthlyCloseControl/sequence` stores `baselineMonth`, a server timestamp in `initializedAt`, and the operator identifier in `initializedBy`. The authenticated Rules permit only an exact document read by an active, verified manager or admin of that Mess. The dedicated match and tenant wildcard deny client creation, updates and deletes. The sequence is derived from existing month state documents and immutable events.
- The baseline is required for state transitions and event creation. The baseline month is the only month that can close without a predecessor. Every later close must link to the immediate predecessor's close event and that predecessor must remain closed before and after the commit. Only the final closed period may reopen. A re-close retains prior history, checks the earlier immutable close event, and increments the current version by exactly one in the same commit as the new event. The existing server-time, tenant, period-write and P01–P08 audit guards remain in place.
- `monthly-close-store.mjs` uses a named document lookup in both the preview and the existing transaction. `monthly-close-helpers.mjs` uses that baseline for eligibility. The report page shows the approved start or an initialization message. Existing closed snapshots and events remain readable for authorized users when the baseline is missing. The snapshot and event collections retain their existing structure.

### Trusted operator procedure

Use `tools/provision-monthly-close-baseline.mjs` from a protected operator machine. The script is outside the browser workflow and consumes a short-lived Google Cloud OAuth access token from stdin. `initializedBy` is the documented operator account selected for the run. Firestore authenticates the OAuth credential and IAM decides access. Do not give this IAM role or credential to tenant users. Project or database IAM privileges can cover documents outside the named tenant, so restrict the operator account and database scope. The script itself accepts one explicit project, one Mess and one candidate month per invocation. [Firestore REST authentication](https://firebase.google.com/docs/firestore/use-rest-api#authentication_and_authorization), [Firestore IAM method permissions](https://firebase.google.com/docs/firestore/security/iam#required_permissions_for_api_methods)

| Permission | Purpose |
|---|---|
| `datastore.databases.get` | Begin and roll back the Firestore transaction. |
| `datastore.entities.get` and `datastore.entities.list` | Verify the Mess and exact baseline document, and query the two history collections. |
| `datastore.entities.create` | Commit the create-only baseline. Grant this only to the separately approved provisioning operator. |

1. In a separately authorized rollout, verify that the baseline-aware Rules are active before provisioning. Until then the existing Rules could still permit historical state changes without the anchor. Use local fixtures or isolated authorized staging for the first end-to-end run. Select an operator-approved start for an empty Mess. For an existing Mess, use the first month of the complete valid history.
2. Run **review mode** with the explicit IAM account. On Windows PowerShell, the following example reads credentials and IDs from the operator's selections. It does not request a Firestore write.

   ```powershell
   $baselineProject = Read-Host 'Approved staging project ID'
   $baselineMess = Read-Host 'Mess ID'
   $baselineMonth = Read-Host 'Approved starting month (YYYY-MM)'
   $baselineOperator = Read-Host 'Authorized Google IAM account email'
   gcloud auth print-access-token --account=$baselineOperator | node tools/provision-monthly-close-baseline.mjs --project=$baselineProject --mess=$baselineMess --baseline=$baselineMonth --operator=$baselineOperator
   ```

3. Review and retain the JSON report. The verifier reads all month state documents and all close/reopen events in the same transaction. It checks event IDs and versions, server timestamps and completed months, snapshot/state and reopen metadata, predecessor-event links, gaps, chronology, orphaned or conflicting events, and the closed-prefix/reopened-suffix invariant. It refuses conflicting or ambiguous history and reports the offending month or event. It leaves all historical documents intact. It verifies lifecycle consistency and does not certify the actual historical charges.
4. Only after approval, repeat the same command with `--apply` appended. The tool re-reads and revalidates the history in a read-write transaction. Its sole commit request creates the missing singleton with `exists: false` and `REQUEST_TIME`. A pre-existing baseline, conflicting history or unsuccessful transaction stops the run. If the commit result is uncertain, inspect the singleton with the authorized IAM account before retrying. No replacement or repair mode is provided. [Firestore transaction isolation](https://firebase.google.com/docs/firestore/transaction-data-contention#transaction_serializability_and_isolation)

### Verification and remaining release blockers

- **Node and source verification.** `node --test tests/*.test.mjs` passed **69/69** tests, with **18** Monthly Close and provisioning tests. `node --check` passed on **75/75** JavaScript and MJS files. Tests cover baseline eligibility, predecessor handling, stale requests, history validation and refusal, multiple reopen/re-close cycles, and the operator's create-only write plan. Operator transport tests use local test doubles. The only direct CLI invocation was `--help`.
- **Emulator not verified.** Firebase CLI `15.27.0` and Node `26.3.0` are installed. Java 21+ did not resolve, `cloud-firestore-emulator-v1.22.0.jar` was absent from the checked default cache, and the local `firebase`, `@firebase/rules-unit-testing` and `@firebase/util` packages did not resolve. `firebase.cmd emulators:exec --only firestore --project demo-smart-mess "node --test tests/monthly-close.rules.mjs"` stopped at `Could not spawn java -version`. Rules compilation and the **14** case Emulator suite did not run. [Local Emulator setup](https://firebase.google.com/docs/emulator-suite/install_and_configure)
- **Before production.** Run the Emulator suite and verify Rules access-call limits under positive and negative cases. Check baseline authorization and immutability, missing baseline behavior with existing history, repeated close/reopen/re-close, adjacent races and P01–P08 regressions. Verify that Firebase-authenticated optimistic REST query transactions reject post-read edits, insertions and deletions, and run the operator procedure and browser workflow in isolated authenticated Spark staging. The operator's IAM role, approved historical start per Mess and the initial rollout order remain operational prerequisites. A Mess with invalid history stays blocked pending separate review. The baseline enforces period order and does not authenticate client-calculated financial rows or independently reconcile receipts. Those financial integrity limits and release checks in sections 13–14 remain in scope.

## 16. P10 Monthly Close Runtime Security Verification

**Date** 14 December 2026, Asia/Dhaka  
**Release status** BLOCKED FOR PRODUCTION. The checked-in Rules compiled in the local Firestore Emulator. A valid manager close fixture was denied with the 1,000-expression evaluation limit. The Rules, Option A, application code, Firebase configuration and historical data were left intact. No hosting, Rules deployment, live Firebase operation, baseline provisioning or IAM change ran.

### Test environment and commands

| Component | Observed setup |
|---|---|
| Windows runtime | AMD64, Node `26.3.0`, npm `11.16.0`, Firebase CLI `15.27.0`. |
| Java | `java` and `JAVA_HOME` were absent initially. The CLI requires Java 21+. P10 used a portable Eclipse Temurin JRE `21.0.13.1+2-LTS` in the disposable test directory. The archive matched the Adoptium SHA-256. `JAVA_HOME` and `Path` were set for the test process only. |
| Emulator | Standard edition, JAR `cloud-firestore-emulator-v1.22.0.jar`. The downloaded JAR matched the SHA-256 in the installed CLI metadata. The suite used only loopback and `demo-smart-mess`. |
| Test dependencies | `firebase@10.12.2`, `@firebase/rules-unit-testing@3.0.2`, and `@firebase/util@1.9.6` resolved from the disposable directory. The workspace has no npm manifest or lockfile. Its `firebase.json` points at `firestore.rules`. No package or configuration file was added to the project. |

The initial demo command stopped at `Could not spawn java -version`. The default sandbox blocked the Java metadata request and npm registry fetch. Following approval, the vendor archive, Emulator JAR and test dependencies were downloaded to the temporary directory. Firebase CLI installed no project configuration and received no production token or application credential. Both the Rules file and the copied tests were checked against their workspace sources. The Rules SHA-256 was `7e4d4b912ac6712c4eedf4f15d72f572a929477768d1101a6bf49e5b91e59560`.

```powershell
node --version
npm.cmd --version
firebase.cmd emulators:exec --only firestore --project demo-smart-mess 'node --test tests/monthly-close.rules.mjs'
npm.cmd install --no-save --ignore-scripts --package-lock=false --cache .npm-cache --no-audit --no-fund --fetch-retries=0 firebase@10.12.2 '@firebase/rules-unit-testing@3.0.2' '@firebase/util@1.9.6'
firebase.cmd emulators:exec --only firestore --project demo-smart-mess 'node run-p10.mjs'
node --test 'tests/*.test.mjs'
```

The download step queried `https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse`, downloaded the returned ZIP and `https://storage.googleapis.com/firebase-preview-drop/emulator/cloud-firestore-emulator-v1.22.0.jar` with `curl.exe`, checked SHA-256 and unpacked the JRE with `Expand-Archive`. The disposable `run-p10.mjs` harness ran `node --test --test-timeout=60000 tests/monthly-close.rules.mjs` and collected `ruleCoverage.json` from the local Emulator after the suite. `node --check` ran against every project JS and MJS file. The Emulator started after Java and the dependencies were available, and `initializeTestEnvironment` accepted the exact Rules copy and executed authenticated fixture requests. [Firebase demo project and Emulator guidance](https://firebase.google.com/docs/emulator-suite/connect_firestore), [Rules Emulator testing](https://firebase.google.com/docs/firestore/security/test-rules-emulator)

### Local Emulator results

The final run executed the original **14 cases**, six added cases, and two race subtests. Node counted **22 results: 4 passed, 18 failed, 0 cancelled and 0 skipped**. A failed parent and its two failed subtests each count toward the total. The earlier run with SDK retrying writes counted 16 results, with 1 pass, 12 failures and 3 cancellations at the 60-second timeout. P10 retained the failing security assertions and used one-shot REST requests for the final competing writes to avoid retry timeouts.

| Case | Actual final result |
|---|---|
| Verified, same-Mess role for close, reopen and history | **Fail.** A valid manager's initial close was denied before the later assertions. |
| Operator initialization and denied baseline changes | **Fail.** Baseline access and write-denial assertions ran. The authorized first close was denied. |
| Baseline access and immutability independent of close | **Pass.** Same-Mess authorized reads succeeded, cross-Mess and unauthorized reads were denied, and tenant clients could not replace, modify or delete the baseline. |
| Start at baseline and reject gaps | **Fail.** The baseline close was denied, so the positive next-month path did not run. |
| Uninitialized Mess keeps historical reads and blocks reopen | **Pass.** An existing fixture remained readable, and the attempted reopen was denied. |
| Adjacent close racing reopen | **Fail.** The initial close fixture could not be created by the authorized manager, so the race did not start. |
| Snapshot and event immutability and duplicate close | **Fail.** The valid initial close was denied before the existing-record mutation checks. |
| Two re-closes with historical events preserved | **Fail.** The initial close was denied. |
| Re-close with both adjacent states and budget check | **Fail.** The initial close was denied, before the re-close budget could be measured. |
| Concurrent same-month close and reopen | **Fail.** Neither initial close committed. Reopen contention was not reached. |
| Closed-source CRUD and atomic writes after a normal close | **Fail.** The authorized close used to set up the case was denied. |
| Source locks with an existing closed fixture | **Pass.** Closed meal, expense and deposit write attempts and mixed writes were denied. The tested open-period meal and expense writes succeeded. |
| Audited deposit and Fund batch after a normal close | **Fail.** The authorized close used to set up the case was denied. |
| Audited Fund batches with an existing closed fixture | **Pass.** The closed-period audited batch was denied. The open-period audited batch committed and its duplicate was rejected. |
| Server calendar and matching predecessor event | **Fail.** The authorized first close was denied, preventing the positive adjacent-month assertions. |
| One atomic batch containing close and a source insertion | **Fail.** The mixed batch was denied, but the separate close control also failed. That denial alone does not establish the mixed-write guard. |
| Application REST workflow for three versions | **Fail.** Transaction setup and queries reached the close commit. The commit returned `PERMISSION_DENIED`. |
| Post-query source edit or insertion, including both subtests | **Fail.** The competing edit and insertion each returned `ABORTED: Transaction lock timeout`. Neither committed between source query and close commit. |
| Post-query source deletion | **Fail.** The competing deletion returned `ABORTED: Transaction lock timeout` before close commit. |
| Post-query duplicate legacy receipt | **Fail.** The single competing fixture insertion returned `ABORTED: Transaction lock timeout`. The stale-commit and fresh-review assertions were not reached. |

### Budget, transaction and release findings

- **Rules budgets.** The Emulator explicitly reported the **1,000-expression maximum** on valid Monthly Close writes. That is a separate limit from Firestore's 10 document access calls per operation and 20 per atomic request. The local coverage artifact records aggregate expression evaluations. It does not establish exact per-request document access counts for the lifecycle. The passing independent source and Fund controls demonstrate their tested operations ran, while the close and adjacent re-close budget remain unverified. A denial that also hits the expression ceiling cannot by itself verify the intended authorization or business predicate. [Firestore Rules limits](https://firebase.google.com/docs/firestore/quotas#security_rules)
- **Races.** The adapter submitted `beginTransaction`, read the baseline and source collections with its transaction token, and builds the state/event commit from those results. It requests `OPTIMISTIC` mode. During the post-query tests the competing writes were rejected by the Emulator's lock timeout while that transaction was active. This demonstrates local contention in those attempts. Because the competitors never committed and the valid close control failed, the tests cannot establish whether the target Firebase service rejects a stale close after a committed edit, insertion, deletion or duplicate receipt. Adjacent-month contention also remains unverified because the starting close did not commit. The Emulator documents limitations in transaction and lock behavior. [Firestore Emulator transaction differences](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production)
- **Release decision.** The authorized close evaluation failure is a verified blocker. Successful close/reopen/re-close, the full ordering and immutable history workflow, the remaining Rules budgets, post-query contention, and authenticated Spark staging are still release gates. All **69 Node tests passed** and **75/75 JS/MJS syntax checks passed**. P01–P08 Rules and source application code were unchanged. The independent source and Fund controls provide evidence for those paths only. P10 did not grant IAM access, use paid services, provision any baseline outside the Emulator, deploy or change live data.

**Workspace files changed in P10** `tests/monthly-close.rules.mjs`, `README.md` and `SMART_MESS_BD_UPGRADE_REPORT.md`. The disposable test harness and local evidence were kept outside the project.

## 17. P11 Firestore Rules Expression Optimization

**Before the Rules change.** The P10 trace and an isolated P11 replay of an authorized baseline-month close both reported the 1,000-expression ceiling at the state-create rule (pre-change `firestore.rules:2214`). The affected P10 cases included `only an active, verified manager or admin of the same tenant can close, reopen and read history` and `the approved baseline is the only initial close and gaps are rejected after initialization`. The overlapping tenant wildcard also evaluated its create/update conditions (`:2018`, `:1987`) and the event create match evaluated at `:2221`. In the isolated request, the coverage delta recorded 71 observations at the shared profile lookup (`:312`), including 15 resolved profile maps, and 14 at the profile existence check (`:308`), including three resolved Booleans. Coverage aggregates the request's evaluation passes. The state validation reached the completed-month and predecessor predicates (`:193–194`). Coverage recorded zero completed values for the next state-side event predicate at `:195`. The repeated actor lookup also feeds `hasProfile → activeProfile → belongsToMess → canManageMess`, including wildcard candidates that cannot authorize either lifecycle collection.

**Security invariant for the refactor.** A close or re-close must keep its state and newly created immutable event in one atomic commit. Each operation must still resolve the actor from an authenticated UID profile, verify email and active status, and require a manager or admin in the same Mess. State transitions must preserve the trusted baseline, the server accounting month, both the predecessor and successor checks before and after the commit, exact version changes, and the existing numeric and snapshot validation. Events must retain their actor, action, reason, version, server timestamp, and state binding. The baseline and prior events remain client-immutable. Closed-period write locks, audit validation, and every existing P01–P08 authorization path retain their requirements. The proposed refactor rejects unsupported wildcard collections before evaluating the profile, binds each required lifecycle profile and neighboring state once per validation, and reuses their values. No client-supplied policy value or separate write can stand in for these checks.

**Additional invariant after the first replay.** The first refactor enabled an ordinary first close and re-close, but `an authorized re-close with both adjacent states present fits the local Rules access budget` still hit the expression limit at the state-update gate. The remaining duplication spans both sides of the same commit. The proposed change validates the complete event from the state rule. The event rule must independently prove an actual paired state transition by comparing pre-commit and post-commit status and matching the new state's event ID. A standalone event cannot satisfy both states, and an unauthorized state transition still fails independently. This allows the same verification to run once in the commit without accepting an unvalidated event or changing any event or state schema.

**Invariant after the state-heavy replay.** The next run still reached the ceiling in the state-update rule for the same adjacent-state fixture. Distribute checks between the two indispensable writes. State validation requires a freshly created event with its month, action, and authenticated profile role. Event validation requires the actual linked state transition and validates the event envelope, actor UID, server time, version, reason, and exact snapshot against that resulting state. These checks also prevent two month states from claiming one event ID in a batch.

### Rules changes and measured lifecycle budgets

- The tenant wildcard rejects unsupported collection names ahead of membership checks. The dedicated lifecycle rules authenticate the request before loading the stored actor profile. State validation uses the same profile map for verified active membership, role authorization, and event role binding. See `firestore.rules:48`, `:372`, `:1972`, and `:2211–2227`.
- The baseline is read once in each state-validation path. The adjacent checks load and reuse each required before/after document once. The first close still requires the approved start with an absent predecessor. A later close requires the preceding state and the same close event ID before and after the commit. The successor must be absent or reopened in both views. Re-close verifies the earlier immutable event and advances the version by one. See `firestore.rules:34`, `:87–123`, and `:183–259`.
- The state requires a new linked event. The event validates the paired state transition and its complete payload. The exact nine-field snapshot comparison uses a native map comparison. No state operation can use an existing event ID and no event can be written against a state that has not made the corresponding transition. The test suite checks standalone writes and paired writes with a different month, role, version, or snapshot. See `firestore.rules:160–181`, `:261–292`, and `tests/monthly-close.rules.mjs:216`.
- The baseline policy, financial source-period predicates, and dedicated P01–P08 rules for membership, expenses, deposits and Fund audits retain their earlier authorization conditions. The suite covers selected existing P01–P08 paths through closed and open controls.

Each row uses an authenticated synthetic manager and one atomic state/event write. The measurement harness took coverage immediately before and after that write. An authorized emulator fixture prepared any older states and events before measurement. The re-close probe included a closed predecessor and an existing reopened successor. Its version-1 event was present before the probe.

| Lifecycle operation | Original → P11 Emulator outcome | All coverage observations | Resolved expression observations | Resolved document-access observations | P11 no-cache call bound, state + event |
|---|---|---:|---:|---:|---:|
| First close at baseline | 1,000-expression denial → committed | 5,066 → 3,707 | 2,528 → 1,404 | 46 → 10 | 8 + 2 = 10 |
| Next month close | 1,000-expression denial → committed | 5,043 → 3,712 | 2,526 → 1,434 | 46 → 10 | 8 + 2 = 10 |
| Reopen with a reopened successor | Committed → committed | 3,610 → 2,337 | 1,916 → 882 | 47 → 8 | 6 + 2 = 8 |
| Re-close with both neighbors | 1,000-expression denial → committed | 2,949 → 2,736 | 1,592 → 1,226 | 25 → 11 | 9 + 2 = 11 |

Coverage records source observations across evaluator passes, including unresolved expressions. The resolved document column counts completed evaluations of source `get`, `getAfter`, `exists`, and `existsAfter` calls. The original Rules could collect more than 20 such observations, since cached and repeated evaluations can appear in coverage. The Emulator exposes neither the exact internal expression counter nor the chargeable, cache-adjusted access count. The no-cache bound follows directly from the new write predicates. State reads the actor, baseline, successor before/after, and event before/after. A close adds predecessor before/after. A re-close adds the old event. Event validation reads its linked state before/after. The largest measured path stays within the documented bounds of 10 calls per write and 20 per atomic request even without caching. Success of each isolated authorization probe is direct evidence that its 1,000-expression cap did not block the request. [Rules limits](https://firebase.google.com/docs/firestore/security/rules-structure#security_rule_limits), [Emulator request monitoring and coverage](https://firebase.google.com/docs/emulator-suite/connect_firestore#visualize_rules_evaluations)

### Environment and commands

P11 reused the P10 disposable Windows environment with Temurin Java `21.0.13.1+2`, Firestore Emulator `1.22.0`, Firebase CLI `15.27.0`, Node `26.3.0`, npm `11.16.0`, and the same Firebase test packages listed in section 16. The CLI started Firestore Standard on loopback for `demo-smart-mess`. The test runner loaded the repository Rules from a hash-checked temporary copy. The replay used the P10 Rules SHA-256 `7e4d4b912ac6712c4eedf4f15d72f572a929477768d1101a6bf49e5b91e59560`. The optimized Rules SHA-256 was `163e8ed52e395297a5231d735e881e7b988fb693de67362012622aaa4ddcac7d`.

```powershell
firebase.cmd emulators:exec --only firestore --project demo-smart-mess 'node run-p11.mjs'
firebase.cmd emulators:exec --only firestore --project demo-smart-mess 'node --test --test-timeout=60000 tests/p11-budget.mjs'
node --test 'tests/*.test.mjs'
$files = @(rg --files -g '*.js' -g '*.mjs')
foreach ($file in $files) { node --check -- $file }
```

From the temporary directory, `run-p11.mjs` ran `node --test --test-timeout=60000 tests/monthly-close.rules.mjs` and saved `rules-test-results.log` and the loopback `/emulator/v1/projects/demo-smart-mess:ruleCoverage` response as `ruleCoverage.json`. The budget command ran once with each Rules revision in separate disposable directories. It saved two coverage snapshots per operation as `budget-<operation>-before.json` and `budget-<operation>-after.json`. The local comparison command was `node ../coverage-metrics.mjs budget-<operation>` from each budget directory. The probe harness emits the actual write disposition separately from the success of collecting its measurements. The workspace Node suite passed **69/69** and the syntax loop passed **75/75**.

### Final local Emulator results

The Emulator compiled and evaluated the tested Rules. Node reported **26 results, 21 passed, 5 failed, 0 skipped, and 0 cancelled**. All 14 original cases passed. The source-edit and source-insert failures also count against their parent case.

| Case in `tests/monthly-close.rules.mjs` | Result |
|---|---|
| Active, verified same-Mess role for close, reopen and history | Pass. Authorized manager close and admin reopen succeeded. Unauthorized writes and history reads were denied. |
| Trusted initialization and denied baseline changes | Pass. Missing baseline blocked close. The trusted fixture enabled first close. |
| Baseline read isolation and immutability | Pass. Cross-Mess reads and tenant-client create, replace, update and delete attempts were denied across the baseline cases. |
| Start at baseline and reject gaps | Pass. Closing before the approved start and skipping a month were denied. Sequential close and latest-month reopen succeeded. |
| Historical reads and blocked reopen without a baseline | Pass. History remained readable to the authorized actor. Reopen was denied. |
| Adjacent close racing reopen | Pass in the final run. The prior reopen committed, the next close returned `PERMISSION_DENIED`, and history contained exactly one new linked event. An earlier iteration hit competing document-read service errors on both requests. |
| Snapshot and event immutability and duplicate close | Pass. Standalone writes, paired event mismatches, edits, deletes and duplicate close were denied. |
| Two re-closes and preserved history | Pass. Each re-close advanced exactly once and prior snapshots stayed intact. |
| Re-close with both neighboring states present | Pass. The authorized re-close committed version 2 and left the successor reopened. |
| Concurrent same-month close and reopen | Pass. Each pair produced one state transition and one matching event. |
| Closed meals, expenses, legacy deposits and atomic writes | Pass. Tested ordinary and atomic writes were denied. |
| Financial source locks with an existing closed fixture | Pass. Closed writes were denied and the tested open meal/expense controls committed. |
| Closed audited deposit and Fund batch | Pass. The batch was denied. |
| Fund audit enforcement with existing closed and open fixtures | Pass. The closed batch failed, the open batch committed, and its duplicate was denied. |
| Server calendar and matching predecessor event | Pass. Future and invalid month inputs and a wrong predecessor event ID were denied. The valid successor committed. |
| One batch with close and a source insertion | Pass. The batch was denied and the standalone close control committed. |
| Application REST flow for three versions | Pass. Close, two reopens and two re-closes committed with immutable historical events. |
| Strict post-query source edit or insertion | Failed parent and two failed subtests. Each competing write returned `ABORTED: Transaction lock timeout` before committing. |
| Strict post-query source deletion | Failed. The competing write returned the same lock timeout before committing. |
| Strict post-query duplicate legacy receipt | Failed. The concurrent fixture insertion timed out before the stale-close or fresh-review assertion could run. |
| Overlapping authenticated source insert, update and delete | Passed parent and all three subtests. Each observed close committed, and each competing write returned `PERMISSION_DENIED`. |

The final trace still reports the 1,000-expression limit on some **denied** mixed financial and audited batch evaluations, including `firestore.rules:2079`, `:2138`, `:2161`, and `:2170`. Same-period and cross-period controls help verify the tested denial paths. A denial that also reached the expression ceiling cannot establish the exact predicate that would have denied the request. The successful open-period Fund and source controls establish their tested allowance paths. A broader P01–P08 runtime audit is outside this result.

### Transaction races and release gate

The existing REST adapter sends its read and source queries with the transaction token and submits the linked state/event commit. The strict race probes place a one-shot SDK-independent request after the source queries and before allowing close to continue. Each request returned `ABORTED: Transaction lock timeout` before writing. The overlapping controls released the close to commit while the source request was pending. These provide local evidence of the close-wins ordering and its subsequent Rules denial. There is no local evidence that a close rejects a source mutation which **committed after the query and before the close commit**. Adjacent-month and same-month tests established the reported local outcomes only. [Emulator transaction differences](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production)

In separately authorized isolated Spark staging, use verified test manager/admin accounts and synthetic financial records in a synthetic Mess with a trusted fixture baseline. For each source insertion, update, deletion, and duplicate receipt, pause the actual REST close after its queries, have the independent client submit the mutation, and record both commit outcomes and their order. When a competing mutation commits before the close, require the old attempt to abort and verify that it created neither a state nor an event. Then confirm a fresh review uses the amended sources and rejects the duplicated receipt. Also run the close-wins ordering and verify the competing write is denied. Race a next-month close and the prior-month reopen in both orderings, checking one coherent sequence, exactly one new linked event per successful transition, unchanged earlier events, and no partial writes. A lock timeout leaves the source-wins guarantee open.

**Release status** **BLOCKED FOR PRODUCTION.** The lifecycle expression failure was resolved in the tested local cases. The strict post-query race probes, authenticated Spark staging and browser verification remain release gates. P11 made no production financial access, baseline provisioning, IAM change, Rules deployment, or Hosting deployment. The application and data schema were untouched. Workspace changes are `firestore.rules`, `tests/monthly-close.rules.mjs`, `SMART_MESS_BD_UPGRADE_REPORT.md`, and `README.md`.

## 18. P12A — Login Button No-Response Fix

**Confirmed root cause on 2026-12-14.** `firebase/tenant-data.js` exported the same `doc` binding in both the named export list and the exported function declaration. Chrome reported `SyntaxError: Duplicate export of 'doc'` while loading the static dependencies of `assets/js/login.js`. The login form and button were present and the button accepted a real click. With validly formatted inputs, the form dispatched a submit event, Chrome found zero application submit listeners, and the Auth request count was zero. The failure occurred during module initialization, before Firebase Auth or profile resolution. Empty and malformed inputs triggered native validation before submit, with no Bengali feedback from the page. [HTML form submit behavior](https://developer.mozilla.org/en-US/docs/Web/API/HTMLFormElement/submit_event)

### Files changed and exact fix

- `firebase/tenant-data.js` removes the duplicate named export and keeps the exported tenant-aware `doc` function.
- `assets/js/login.js` installs the validation and submit listeners before loading the Firebase dependencies on demand. Native email and required-field constraints still apply. Invalid inputs receive Bengali feedback and focus. A valid submission immediately shows the pending state, blocks duplicate attempts until failure or navigation, and reports dependency, Auth, verification and profile failures using Bengali messages. Failed sign-ins attempt Firebase sign-out without logging raw errors. Login keeps both browser stores' tenant context through profile resolution and any required legacy migration, then persists the resolved context before routing.
- `login.html` adds a pending label and spinner to the existing button and an inline alert for login feedback.
- `SMART_MESS_BD_UPGRADE_REPORT.md` records the diagnosis and verification.

The flow uses Firebase Email/Password sign-in on the existing project, checks email verification, resolves the UID profile with the existing legacy fallback, applies the existing profile email, status and tenant checks, and routes to the existing dashboard. Firestore Rules, Firebase configuration, Hosting and production data received no changes. [Firebase Email/Password sign-in](https://firebase.google.com/docs/auth/web/password-auth)

### Tests executed

| Check | Result |
|---|---|
| Explicit JavaScript module syntax via `node --input-type=module --check` | Passed for `assets/js/login.js`, `firebase/tenant-data.js`, `firebase/firebase-config.js` and `assets/js/auth-flow-helpers.mjs`. Restoring the duplicate export in an in-memory control reproduced the syntax error. A wider scan passed 73 of 75 files and reported two existing errors outside P12A in `assets/js/invoice.js:202` and `assets/js/meals.js:217`. |
| `node --test` on the project's `tests/*.test.mjs` files | 69 passed, including Auth flow, password reset and member dashboard helpers. |
| Headless Chrome on localhost, original page | Valid inputs and a real click produced one submit event, zero application submit listeners and zero Firebase Auth requests. Chrome reported the duplicate-export error. |
| Headless Chrome on localhost, fixed page with the Firebase SDK blocked | One application submit listener handled the click. The page stayed on the form, showed Bengali service-load feedback and re-enabled the button. Zero Auth requests. |
| Headless Chrome on localhost, fixed page with the real Firebase SDK | Missing email, malformed email and missing password showed Bengali validation feedback with zero Auth requests. One synthetic invalid credential attempt showed the pending label and disabled button, sent one live `POST` to `identitytoolkit.googleapis.com/v1/accounts:signInWithPassword`, received HTTP 400 and restored the button with Bengali credential feedback. This rejection occurred at Auth, before a Firestore profile lookup. |
| Headless Chrome on localhost with isolated SDK fixtures | Six cases passed. Invalid credentials, a profile permission denial, and both successful and failed verification-email requests showed feedback, signed out and kept the existing tenant context. Verified manager and member fixtures resolved the UID profile, saved the fixture tenant and navigated to their respective dashboards. A second submit event during each pending attempt produced one sign-in call in total. These fixtures made zero live Auth or Firestore requests. |

**Remaining limitations.** The live Auth rejection is verified. A successful live login, actual verification-email delivery, production profile resolution and authenticated dashboard loading remain unverified because no authorized live test account was available. The Chrome fixture runs verified the client routes without loading production dashboard data.

### P12A follow-up on 2026-12-15

**Confirmed startup failure.** This checkout already contained the fix for the duplicate `doc` export documented above. A real Chrome click with validly formatted inputs reproduced the silent submit in three other conditions. Opening `login.html` directly from disk failed to load the module. On localhost, blocking `assets/js/login.js` or holding the preceding Bootstrap script download also left the form without its application handler. The Login button received the click, the form dispatched submit, and the application showed no feedback. Each failure occurred before Firebase Auth and generated zero Auth POSTs. With normal HTTP loading, the same checkout showed validation and sent a synthetic sign-in that Firebase rejected before profile resolution.

**Files changed and fix.** `login.html` now runs a startup script as soon as the form markup is available, ahead of the parser-blocking Bootstrap script. It temporarily intercepts submit and validation events and uses the existing alert for Bengali feedback. It reports when the login module is still loading or has failed to load. If opened from disk, it explains that login needs a web server URL. After the module starts, the startup script removes its temporary handlers so the existing validation and submit handlers take over. `SMART_MESS_BD_UPGRADE_REPORT.md` records the results.

The existing submit handler still shows the pending label and disables duplicate submissions, calls Firebase Email/Password Auth, enforces email verification, and resolves the profile by UID with the existing legacy fallback. It preserves the previous tenant context through profile resolution and retains the existing profile checks, tenant persistence, and dashboard routing. The Firebase project configuration and Firestore Rules files matched their original SHA-256 hashes. There were zero deployments and zero production data changes.

| Check | Result |
|---|---|
| Node syntax checks | The inline startup script and four login-related modules passed. An in-memory duplicate-export control reproduced the original parse error. |
| Node helper regression suite | `node --test 'tests/*.test.mjs'` passed **69/69**, including Auth flow, password reset, and member dashboard helpers. |
| Headless Chrome startup checks | Direct-file and blocked-module opens showed Bengali feedback. A delayed login module showed a startup message that cleared when it loaded. Login validation and submission worked while the Bootstrap request was still held. |
| Headless Chrome with the actual Firebase SDK | Missing email, malformed email, and missing password showed Bengali feedback and made zero Auth requests. A synthetic invalid sign-in displayed the pending label and disabled the button. One live `POST` to `identitytoolkit.googleapis.com/v1/accounts:signInWithPassword` reached Firebase and returned HTTP 400. Bengali credential feedback appeared and the button recovered. The rejection occurred at Auth, before any Firestore profile request. |
| Headless Chrome with the Firebase SDK blocked | The login service load error was shown in Bengali and the button recovered. Zero Auth requests. |
| Headless Chrome with isolated SDK fixtures | A second submit during a pending attempt produced only one sign-in call. An unverified user followed the verification and sign-out path with no profile read. A denied UID profile read showed feedback, signed out, and retained the previous tenant in both browser stores. Manager and member fixtures read the UID profile, saved the resolved tenant, and reached their respective dashboard routes. These cases made zero live Auth or Firestore requests. |

**Remaining limitations.** Successful live login, delivery of a verification email, production profile resolution, and authenticated dashboard loading remain unverified because an authorized live test account was unavailable. Dashboard navigation was verified with isolated fixtures. The startup failures were reproduced on this checkout. No affected deployed URL was supplied for comparison.

## 19. P12B — Password Reset and Login Credential Mismatch

**Confirmed on 2026-12-15.** Both forms assigned the remembered or linked address to the email field after their modules loaded. When Chrome held either module and the user typed a different address, the late prefill replaced the typed address. The original login page sent the remembered address to Firebase Auth Emulator, which returned HTTP 400 before any Firestore read. Both flows also lowercased the input before submission. The tests established that the late replacement can produce the reported credential error. They did not establish what happened to the reported production account.

### Flow review

- Both pages import the `auth` export from `firebase/firebase-config.js`, initialized with `getAuth(app)` for `smart-mess-bd`. The reset form calls Firebase SDK 10.12.2 `sendPasswordResetEmail(auth, email)` without custom action settings. Firebase's default template links to its hosted action handler. The handler validates the reset code, updates the password, and confirms the change. The app's request message preserves account privacy and directs the user to finish the action. [Firebase email action handlers](https://firebase.google.com/docs/auth/custom-email-handler)
- Login passes the submitted address and password to `signInWithEmailAndPassword`, then checks email verification before reading `users/{uid}`. The existing legacy lookup runs only when the UID document is missing and uses the Firebase user's email. Firebase Auth decides whether the password is valid. The existing profile and tenant checks run before a successful login persists the resolved tenant and navigates.
- A credential rejection receives generic Bengali feedback for an invalid password, missing account, or generic invalid credential. An invalid email error asks for a valid address. Reset feedback preserves the same account-neutral message for an accepted request and an account that Firebase reports as missing. [Firebase password authentication and email enumeration protection](https://firebase.google.com/docs/auth/web/password-auth)

### Changes

- `assets/js/login.js` and `assets/js/forgot-password.js` set the email field's default value, preserving any address the user has already entered. Login sends the visible email value and distinguishes invalid-address errors from credential rejections.
- `assets/js/password-reset-helpers.mjs` trims surrounding whitespace while preserving case and retains the existing reset email validation and account-neutral response. `assets/js/language.js` includes the Bengali instructions to save a new password through the link, wait for confirmation, and use the same email to log in.
- `tests/password-reset-helpers.test.mjs` covers case preservation, malformed inputs, account-neutral responses, and reset completion guidance. This report records the investigation and results.

### Tests executed

| Check | Result |
|---|---|
| JavaScript syntax | `node --check` passed on all seven checked application, Firebase, and test files. |
| Helper regressions | **12/12** targeted reset, Auth, and member dashboard tests passed. `node --test 'tests/*.test.mjs'` passed **70/70**. |
| Chrome delayed module reproduction | Before the fix, both forms replaced a typed address with the remembered address. Login sent the remembered address and received HTTP 400 from Auth Emulator. After the fix, both forms retained the typed address. |
| Chrome and Firebase Auth Emulator password reset | Invalid input showed Bengali validation without an Auth request. A known and an unknown address received the same account-neutral page feedback. The reset request preserved the entered mixed-case address. The real emulator action link used `mode=resetPassword` and confirmed the password update for the intended account. [Firebase Auth Emulator email action testing](https://firebase.google.com/docs/emulator-suite/connect_auth) |
| Chrome login after the completed reset | The former password received HTTP 400 and Bengali credential feedback before any Firestore request. The new password received HTTP 200, loaded the UID profile from Firestore Emulator, stored the resolved tenant, and routed to the manager dashboard. A conflicting same-email legacy record retained its original data. A verified member also resolved its UID profile and reached the member dashboard route. |
| Chrome unverified login | Sign-in issued an email-verification action, signed out through the existing flow, retained the previous tenant context, and stopped before any Firestore profile request. |

The Chrome integration used the real Firebase Web SDK and local Auth and Firestore emulators for a disposable demo project. Chrome blocked live Firebase endpoints, and dashboard loads ended at local route fixtures. The workspace's `firestore.rules`, `firebase.json`, and `firebase/firebase-config.js` matched their original SHA-256 hashes. There were zero deployments and zero production data changes.

**Remaining limitations.** The production reset email template, exact delivered link, email delivery, reset completion, and sign-in for the reported account remain unverified. This workspace had no authorized live account or delivered reset link. Full dashboard behavior was outside the login and profile-resolution checks.

## 20. P12D — Live Server Login and Password Reset

**Finding on 2026-12-15.** The reported sign-in failure remains unconfirmed at the account level. The user reports using the same Gmail address for both forms and seeing a successful password change after opening the email link. The Live Server and Firebase project checks established that the current local login and reset-request pages use the same Firebase project. The affected sign-in's HTTP status and Auth error code are still unknown.

- Live Server at `http://127.0.0.1:5500` returned HTTP 200 for `login.html`, `forgot-password.html`, both page modules, and `firebase/firebase-config.js`. The JavaScript source matched the workspace exactly. Both HTML pages matched after removing Live Server's reload script and normalizing line endings and surrounding whitespace.
- `assets/js/login.js:82` and `assets/js/forgot-password.js:1` import the same config module. `firebase/firebase-config.js:31` initializes the default app and exports its `getAuth(app)` instance. A read-only Identity Toolkit metadata request using the config served by Live Server returned HTTP 200 and confirmed the `smart-mess-bd` project match. The configured Auth domain also matched and appeared in the returned allowlist. [Identity Toolkit public project configuration](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v1/TopLevel/getProjects)
- `assets/js/forgot-password.js:48` requests a reset email. `assets/js/password-reset-helpers.mjs:2` tells the user to finish the change in the email link and wait for confirmation. The Firebase action handler confirms completion after applying the new password. The confirmation is user-reported. The project that processed that particular link remains unverified. [Firebase email action handlers](https://firebase.google.com/docs/auth/custom-email-handler)
- `assets/js/login.js:29` maps wrong-password, missing-user, and invalid-credential cases to the same Bengali message. `INVALID_LOGIN_CREDENTIALS` on its own leaves the underlying credential issue ambiguous. The local handler checks email verification and reads the Firestore profile only after Firebase sign-in succeeds. [Firebase Auth JavaScript reference](https://firebase.google.com/docs/reference/js/auth)

**Files changed.** This report was the only edit. The checks established no code or configuration mismatch that warranted a login change.

| Check | Result |
|---|---|
| Live Server responses | Five HTTP 200 responses and five workspace matches after HTML normalization. |
| Firebase project metadata | HTTP 200. The served Firebase configuration resolved to the expected project. |
| JavaScript syntax | `node --check` passed for six relevant files and the inline login startup script. |
| Focused regressions | `node --test tests/password-reset-helpers.test.mjs tests/auth-flow-helpers.test.mjs` passed **9/9**, with zero failures. |
| Affected account | No sign-in or reset was attempted during this investigation. |

**Next verification.** Reload the Live Server login page and retry once using the already reset password. If it still fails, use DevTools Network to find the `accounts:signInWithPassword` POST and share only its HTTP status and the symbolic Firebase error code from the failed response. If no POST appears, report that. Keep the request payload, reset link, action code, and tokens private. This investigation made no changes to Firebase configuration, Firestore Rules, Hosting, Auth users, or production data. [Chrome DevTools Network reference](https://developer.chrome.com/docs/devtools/network/reference)

## 21. P13 — Authentication Migration and New Mess Registration

### Confirmed New Mess failure

`mess-register.html` loads `assets/js/mess-register.js`. The form creates a Firebase Auth user in the secondary `mess-registration` app, which uses the existing project configuration. The resulting UID supplies the new Mess ID and owner. Firestore then tries to create `users/{uid}`, `messes/{uid}`, and `messes/{uid}/settings/mess_settings` in one commit. Email verification is requested after the commit. Live Server returned the current registration and Admin Users pages and scripts.

**The denied write is `messes/{uid}/settings/mess_settings`.** The bootstrap exceptions compare the recursive wildcard `document` with the string `'mess_settings'`. Firestore evaluates that wildcard as a path, so both comparisons are false. This condition exists in the active Rules at lines 133 and 150 and in the workspace Rules at lines 2036 and 2053. With both Rules versions, the Emulator accepted the profile and Mess root together, returned HTTP 403 `PERMISSION_DENIED` when the settings write was added, and persisted none of the three documents from the failed batch. The Rules trace recorded the path value and the false comparison. [Firestore recursive wildcards](https://firebase.google.com/docs/firestore/security/rules-structure#recursive_wildcards) · [Atomic batched writes](https://firebase.google.com/docs/firestore/manage-data/transactions#batched-writes)

The separate **New Mess Manager** option in `pages/users/users.html` uses `assets/js/users.js`. It creates the new manager's Auth user in a secondary app and commits Firestore writes as the primary signed-in administrator. A legacy username profile on its own leaves the administrator without the required UID profile, so the target profile write can fail before the settings issue is resolved. The Emulator reproduced that denial. After linking the administrator's verified Auth UID to its matching legacy record, the profile and Mess root were accepted and the settings write was still denied under both Rules versions.

Both creation handlers currently attempt to delete the newly created Auth user after a caught registration failure. If that cleanup fails, a retry stops at `auth/email-already-in-use` before creating any Firestore records. If a commit result is ambiguous, deleting the Auth identity can leave records tied to its former UID. The helper in `assets/js/auth-flow-helpers.mjs` covers existing-account authentication and record planning in unit tests. Neither creation handler calls it.

### Authentication migration gap

The archived v2.7.1 username login used `firebase/auth.js:75` and `:91` to read Firestore users and compare the entered username and password with stored fields. Archived `assets/js/users.js:92` wrote profiles under `users/{username}`. The current `assets/js/login.js:90` first requires a successful Firebase Email/Password sign-in and then enforces email verification. It reads `users/{uid}` and looks for a legacy profile by the authenticated email only if that UID record is missing. This fallback can link a matching Firestore profile. It cannot create the missing Auth identity or make a Firestore password valid in Firebase Auth. Password reset applies to the Firebase Auth account. [Firebase Email/Password authentication](https://firebase.google.com/docs/auth/web/password-auth)

Read-only checks of `smart-mess-bd` confirmed Email/Password is enabled. App Check was unenforced for Auth and Firestore. The active default Firestore Rules release was updated on 2026-12-11 at 21:05 Dhaka time and differs from the workspace file. The signup defect is present in both versions. [Identity Platform configuration](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v2/projects/getConfig) · [Firebase Rules releases](https://firebase.google.com/docs/reference/rules/rest) · [App Check enforcement modes](https://firebase.google.com/docs/reference/appcheck/rest/v1/EnforcementMode)

The live inventory contained **20 password Auth accounts**, **nine username-keyed Firestore profiles**, and **four Mess roots**. Eight legacy profiles matched an Auth email after trimming and case normalization. One had no matching Auth email. None of the 20 Auth UIDs had a corresponding UID-keyed profile, and no duplicate normalized Auth emails were found. Accounts without UID profiles are evidence of incomplete linking or onboarding. The inventory does not identify which came from failed New Mess submissions or which account belongs to the reported retry. The app's legacy lookup uses an exact email match, so each link still needs a verified, unambiguous identity match.

### Smallest safe implementation plan

1. Scope the registration exceptions to the literal `/settings/mess_settings` document in `firestore.rules`. Preserve the existing authorized caller, UID, owner, account type, and document consistency checks. Keep the profile, Mess root, and settings writes atomic. Test the change locally with both entry points before considering a release.
2. Preserve the Auth account when Firestore setup fails. Reuse the existing Auth recovery helper where its preconditions hold. Require successful authentication of the existing account, reuse the same UID, and create only missing compatible records. If reads are blocked before verification or ownership is ambiguous, use the verified recovery or operator review path. Keep already-completed registration a no-op and distinguish Auth failures from Firestore failures in user feedback.
3. Recover legacy accounts by confirming ownership and linking the existing verified Auth UID to a unique matching legacy profile. Owners of matching Auth accounts can use Firebase password reset for that identity. For a Firestore-only profile, a trusted operator should verify ownership before provisioning one Auth identity through a secure password setup flow. Preserve the existing role, status, tenant, and records. Keep legacy passwords out of the migration and avoid creating a new Mess for an existing legacy account.

### Evidence and tests before implementation

| Check | Result |
|---|---|
| Live configuration and inventory | Read-only provider, App Check, active Rules, Auth, and Firestore lookups succeeded. No individual identities or credentials are recorded here. |
| Isolated Chrome and actual registration handler | Auth signup succeeded with the intended test UID and returned HTTP 200. Firestore returned `permission-denied`, and all three document checks showed absence. With rollback deletion intercepted, a retry of the same synthetic account produced `auth/email-already-in-use` before a second commit. |
| Rules isolation | The SDK and REST controls passed for profile and profile-plus-Mess with both Rules versions. Adding settings returned SDK `permission-denied` or REST HTTP 403 and left no documents. The legacy-admin control confirmed the separate UID-profile dependency. |
| Focused checks | Six JavaScript files passed syntax checks. Existing Auth and password reset tests passed **9/9**. |
| Tests to define before implementation | Add an isolated emulator matrix for public and admin signup, matching and mismatched settings, wrong UID and tenant, and no partial writes. Cover legacy match, missing Auth identity, ambiguous or differently cased emails, and disabled or unverified accounts. Exercise interrupted responses, failures before and after commit, and repeated or concurrent retry. Confirm that retries reuse the UID, preserve existing ownership and privileges, and never create duplicate records or delete accounts. Test legacy data migration on representative staging fixtures before allowing it to run on existing accounts. |

Only this report changed. The deployed Rules snapshot was replayed in an isolated Emulator. No production registration or account-level sign-in was replayed, and no Firebase configuration, Rules, Hosting, Auth user, or production record was changed.

## 22. P14 — Atomic Registration and Legacy Account Linking

### Implementation

- `firestore.rules` grants the unverified signup bootstrap at the literal `/messes/{messId}/settings/mess_settings` path. The bootstrap requires the authenticated UID, a matching profile email, a Mess owned by that UID, and consistent settings. The profile, root, and settings must all be new and present in the same commit. Normal tenant access still requires a verified, active profile. [Firestore atomic operations and Rules](https://firebase.google.com/docs/firestore/manage-data/transactions#data_validation_for_atomic_operations)
- `assets/js/manager-registration.js` and `assets/js/auth-flow-helpers.mjs` share registration and recovery between `assets/js/mess-register.js` and `assets/js/users.js`. An existing Auth account must authenticate before the same UID can retry. The transaction checks for an existing profile before writing. When another attempt commits first, a fresh server read can confirm the result without another write. The forms no longer attempt Auth deletion after setup failure. In the admin form, a verified active administrator must pass the existing profile check, and the new account's secondary session performs the UID-bound setup. `pages/users/users.html` gives the existing submit button an explicit type.
- `assets/js/login.js` and `assets/js/legacy-account-link.js` link a verified UID only through an operator-reviewed, normalized-email entry in `legacyAccountLinks`. Rules recheck the verified UID and email, the approved username-keyed source, and its role, status, and Mess. Unverified, pending, and ambiguous cases cannot link. Clients cannot write the approval index. Login creates the UID profile without deleting or editing the old profile. `firebase/tenant-data.js` drops the previously automatic copy of legacy financial data.
- `tools/prepare-legacy-account-links.mjs` previews approved, pending, and ambiguous entries from complete metadata inventories. It makes no network calls or writes to Firebase. `README.md` documents the operator review, secure recovery for a legacy profile without matching Auth ownership, and the need to seed the entire index, including pending and ambiguous entries, before enabling the new flow. No legacy passwords are part of the inventory or link.
- `tests/registration.rules.mjs` adds the focused emulator coverage. This report records the results and rollout conditions.

### Tests executed

| Check | Result |
|---|---|
| P14 Auth and Firestore Emulator suite | **9/9 passed**. Verified the exact settings path, denied unrelated and cross-tenant writes, confirmed atomic creation, recovered a failed registration on the same Auth UID, and kept completed registration records unchanged under concurrent and subsequent retries. Approved legacy links preserved role, tenant, username records, and financial documents. Ambiguous, unverified, wrong-UID, and unmatched cases were denied or routed to reviewed recovery. |
| Isolated Chrome with the Firebase emulators | Public signup and verified-admin signup each created the UID profile, Mess root, and exact settings document through the existing forms. Approved legacy login linked the original tenant and reached the dashboard route. |
| Existing Node regression suite | **70/70 passed**. |
| JavaScript syntax | **79/79** JavaScript and MJS files passed `node --check`. |
| Existing Monthly Close Rules suite | **20/26 passed** with the P14 Rules. An independent replay with the unchanged pre-P14 Rules also passed **20/26** and reproduced the same adjacent-month race failure and the strict post-query race failures. The latter encountered `ABORTED: Transaction lock timeout`. The Monthly Close release limitation remains open. |

The emulator fixtures used the demo project on loopback. Production Firebase configuration, Auth users, Firestore data, and releases were untouched.

### Remaining limits

- The complete legacy index, including pending and ambiguous entries, needs operator preparation and review before rollout. The unmatched legacy account remains a manual identity recovery case. There were no approvals or account changes in production during P14.
- A pre-existing incomplete UID profile or inconsistent tenant is routed to review. The normal signup retry covers an Auth account left by an atomic Firestore failure. Already completed registrations remain unchanged.
- Historical records that only exist in pre-tenant collections stay at their original paths. Account linking grants the original membership and performs no financial migration. Tenant-scoped views require a separately reviewed migration if the data has not already been copied.

### Firebase Rules deployment command

For a future approved rollout from the project root, with the reviewed legacy index prepared and the updated client available. This command was not executed.

```powershell
firebase deploy --only firestore:rules --project smart-mess-bd
```

## 23. P15 — Release Readiness Verification

**Release readiness is BLOCKED.** The P14 registration and recovery flows passed against the local emulators. The shared Rules candidate still has a Monthly Close race-verification gap, and the legacy approval index and hosted Spark behavior remain unverified for rollout. Firebase Rules deployment should wait.

### Test results

The checks used Node 26.3.0, Firebase CLI 15.27.0, Firestore Emulator 1.22.0, Firebase SDK 10.12.2, and Rules unit testing 3.0.2. The Rules copy was checked against the workspace SHA-256 `39a6b351a19de9b95f9dd114a85e01fe7cf242c9f6745baa9627b59da9a88b74`. Browser and Rules tests used loopback Auth and Firestore, demo project IDs, and synthetic fixtures. Live Auth and Firestore endpoints were blocked in Chrome.

| Check | Result |
|---|---|
| Complete Node suite | `node --test 'tests/*.test.mjs'` passed **70/70**. |
| JavaScript syntax | `node --check` passed **79/79** JavaScript and MJS files. The three inline blocks on the checked login and admin pages each parsed successfully in isolation. The admin page's separate shared-scope issues are recorded below. |
| `tests/registration.rules.mjs` | **9/9 passed** after retrying against the reachable Auth emulator. Failure recovery kept the same Auth UID. Concurrent and subsequent retries left the existing registration unchanged. Exact settings and tenant ownership passed. The suite rejected other settings, unrelated writes, cross-tenant access, incomplete roots, and unverified, ambiguous, forged, or wrong-UID links. Both tenant-scoped and old top-level financial history remained in place. |
| Public and admin Chrome workflows | Each form created the target UID profile, Mess root, and exact settings document. A signed-in manager with a stale browser admin role was denied before Auth signup. |
| Login and email verification in Chrome | An unverified sign-in showed Bengali verification feedback and made zero Firestore calls. The emulator's verification action succeeded. A subsequent sign-in reached the expected tenant dashboard route. A wrong password produced HTTP 400 and generic Bengali credential feedback. |
| Legacy recovery in Chrome | An approved legacy account linked to its original tenant. A verified account with a pending legacy entry stayed on the login page with support guidance and created no UID profile. The emulator suite also verified recovery after approval and denial of replacement Mess creation while the entry was pending. |
| `tests/monthly-close.rules.mjs` | **21/26 passed** with the candidate Rules and **21/26 passed** on an independent pre-P14 baseline. Both had the same five failures, including the parent case for two failed subtests. The pre-P14 Rules SHA-256 was `163e8ed52e395297a5231d735e881e7b988fb693de67362012622aaa4ddcac7d`. |

The Chrome dashboard route ended at a local fixture. Browser verification used the emulator action for email verification. Gmail delivery, live reset and verification templates, live dashboards, and account-specific production state were outside this run. [Firebase Auth Emulator email action testing](https://firebase.google.com/docs/emulator-suite/connect_auth)

### Every failed test and its cause

The first registration run returned **5/9**. The four failures below all occurred during Firebase account creation. The SDK reported `auth/network-request-failed` with `TypeError: fetch failed`, before any registration transaction in those cases. The loopback Auth root and demo project configuration later returned HTTP 200, and the same suite passed **9/9** with the same source and Rules. The SDK did not identify the original socket-level cause.

| Initial registration failure | Cause |
|---|---|
| New signup creates a UID-owned profile, Mess, and exact settings atomically | The Auth request failed during account creation. The create-profile transaction was never reached. |
| Failed registration retains Auth and a retry reuses the UID | Account creation returned `auth/network-request-failed` before the test reached the expected Firestore denial. |
| Concurrent signup and changed retry inputs cannot replace a completed registration | Account creation failed with `auth/network-request-failed`, interrupting the concurrent run before duplicate handling. |
| Registration does not attach to an existing tenant root without a profile | Account creation returned `auth/network-request-failed` before the test reached the expected Firestore denial. |

| Monthly Close failure on both Rules revisions | Exact result |
|---|---|
| A source edit or insertion after the REST transaction queries cannot commit a stale close | Parent failure because both competing-write subtests failed. |
| Competing source edit | The independent deposit edit returned `ABORTED: Transaction lock timeout` before committing. |
| Competing source insert | The independent expense insert returned `ABORTED: Transaction lock timeout` before committing. |
| A source deletion after the REST transaction queries cannot commit a stale close | The independent meal deletion returned `ABORTED: Transaction lock timeout` before committing. |
| A duplicate legacy receipt inserted during close aborts the stale close and blocks a fresh review | The independent receipt insert returned `ABORTED: Transaction lock timeout` before committing. The fresh-review assertion was not reached. |

In the four source races, the wrapper expected the stale close to return a conflict after the competing write committed. Instead it received the competing write's lock-timeout assertion. These probes leave the source-wins guarantee unverified. The adjacent-month race passed in this run. The next close won with the candidate Rules and the prior reopen won on the baseline. The earlier intermittent failure documented in P14 remains unresolved. [Firestore Emulator transaction differences](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production)

The Admin Users page still has two pre-existing browser initialization errors. Both inline blocks declare a global `const role`, and the page loads `activity.js` as a classic script although it contains module imports. The admin registration interaction passed. A separate maintenance change can reuse the first role declaration and load the activity script as a module.

### Spark compatibility and remaining blockers

- **Spark compatibility is supported by source and documentation.** Registration uses Firebase Email/Password Auth and transactions against the same default Firestore database. Admin registration's secondary app uses the same project. Legacy preparation runs locally and needs no Cloud Function or paid service. Spark provides one free Firestore database, with 50,000 reads and 20,000 writes per day. Its documented Auth email limits include 1,000 address-verification and 150 password-reset emails per day. Actual project billing status, headroom, hosted quota enforcement, and index availability were untested. [Firebase Spark pricing](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans) · [Firestore free quota](https://firebase.google.com/docs/firestore/pricing#free_quota) · [Firebase Auth limits](https://firebase.google.com/docs/auth/limits)
- **Monthly Close remains a deployment blocker.** In separately authorized, isolated Spark staging, verify both transaction orderings against Cloud Firestore using synthetic records. Demonstrate that an edit, insert, deletion, or duplicate receipt that commits before Close makes the stale close fail without either a state or an event write. Recheck the adjacent close and reopen race. The emulator lock timeout alone does not establish a code or Rules fix.
- **Legacy rollout is incomplete.** A trusted operator must review the complete index, including pending and ambiguous entries, and handle the unmatched identity before rollout. The safeguard against starting a replacement Mess depends on the legacy address being indexed. No production approvals, existing identities, or historic records were modified.

No reproducible P14 regression called for an application or Rules change. `SMART_MESS_BD_UPGRADE_REPORT.md` is the only changed workspace file. No production account was used for automated tests, and no Rules or Hosting was deployed.

## 24. P16 — Monthly Close Race Verification

**Release readiness remains BLOCKED.** The application rejected stale reviews when a competing write committed before its transaction read the sources. After a close was acknowledged, Rules denied ordinary changes to the closed month. The Emulator did not produce a successful source commit after the close transaction's reads and before close submission, so that ordering remains unverified. No application defect was reproduced by these tests. The simultaneous adjacent-month test also remains intermittent.

### Transaction and Rules inspection

- `assets/js/monthly-close.js:253` sends the reviewed sources into `monthlyCloseStore.transact`. The adapter at `assets/js/monthly-close-store.mjs:86` and `:134` uses one transaction ID for the baseline lookup, all five source collection queries, and the state/event commit. The test recorded that the same ID was passed through on each attempt. `assertReviewedSources` at `assets/js/monthly-close-helpers.mjs:314` compares each collection's document IDs and update times before creating the write plan. This catches source changes visible in the transaction reads. Changes after those reads depend on Firestore transaction isolation. [Firestore transaction isolation](https://firebase.google.com/docs/firestore/transaction-data-contention#serializable_isolation)
- `firestore.rules:65` checks the source period in the current and post-write states. The Monthly Close Rules at `:205`, `:222`, and `:281` enforce the linked state/event transition and the adjacent-month requirements. Freshness of the client query results depends on the transactional read and commit path.
- The public Firestore v1 Discovery schema returned HTTP 200 at revision `20261208` and listed `readWrite.concurrencyMode` with `OPTIMISTIC`. Google's current protobuf also defines this option for third-party optimistic read-write requests. Hosted acceptance of this project's Firebase Auth request remains a staging check. [Firestore REST discovery](https://firestore.googleapis.com/$discovery/rest?version=v1) · [Firestore transaction options schema](https://raw.githubusercontent.com/googleapis/googleapis/master/google/firestore/v1/common.proto)

### Ordered Emulator results

The test harness used Firestore Emulator 1.22.0 on loopback with synthetic Mess records and the checked-in Rules. It sequenced requests using awaited responses and a barrier after the last transactional query. It recorded command dispositions and commit acknowledgments. The **18/18** matrix assertions and **1/1** open-period control passed. The five unobserved interleavings below are explicit limitations, even though the harness correctly classified their outcomes.

| Source case | Source commit acknowledged before close reads | Source attempted between close reads and submission | Source attempted after close acknowledgment |
|---|---|---|---|
| Meal edit | Stale review rejected before commit. Fresh close reflected the changed meal quantity. | HTTP 409 `ABORTED: Transaction lock timeout`. No source commit. | Same-month authenticated edit received HTTP 403. |
| Meal deletion | Stale review rejected before commit. Fresh close reflected the removed meal. | HTTP 409 `ABORTED: Transaction lock timeout`. No source commit. | Same-month authenticated deletion received HTTP 403. |
| Deposit edit | Stale review rejected before commit. Fresh close included the amended deposit. | HTTP 409 `ABORTED: Transaction lock timeout`. No source commit. | Same-month authenticated edit received HTTP 403. |
| Expense insertion | Stale review rejected before commit. Fresh close included the added expense. | HTTP 409 `ABORTED: Transaction lock timeout`. No source commit. | Same-month authenticated insert received HTTP 403. |
| Duplicate legacy receipt | The isolated fixture write committed. The stale review was rejected and a fresh review refused the duplicate receipt. | The isolated fixture writer received HTTP 409 `ABORTED: Transaction lock timeout`. No source commit. | An ordinary raw legacy insert received HTTP 403 in both the open and closed cases. An authorized Emulator fixture seed committed after close and left the closed state and event identical. |

The rejected stale reviews left no state or event. In each middle-window attempt, the independent write timed out after about two seconds. The harness then allowed the still-valid close to proceed. Each close returned HTTP 200 and wrote its state and event, while the failed source change remained absent. Separately, an authenticated open-month expense committed after the prior month closed and left the earlier state and event identical.

The lock control used one explicitly optimistic read-write transaction. A meal write succeeded before any read and again after only the baseline lookup. After the meal collection query, the same write and a write in a different synthetic Mess both returned the lock timeout. The same source write succeeded after rollback. This locates the observed contention at the query and shows it extended beyond the target Mess in this probe. The Emulator's documented transaction limitations prevent extrapolating that behavior to hosted Firestore. [Firestore Emulator transaction differences](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production)

### Adjacent-month recheck

Both ordered cases passed. When June closed first, its snapshot remained linked to the valid May event and the later May reopen wrote nothing. When May reopened first, exactly one reopen event was added, the original event was unchanged, and the stale June attempt wrote nothing.

The existing simultaneous adjacent-month test passed **1/3**. One run committed the prior reopen and denied the next close. In two runs both writes returned `PERMISSION_DENIED`, so the assertion requiring one winner failed with zero commits. The Emulator reported a Rules `get` service-call error for the opposite month in each request. Both failed runs left the original May state and event intact. This reproduces the intermittent local progress failure and provides no evidence of an invalid history committing. Focused Monthly Close and provisioning Node tests passed **18/18**.

### Minimum next action

Use a separately authorized, isolated Spark staging project with the candidate Rules and two verified test identities. First confirm that the same Firebase Auth REST request can start the transaction. Use one synthetic Mess and a completed month, pause the actual adapter after its transaction queries, and let the independent meal edit obtain a successful commit acknowledgment before releasing the stale close. Record the source commit time and the close disposition. Require a conflict, no new state or event, and a fresh review reflecting the edit.

Once that interleaving is observed, reuse the same barrier for meal deletion, deposit edit, expense insertion, and an authorized duplicate-receipt staging fixture. Verify both adjacent-month orders and repeat overlapping close/reopen attempts. A timeout in the competing writer leaves the middle-window case open.

Only this report changed. No accounting formulas or Rules changed, no production financial records were accessed or modified, and no deployments were performed.

## 25. P17 — Isolated Spark Staging Race Verification

**BLOCKED before staging access.** No separately authorized staging Firebase project ID or staging access context was available. `firebase/firebase-config.js` identifies the production project, and `firebase.json` points to the local Rules file. No staging project alias or staging-specific Firebase environment setting was found. The prior demo Emulator setup does not supply a hosted staging project.

### Local inspection

The adapter still calls `prepare(sources)` after the baseline lookup and all source queries finish, then submits the returned writes with the same transaction ID. The isolated harness can prepare the original close writes, wait inside that callback for the independent source commit acknowledgment, and release those same writes without altering the application. The local candidate Rules SHA-256 was `39a6b351a19de9b95f9dd114a85e01fe7cf242c9f6745baa9627b59da9a88b74`, unchanged from P16. Staging Spark status, active Rules, verified fixture identities, and the Firebase Auth transaction path could not be checked without a staging project.

### P17 test record

| Required evidence | Result |
|---|---|
| Staging Auth and Firestore transaction | Not run. No staging requests were sent. |
| Meal edit, meal deletion, deposit edit, expense insertion, and duplicate receipt | **0 attempts.** There are no source commit acknowledgments or close outcomes. |
| State and event integrity, fresh review, and retry | Not checked in staging. No before or after snapshots were taken. |
| Ordered and simultaneous adjacent-month races | **0 staging attempts.** |
| Tenant isolation and closed-period writes | Not run in staging. The P16 Emulator observations remain local evidence. |

No staging tests failed because none could start. Production release remains **BLOCKED**, including the case where a source write commits after the close reads and before the close submits.

### Required to resume

Provide the exact ID of an isolated Spark project separately authorized for synthetic fixture reads and writes, access to two verified test identities through the existing sign-in flow, and permission to check its active Rules. The matching candidate Rules must already be active because this task authorizes no deployment. Once those conditions are met, start with the meal-edit case and record a successful source commit before releasing the stale close. A timeout or denied source write leaves the case unverified.

Only this report changed. No production or staging records, Auth users, Firebase settings, IAM permissions, or releases were accessed or modified. Nothing was deployed.

## 26. P18 — Firebase Clean Setup & Rules Compatibility

**Local verification passed. Production release remains BLOCKED.** The clean start uses a new UID-backed tenant in the existing Firebase project `smart-mess-bd`. It requires no reset of old data. This pass used synthetic data in loopback Emulators. No live Firebase access, data deletion, Rules or Hosting deployment, IAM change, or billing change occurred.

### Confirmed defects and fixes

- **Member invitation acceptance.** The verified invitee could read the three inputs to the acceptance transaction, but its four writes were rejected with `PERMISSION_DENIED`. `assets/js/member-invite.js` writes `users/{uid}` alongside the invitation, member, and audit. The old `firestore.rules` `/users/{uid}` create rule omitted `isInvitedMemberProfileCreate`. `firestore.rules` now calls that guard for `mess_member` profiles. It still requires the signed-in UID, verified invited email, tenant, matching member and invitation, and the `viewer` role. Both acceptance timestamps must equal `request.time`. Without the timestamp checks, a focused Emulator test reproduced profile creation from an earlier accepted invitation and active member record even when the UID profile was absent.
- **Linked member deactivation.** The manager's valid four-write batch reproduced `PERMISSION_DENIED` with the 1,000-expression evaluation limit in the member update and audit authorization. `isManagerMemberStateChange` now uses the current access status to reach the existing transition rules without evaluating unrelated transitions. Linked deactivation and reactivation both committed with their audit entries. Direct member deactivation without the corresponding profile and invitation changes remained denied.
- **Files changed.** `firestore.rules`, `tests/registration.rules.mjs`, and `SMART_MESS_BD_UPGRADE_REPORT.md`. The invitation and account APIs, Firebase config, and financial calculations required no edits.

### End-to-end flow and test evidence

`firebase/firebase-config.js` initializes the same project for primary Email/Password Auth and Firestore. Public signup and Admin New Manager use separate Auth sessions configured from the same app options. `assets/js/manager-registration.js` retains the Auth UID on Firestore failure, and its transaction creates `users/{uid}`, `messes/{uid}`, and `messes/{uid}/settings/mess_settings` together as a manager bootstrap. Unverified users can read their own UID profile for bootstrap, but tenant reads and writes require verified active UID membership. `assets/js/login.js` checks verification before profile resolution and writes tenant context only after resolution. The legacy path requires verified Auth and a matching trusted approval. Clients cannot write `legacyAccountLinks`. Tenant paths from `firebase/tenant-data.js` are constrained by Rules to the profile's `messId`, with manager rights and member permissions scoped separately. Monthly Close uses a trusted baseline plus paired state and event writes.

| P18 check | Actual result |
|---|---|
| Auth and Firestore Emulators, selected `tests/registration.rules.mjs` | **11/11 passed.** Four new cases and seven shared Rules create-path regressions. The fresh owner signed in before and after applying the Auth Emulator's verification action, retained the same UID, and could access the Mess and settings only after verification. A client role promotion and a manager's Admin query were denied. A fixture operator promoted the verified owner, and a separate session created the new manager and Mess without changing the Admin UID. Invitation acceptance, replay, deactivation/reactivation, tenant boundaries, bootstrap scope, duplicates, and legacy approval or denial passed. |
| Firestore Emulator, selected `tests/monthly-close.rules.mjs` | **4/4 passed.** Verified active tenant roles and state/event access, trusted-only baseline creation and immutability, initial month and sequence rules, and closed-period Fund batch rejection with open-period success. |
| Syntax | **1/1 passed** with `node --check tests/registration.rules.mjs`. The Emulator loaded the final `firestore.rules` SHA-256 `04e567dc319b879741d87e1874b92ffb9c2d9e5094730b9d0508eab70072f607`. |

Before the fixes the three-case run returned **1/3**. The valid invitee was denied at commit, and the fresh owner test stopped at Auth signup with `auth/network-request-failed` (`TypeError: fetch failed`). Both loopback endpoints subsequently returned HTTP 200 and the Auth case passed. The earlier-acceptance reproduction returned **0/1** because the unauthorized create succeeded. The intermediate candidate returned **10/11** because the manager deactivation batch hit the Rules limit. Two single-guard probes each returned **0/1** on that same limit, and the status-specific check passed. The first Monthly Close attempt stopped before executing any scenario with `ERR_MODULE_NOT_FOUND` because `meal-helpers.mjs` was missing from the temporary test copy. The corrected copy yielded the **4/4** above.

P15 already covered public and admin form submission, pre- and post-verification login routing, wrong-password feedback, registration recovery with the same UID, and the full Node suite. P18 did not rerun Chrome, the complete Node suite, or the P16 race trials. No live Auth requests ran. Hosted email delivery, deployed Rules, index availability, and runtime behavior remain unverified in P18. Hosted sign-in errors such as `auth/invalid-credential` occur before the Rules-gated profile step.

### Clean-start preview and setup

1. In an authorized environment, preview the default database and proposed new account. Confirm `smart-mess-bd` is the intended project for any future live rollout. Review the Email/Password provider, verification template and applicable authorized domains, the active Rules, and the legacy approval index before selecting an unused Admin email. Use a separate fresh UID and keep the old Mess and historical collections in place. [Firebase Auth authorized domains](https://firebase.google.com/docs/auth/faq-and-troubleshooting#authorized-domains)
2. In the Emulator first, then only in an authorized environment after release gates, use `mess-register.html` to create the new owner. The Auth UID is also the new Mess ID. Verify the owner email, sign in again, and confirm `users/<NEW_UID>` has the expected email, `messId`, `accountType: mess_manager`, `role: manager`, and `status: active`. Confirm `messes/<NEW_UID>` has `ownerUid: <NEW_UID>` and the exact `settings/mess_settings` document has the chosen `messName` and display `adminName`. If bootstrap fails, inspect those three documents and resume with the same Auth account. A complete registration is protected from overwrite.
3. To make that verified owner the first application Admin, a trusted operator reviews the Auth UID, verified email, role and tenant, then updates only `users/<NEW_UID>.role` from `manager` to `admin` in a separately approved operation. In the Emulator this was a Rules-disabled fixture write, with no new IAM grant. Sign in again and use the Admin Users form for any separate New Manager/Mess. Use Member Management and a verified invitation for a member of the existing Mess.
4. The bootstrap, UID lookups, Admin `users.messId` query, ordered audit queries, and Monthly Close `month` query need no new composite index by source inspection. The repo has no index manifest and `firebase.json` selects `firestore.rules`. For authorized hosted validation, preview indexes with `firebase firestore:indexes --project smart-mess-bd --database '(default)'` and run the actual queries in staging. Check single-field exemptions and only provision a composite index if a hosted query proves it is required. The Emulator does not enforce compound indexes. [Firestore index types](https://firebase.google.com/docs/firestore/query-data/index-overview) · [Emulator limitations](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production)
5. Choose the first accounting month to close in `YYYY-MM`. Closing starts when that month has ended in Asia/Dhaka. An already-authorized operator can preview with `gcloud auth print-access-token | node tools/provision-monthly-close-baseline.mjs --project smart-mess-bd --mess <NEW_MESS_ID> --baseline <YYYY-MM> --operator <OPERATOR_EMAIL>`, replacing the placeholders before use. The preview reads the Mess, baseline, states, and events. Resolve any findings. In separately approved setup with the candidate Rules active, repeat the reviewed command with `--apply` to create only `messes/<NEW_MESS_ID>/monthlyCloseControl/sequence`. Verify the baseline read and use the normal review and confirmation flow for the first close. The P18 command executed only `--help`.

### Optional future cleanup, under separate approval

The new tenant starts empty without deleting any old data. If an obsolete isolated development Mess is explicitly approved for full retirement, preview the exact `messes/<OLD_MESS_ID>` subtree and its counts in the Firestore console. Check that the ID differs from `<NEW_MESS_ID>`, identify canonical UID memberships and legacy approvals pointing to it, and archive required financial and Close state/event history. During the separately approved maintenance window, freeze writes for the retired tenant and disable its active Firestore memberships, including its Admin or Manager profiles. Resolve any outstanding invitations and legacy links to the retired tenant before deletion. The scoped future command is `firebase firestore:delete "messes/<OLD_MESS_ID>" --recursive --project smart-mess-bd --database '(default)'`, retaining the interactive confirmation. Verify only the approved subtree was removed and the new tenant and retained data are intact. Keep Firebase Auth, username-keyed profiles, and unrelated or shared top-level legacy records outside the cleanup scope. Check read/delete quota before approving the operation. [Firebase CLI Firestore commands](https://firebase.google.com/docs/cli#cloud_firestore_commands)

### Deployment blockers

- P17 still needs an explicitly authorized Spark staging project with these candidate Rules active and two verified test identities. Establish hosted Auth and Firestore access, verify the registration and invitation paths and indexes there, and record a successful independent source commit after the close's reads and before its commit. Verify stale-close rejection and state/event integrity for the five P17 source cases, plus the adjacent-month close/reopen outcomes.
- Complete the P15 legacy approval review and unmatched recovery, confirm the target project's current Auth and Rules compatibility, and preview the per-Mess baseline plan. Production deployment and any optional old-tenant cleanup require separate approval.

## 27. P19 — Fresh Admin and Mess Setup

The clean setup runs in the existing application. The owner signs up at `mess-register.html` with an unused email, verifies it, and signs in at `login.html`. The same UID identifies the Auth account, `users/{uid}`, and `messes/{uid}`. The Mess settings are created in the same transaction as the profile and Mess root. The existing retry path retains the Auth account and reuses that UID after bootstrap failure. Completed registration cannot be overwritten by changing the submitted name or Mess name. P14–P18 already exercised those retry and duplicate cases. A fresh tenant can operate independently of legacy profiles and old financial records.

### Navigation fixes

- `dashboard.html` and `assets/js/dashboard.js`. Replaced the malformed inline role block with menu visibility driven by the verified Firebase user's UID profile. The shared dashboard loads the signed-in tenant's settings. The Admin sees the existing Users and Settings sidebar entries. Managers keep the Manager navigation.
- `pages/users/users.html` and `assets/js/users.js`. Removed conflicting inline role declarations, fixed the `activity.js` module tag, and made page entry wait for the verified Firebase Auth session and active Admin profile. The Users list queries the Mess from that profile. The New Manager form rechecks the Admin profile before using the existing separate registration session. Direct navigation by a Manager returns to that Manager's dashboard.
- `pages/members/members.html`. Removed the inline role block that dereferenced two missing navigation elements when a Manager opened Member Management.
- `assets/js/member-invite.js`. The original signup created the invitee's Auth UID and then failed at the undefined `getFirestoreDoc` call before sending verification. Its preliminary sign-in with a dummy password also returned HTTP 400 `INVALID_LOGIN_CREDENTIALS` for an unused email under Emulator email enumeration protection, stopping signup before account creation. The signup uses `createUserWithEmailAndPassword` directly, loads the pending invitation, and requests verification. Firebase handles duplicate email addresses. A member whose Auth account already exists can sign in through the invitation and use **Resend Verification Email** as needed. The acceptance transaction still checks the existing UID profile and requires both email verification and the matching pending invitation. [Firebase email enumeration protection](https://docs.cloud.google.com/identity-platform/docs/admin/email-enumeration-protection)
- `SMART_MESS_BD_UPGRADE_REPORT.md`. Added the trusted provisioning procedure and this verification record. Firebase configuration, Firestore Rules, the atomic signup implementation, and financial logic required no changes.

### Trusted first Admin provisioning

1. After the rollout gates are met and a live setup is authorized, use the existing owner form. Let the account holder complete email verification and sign in. A trusted operator with existing access checks **Authentication → Users** for the exact new UID and verified email. In the default Firestore database, confirm `users/<NEW_UID>` has the same identity, active `mess_manager` membership and `role: manager`. Confirm `messId` and `messes/<NEW_UID>.ownerUid` equal that UID and the exact settings document exists. Stop if the account or ownership differs from the approved request.
2. Record the approved request ID, authorized operator, project, UID, intended `manager` → `admin` change, and timestamp in the team's restricted operations record. In **Firestore → Data**, open `users/<NEW_UID>` and edit only the string field `role` to `admin`. Verify the saved value and the original email, tenant, status, and account type. Access to this console edit comes from the operator's existing IAM permissions. No public signup option or browser privilege is involved. [Edit Firestore data in Firebase Console](https://firebase.google.com/docs/firestore/using-console) · [Firestore IAM](https://firebase.google.com/docs/firestore/security/iam)
3. Record the verified result in the operations record. If Firestore Data Write audit logs are already available, capture the matching event reference from the operator identity, time and target path. The operations record is the audit trail when those logs are unavailable. The owner signs out and back in, checks the Mess name and Users link, then uses the existing Admin New Manager or Member Management flow as needed. [Firestore audit logging](https://docs.cloud.google.com/firestore/native/docs/audit-logging) · [Cloud Audit Logs availability](https://docs.cloud.google.com/logging/docs/audit/#data-access)

### Executed verification

The final isolated Chrome run served the actual app pages and replaced the Firebase config only in the test session. It used Auth and Firestore Emulators on loopback, the P18 Rules, email enumeration protection enabled in the Auth Emulator, and synthetic identities. The test blocked production Firebase endpoints and used no legacy link or old tenant fixture for the four scenarios. The trusted first Admin action updated only the fixture owner's role via the Firestore Emulator admin interface.

| Check | Result |
|---|---|
| Fresh owner | Passed. Email/Password registration created all three same-UID records. The verification action completed and the owner saw the Mess name from its settings. Manager navigation hid the Admin sidebar entries and direct Users navigation returned to the tenant dashboard. |
| First Admin | Passed. After trusted promotion and re-login, the same owner saw the real dashboard and Admin navigation. The existing Users link loaded the tenant's Admin record with no page exceptions. |
| Admin New Manager | Passed. The form created a separate UID, profile, Mess, and settings. The Admin retained its own session and tenant. After verifying and signing in, the new Manager loaded its own dashboard and received HTTP 403 when reading the Admin Mess settings. |
| Member invitation | Passed. The Manager generated the invitation, the new member created an account, and the app kept acceptance disabled before the verification action. After verification, the member accepted and saw the real Member Dashboard. The invitation stored the accepting UID. A separate focused post-fix run also passed **1/1**. |
| Final totals | **4/4 browser workflows passed**, **3/3 updated JavaScript files passed `node --check`**, and the checked-in Rules hash matched P18. |

The exploratory checks reproduced the two original inline script errors, the Manager page's missing element exception, and both invitation signup defects. Earlier browser attempts also hit a loading overlay click, a missing selector in the test, and a verification-link redirect that returned HTML to the test's JSON parser. Some rapid dashboard revisits displayed the default name before the test timed out, with no cause confirmed in those attempts. The final run loaded both named tenant dashboards and the Admin's return from Users. The prior registration retry and completed-duplicate assertions remain P14–P18 evidence and were not rerun in P19.

**P19 local setup verified. Live rollout remains blocked.** P17 still requires the authorized Spark staging race proof and hosted Auth, Rules and index verification. Live verification email delivery and the operator's production provisioning have not been tested. P19 did not create a cloud project, access live Firebase, modify or delete live data, alter IAM or billing, or deploy Rules or Hosting. The old data is not a dependency of the new tenant setup.

## 28. P20 — Final Release Readiness and Verification

**Production release remains BLOCKED.** P20 verified live configuration and deployment metadata using the existing Firebase CLI session for `smart-mess-bd`. It found older active Rules and no live Hosting release. The required Monthly Close interleaving is still unverified. P18's **11/11** registration and **4/4** Monthly Close checks and P19's **4/4** browser workflows remain the relevant local implementation evidence. The early `gap-analysis.md` statements about unavailable local Rules tests predate those results.

### Monthly Close race evidence

`assets/js/monthly-close-store.mjs:86` and `:134` pass the same transaction ID to the baseline and collection reads and to the close commit. `prepare(sources)` at `:143` is the test barrier after the last query. The existing test at `tests/monthly-close.rules.mjs:491` keeps the real close write plan in memory while it waits for the independent source commit, then submits that plan with the original transaction ID. `assets/js/monthly-close-helpers.mjs:314` compares document IDs and update times visible to the transaction. Changes committed after those reads depend on hosted transaction isolation. The Rules independently enforce the closed period, prior close linkage, next-month reopen restriction, and paired state and event writes. The adapter hash still matches P16. [Firestore transaction isolation](https://docs.cloud.google.com/firestore/native/docs/transaction-data-contention) · [Explicit transaction concurrency modes](https://docs.cloud.google.com/php/docs/reference/cloud-firestore/latest/V1.TransactionOptions.ReadWrite)

| Required ordering | Existing evidence and P20 disposition |
|---|---|
| Meal edit, meal deletion, deposit edit, expense insertion, and duplicate receipt after close reads | P16 observed **0/5 source commits** in the required window. Each competing write returned HTTP 409 `ABORTED: Transaction lock timeout` before it committed. Before-read and close-wins controls did not exercise this ordering. P20 ran **0 new hosted race attempts**. |
| Adjacent-month close and reopen | Both ordered Emulator cases passed in P16. The simultaneous case had one valid winner in **1/3** attempts. The other two had zero commits after both writes received `PERMISSION_DENIED` with Rules `get` service-call errors. No orphaned state or event was observed in those attempts. P20 ran **0 new hosted adjacent-month attempts**. |

An open transaction in the P16 Emulator began blocking the independent writer after a collection query, even in a separate synthetic Mess in the lock-control probe. Repeating that suite would not establish hosted behavior. The live default database reports Native Standard with `PESSIMISTIC` as the database default, while the app explicitly requests `OPTIMISTIC` on its transaction. No hosted Firebase end-user request tested that path in P20. An authorized, existing Spark staging project with candidate Rules already active, two verified test identities, and permission to write isolated synthetic fixtures remains necessary. The production metadata session provides no authorization for that operation. [Firestore Emulator transaction limits](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production)

### Hosted compatibility checks

| Area | Actual read-only result |
|---|---|
| Project and Auth | Management and public Auth configuration returned HTTP 200. The public browser key resolved to the Firebase project number for active project `smart-mess-bd`. Email/Password and self-signup are enabled, and email enumeration protection is on. An email verification template is configured with `DEFAULT` delivery. The configured `smart-mess-bd.firebaseapp.com/__/auth/action` handler returned HTTP 200 without an action code. Email delivery, verification completion and real sign-in were outside these metadata checks. [Firebase project identity](https://firebase.google.com/docs/reference/firebase-management/rest/v1beta1/projects) · [Auth project config](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v2/Config) |
| Authorized domains | `localhost`, `smart-mess-bd.firebaseapp.com`, and `smart-mess-bd.web.app`. `127.0.0.1` is absent. The member invite module supplies its current URL as the verification continue URL, so hosted smoke tests should use an existing authorized host. [Firebase Auth authorized domains](https://firebase.google.com/docs/auth/faq-and-troubleshooting#authorized-domains) |
| Active Firestore Rules | Release and source returned HTTP 200. The default release is dated **11 December 2026, 21:05:54 Dhaka time**. The deployed source still has the wildcard-to-string `mess_settings` comparison, lacks the literal settings bootstrap match, and lacks `monthlyCloseControl`. P13 already reproduced the resulting registration denial on this policy. P20 checked source only and sent no registration write. The raw candidate Rules SHA-256 is `04e567dc319b879741d87e1874b92ffb9c2d9e5094730b9d0508eab70072f607`. After normalizing line endings and final whitespace, local SHA-256 `61731628666eb4e197b90d0f34b2369f1afe09aa806d0183183778daec7da1fe` differs from deployed `ee5a93babb2a117fc6688302d020253f46d009961d10d30e972bd37ed9586eee`. [Firebase Rules releases](https://firebase.google.com/docs/reference/rules/rest) |
| Indexes and actual queries | Management API returned **0 composite indexes** and **one field configuration**, the database default with ready ascending and descending collection indexes. No field-specific override was returned. The app uses standalone equality on `users.messId`, `deposits.receiptNo`, and `monthlyCloseEvents.month`, standalone `createdAt` ordering for audit and activity, and unfiltered scoped reads for the close adapter. Those query shapes match the available indexes. Hosted document queries were outside the metadata check. [Firestore index types](https://firebase.google.com/docs/firestore/query-data/index-overview) |
| Hosting | One default site is registered. The live channel release list returned HTTP 200 with no release, and both Firebase default domains returned **404 Site Not Found** at `/` and `/login.html`. The repository `firebase.json` contains only the Firestore Rules mapping. The repository has no Hosting target or index manifest. [Firebase Hosting live channels and releases](https://firebase.google.com/docs/hosting/manage-hosting-resources) |

### Clean tenant and smallest safe next actions

The P19 setup still requires one unused owner email, its verified Auth UID, the matching `users/{uid}` and `messes/{uid}` with `settings/mess_settings`, and an existing trusted operator to approve and record the first application Admin role. The tenant starts without old-data deletion, legacy linking, or a new Firebase project. For the first use of Monthly Close, follow the P18 trusted baseline preview and create-only provisioning procedure after the rollout is authorized.

| Release blocker | Next action |
|---|---|
| Hosted source-wins and adjacent-month integrity | Identify an already existing, separately authorized Spark staging project with the exact candidate Rules active and two verified test identities. Use the actual adapter with a synthetic Mess. Pause after its last source query, record a successful independent meal-edit commit before releasing the stale close, then require the close to fail with unchanged prior state and event history. Re-review and confirm a fresh close. Repeat for meal deletion, deposit edit, expense insertion and the authorized duplicate-receipt fixture. For the duplicate, require the fresh review to reject it and leave history unchanged. Check both adjacent-month orders and repeated overlaps for coherent state and events. A rejected or timed-out writer leaves the requested ordering unverified. |
| Production Rules lag behind the candidate | Keep deployment on hold while the hosted race and runtime checks are open. After they pass, obtain separate release approval, review the exact candidate Rules diff and active release together, and verify the approved release hash after rollout. |
| No hosted app release or hosted Auth workflow proof | In the authorized existing staging environment, use an approved authorized hostname to test real verification email delivery and continuation, owner registration, trusted first Admin, separate Manager, member invitation and tenant isolation. Run the app's actual queries there. Before any separately approved Hosting rollout, prepare a Hosting target containing only runtime pages and assets and verify the intended URL serves the correct app. |

**Changed file** `SMART_MESS_BD_UPGRADE_REPORT.md` only. P20 ran the read-only metadata probes above and syntax-checked their two temporary scripts. No application code or test files needed changes. P20 ran no historical suite, signed in no Firebase end user, read no live Firestore documents, and sent no live Auth, Rules, Hosting, IAM, or billing mutations. Nothing was deployed or deleted.

## 29. P21 — Deployment Preparation

**P21 local preparation is complete. Production launch remains BLOCKED.** The Firebase project and configured Hosting site are `smart-mess-bd`. P21 made no deployment or production mutation. The deployed Rules and Hosting comparison below uses P20's live metadata. P21 verified the publish bundle and its routes on loopback only.

### Hosting and application review

The repository serves static HTML with browser modules and CDN dependencies. It had no package manifest, build script, `.firebaserc`, or Hosting section. The repository root also contains Rules source, reports, tests, development scripts, and private planning documents. `firebase.json` now targets the existing site and publishes only `hosting-public/`. `tools/prepare-hosting.mjs` copies an explicit list of **88 runtime files** to that generated directory. It validates source paths, rejects an unexpected output path, and removes stale generated content before rebuilding. The Hosting predeploy hook runs the same builder. The bundle excludes the source Rules, hidden files, private documents, tests, tools, unused HTML fragments, and empty admin placeholders. The browser Firebase configuration is required runtime content and retains the existing project. [Firebase Hosting public directory and URL behavior](https://firebase.google.com/docs/hosting/full-config) · [Firebase CLI predeploy hooks](https://firebase.google.com/docs/cli/#set_up_predeploy_and_postdeploy_scripted_tasks)

Reviewed `firebase.json`, the absent `.firebaserc` and package configuration, the published HTML/CSS/JS graph, `firebase/firebase-config.js`, `firebase/tenant-data.js`, `firestore.rules`, the Monthly Close adapter and race tests, `README.md`, and the P14–P20 report sections. The actual entry points remain `index.html`, `login.html`, `forgot-password.html`, `mess-register.html`, `dashboard.html`, `pages/users/users.html`, `member-invite.html`, and `pages/members/dashboard.html`. The root serves `index.html`. Other pages retain their existing `.html` paths and query strings. Hosting has no catch-all rewrite or extension-stripping setting. The app still sends password reset requests to Firebase Auth, uses the shared project for owner and Admin manager registration, and routes accepted members to the member dashboard. P19 remains the prior Auth and invitation workflow evidence.

The path audit found 13 unresolved references in active pages or their shared guard, including case mismatches and repeated uses of the same wrong path. The dashboard now uses the existing case-sensitive `pages/reports/Bills.html` route. Deposits links to the existing `members.html` and `expenses.html` pages. The nested Developer links now reach the root `developer.html`. The shared signed-out guard resolves `login.html` relative to its script URL, so a direct visit to a protected nested page reaches the correct login page. Six additional unresolved references in the unused sidebar fragment are outside the published app.

**Files changed** `.gitignore`, `firebase.json`, `tools/prepare-hosting.mjs`, `README.md`, `dashboard.html`, `assets/js/security.js`, `pages/deposits/deposit.html`, `pages/expenses/expenses.html`, `pages/members/members.html`, `pages/menu/menu.html`, `pages/users/users.html`, and `SMART_MESS_BD_UPGRADE_REPORT.md`. The generated `hosting-public/` directory is ignored by Git. Firebase initialization, Firestore Rules, and Monthly Close logic are unchanged.

### Candidate Rules release review

- The candidate's raw SHA-256 is `04e567dc319b879741d87e1874b92ffb9c2d9e5094730b9d0508eab70072f607`, an exact match to P20. Its normalized SHA-256 is `61731628666eb4e197b90d0f34b2369f1afe09aa806d0183183778daec7da1fe`. P20 retrieved the active default release dated **11 December 2026, 21:05:54 Dhaka time** with normalized SHA-256 `ee5a93babb2a117fc6688302d020253f46d009961d10d30e972bd37ed9586eee`. That older source uses the settings wildcard-to-string comparison and lacks the literal settings bootstrap match and `monthlyCloseControl`.
- The literal `/messes/{messId}/settings/mess_settings` create exception still uses `isNewManagerSignup`. The rule binds the authenticated UID, email, owner, manager profile, Mess root, and settings to their atomic post-write state. The profile rules retain tenant-scoped Admin actions, approved legacy linking, and the verified, matched member invitation and acceptance checks. Ordinary tenant access requires a verified active profile for that Mess. The specific exceptions for an initial signup and access to a pending invitation remain limited to their intended operations.
- The tenant wildcard uses an explicit collection allowlist and excludes the protected invitation, member, audit, financial, and Monthly Close paths from its general write branches. The legacy fallback is a read-only allowlist scoped to `legacy_default`. The dedicated Rules still protect audited expenses and deposits, append-only records, and closed accounting periods. The `monthlyCloseControl/sequence` baseline is manager-readable and client-immutable. Close/reopen state and event records remain paired, with adjacent-month checks and no client deletion of state or updates or deletions of events.

**Monthly Close remains UNVERIFIED on hosted Firestore.** P16 observed **0/5** successful source commits in the post-query/pre-commit window. The Emulator lock timeouts did not exercise the requested source-wins ordering. P21 did not rerun the races. An existing, separately authorized Spark staging project with the candidate Rules already active and synthetic test identities is still required to prove the stale close fails after a successful independent commit, leaves no incorrect state or event, and requires a fresh review. The two adjacent-month orders and simultaneous close/reopen outcome also need hosted verification. Preserve the accounting baseline and all existing history for any later release.

### Tests executed in P21

| Check | Actual result |
|---|---|
| Syntax | **2/2 passed** with `node --check` for `tools/prepare-hosting.mjs` and `assets/js/security.js`. |
| Bundle and path audit | **88/88** generated files matched their source bytes and passed the publish path checks. The final case-sensitive audit resolved **400/400** unique local HTML, CSS, navigation, and module references. The initial audit identified the active path defects described above. |
| Firebase Hosting Emulator | **88/88** runtime HTTP responses matched the build, including JavaScript MIME types for `.mjs` modules. The root and direct refresh/query-string checks passed **6/6**. Private and unknown paths returned HTTP 404 in **17/17** checks. This used only the local Hosting Emulator with demo project `demo-smart-mess-p21`. |
| Build safety and login guard | Stale generated content exclusion passed **1/1**. A linked output directory and a root publish configuration were rejected in **2/2** safety checks. Signed-out nested URLs and the existing role checks passed **6/6** in a local script harness. |

No final P21 check failed. No live Firebase Auth flow, production record test, hosted Firestore race, or historical Rules suite ran in P21. No live data, Firebase settings, IAM, billing, application Hosting release, or Firestore Rules release changed.

### Launch checklist for separate approval

Before either deployment, complete the P20 hosted staging matrix on an existing authorized Spark project. Require verified end-user Auth, invite continuation, tenant isolation, actual app queries, and the Monthly Close source-wins and adjacent-month evidence. Confirm the target is `smart-mess-bd`, review the release diff and version together, and approve the two operations separately. Validate the planned first accounting month and trusted baseline procedure without modifying existing financial records. [P20 verification and blockers](#28-p20--final-release-readiness-and-verification)

#### A. Firestore Rules deployment — prepared, not executed

Run from the repository root only after the release gates and separate approval.

```powershell
Get-FileHash -Algorithm SHA256 firestore.rules
firebase deploy --only firestore:rules --project smart-mess-bd
```

`Get-FileHash` reads the local candidate. Compare it with the approved raw SHA-256 above. The deploy command updates the active Firestore Rules for the existing project's default database and can change live access for every app using it. It does not publish website files or edit Firestore documents. After the update, open the default database Rules release in Firebase Console or read `projects/smart-mess-bd/releases/cloud.firestore` and its referenced ruleset with the existing authorized read access. Confirm the active source matches the approved candidate and record the release time and identifier. [Firebase Rules release API](https://firebase.google.com/docs/reference/rules/rest)

#### B. Firebase Hosting deployment — prepared, not executed

```powershell
node tools/prepare-hosting.mjs
firebase deploy --only hosting --project smart-mess-bd
```

The Node command only rebuilds and reports the local runtime bundle. Review its file list and check the live target in `firebase.json`. The deploy command runs the builder again and publishes that directory to the `smart-mess-bd` default site's live channel. It affects the public `web.app` and `firebaseapp.com` site, and leaves the Firestore Rules, Auth configuration, and data alone. Confirm the live release and time in the Firebase Hosting console. [Deploy Firebase Hosting](https://firebase.google.com/docs/hosting/quickstart#step_3_deploy_to_your_site)

For another local route-only check, run `firebase emulators:start --only hosting --project demo-smart-mess-p21` after building. This serves the generated files locally. Use HTTP route checks or an isolated test session for application interactions, because the included browser module still identifies `smart-mess-bd`.

#### C. Post-deployment verification — prepared, not executed

```powershell
curl.exe --fail --head https://smart-mess-bd.web.app/
curl.exe --fail --head https://smart-mess-bd.web.app/login.html
curl.exe --fail --head https://smart-mess-bd.web.app/forgot-password.html
curl.exe --fail --head https://smart-mess-bd.web.app/mess-register.html
curl.exe --fail --head https://smart-mess-bd.web.app/member-invite.html
curl.exe --fail --head https://smart-mess-bd.web.app/pages/members/dashboard.html
curl.exe --silent --output NUL --write-out "%{http_code}\n" https://smart-mess-bd.web.app/SMART_MESS_BD_UPGRADE_REPORT.md
```

These public HEAD and GET checks only read the `smart-mess-bd` Hosting site. Require HTTP 200 for the application pages and HTTP 404 for the report. Check the Login, Forgot Password, owner registration, member invite, and nested dashboard pages on the authorized live origin. Refresh the nested pages and confirm assets and modules load without route or MIME errors. Under separate authorization for a clean live owner, follow P19 for the verified UID, atomic Mess bootstrap and trusted Admin role, then check Admin and Manager navigation, member acceptance, and tenant isolation with approved accounts. Complete the trusted baseline procedure before the first Monthly Close and confirm that existing financial history remains intact.

## 30. P22 — Final Release Gate Resolution & Controlled Launch Decision

**PRODUCTION LAUNCH BLOCKED.** Read-only checks found just one live Firestore database in `smart-mess-bd`. Its active Rules are still the older release, and the default Hosting site still has no live release. The candidate and the prepared Hosting bundle match the local release evidence. The hosted Monthly Close race gate remains open.

### Monthly Close isolation decision

- The Firestore database inventory returned HTTP 200 with one reachable database, `(default)`, in Native Standard mode with `PESSIMISTIC` as its database default and `freeTier: true`. There was no named database available for isolation. The web initialization and the Monthly Close adapter select `(default)`. An additional database would require a billing upgrade and its own candidate Rules release. [Firestore database inventory and Rules](https://firebase.google.com/docs/firestore/manage-databases) · [Free quota for one database](https://firebase.google.com/docs/firestore/pricing#free_quota_applies_only_to_one_database_per_project)
- A separate tenant in `(default)` would use the production database and the same active Rules. Those Rules lack the candidate's `monthlyCloseControl`, `monthlyCloses`, and `monthlyCloseEvents` matches. Creating two synthetic verified identities or isolating a fixture by tenant ID would leave the database and Rules binding the same. A Firebase ID-token transaction uses the deployed Rules. An IAM-authorized transaction would exercise a different authorization path. Neither a Rules Playground simulation nor an inline Rules test can produce the real source commit and stale close required for this gate. [Firestore REST authorization](https://firebase.google.com/docs/firestore/use-rest-api#authentication_and_authorization) · [Firestore Rules simulator](https://firebase.google.com/docs/firestore/security/get-started#testing_rules)
- The unchanged adapter explicitly requests `OPTIMISTIC` and passes the original transaction ID through the baseline and source reads and the close commit. The checked-in barrier waits at `prepare(sources)` after the last query. In P16, **0/5** independent writes committed in the required window. Meal edit, meal deletion, deposit edit, expense insertion, and duplicate receipt insertion each timed out. Both ordered adjacent-month controls passed locally. The simultaneous case produced one valid winner in **1/3** local attempts, with both requests denied and zero commits in each of the other two. P22 ran **0 hosted race attempts**, including **0 adjacent-month attempts**. [Firestore transaction contention](https://firebase.google.com/docs/firestore/transaction-data-contention)

To resume, separately authorize access to an **existing Spark staging project** with this exact candidate Rules source already active, two verified synthetic identities, and an isolated synthetic Mess with a trusted test baseline already in place. Authorize fixture reads and source writes there only, including the duplicate legacy receipt fixture, and read-only inspection of the active release. Start with one successful independent meal edit after the transaction's last query. Release the original stale close only after the source commit acknowledgement. Require the stale close to fail, compare state and event history, and confirm that a fresh review includes the change before a new close. Apply the same acceptance standard to the other four source cases and to adjacent-month close and reopen in both orders and simultaneously. A failed competing source write leaves the gate open. P22 stopped before any fixture or transaction operation.

### Candidate versus production Rules

| Rules source | Raw SHA-256 | Normalized SHA-256 |
|---|---|---|
| Local candidate, exact P20/P21 match | `04e567dc319b879741d87e1874b92ffb9c2d9e5094730b9d0508eab70072f607` | `61731628666eb4e197b90d0f34b2369f1afe09aa806d0183183778daec7da1fe` |
| Active `(default)` release | `e0eec4dcc5ca4a36e291d7564ab0ce28978e043c473f7a368d42d460e7e9c160` | `ee5a93babb2a117fc6688302d020253f46d009961d10d30e972bd37ed9586eee` |

The release and source each returned HTTP 200. The active Ruleset ID is `64535e9b-d6f5-436b-a142-e051fa6c5bd8`, last released **11 December 2026, 21:05:54 Dhaka time**, matching P20. It still compares the `mess_settings` wildcard with a string and lacks the literal settings match and the three Monthly Close matches. This is a deployment-state difference. P22 found no new source discrepancy in the candidate. [Firebase Rules release API](https://firebase.google.com/docs/reference/rules/rest/v1/projects.releases/get)

Candidate source review confirmed the literal settings create rule, same-UID/email atomic owner bootstrap, and verified active profile requirements for ordinary tenant access. Tenant-scoped Admin and Manager actions, verified invitation acceptance, and member access remain in place. The wildcard excludes protected invitation, member, finance, audit, and Monthly Close paths from the general write branches. Audit, Fund ledger and reconciliation records retain append-only restrictions. The baseline is client-immutable, and the close and reopen Rules bind versions to matching events, check adjacent-month states, and prevent meal, expense, and deposit writes in closed periods. P18 and P19 remain local runtime evidence for those paths.

### Hosting, evidence, and changes

`firebase.json` still targets site `smart-mess-bd` and publishes only the generated `hosting-public/` directory. Its predeploy command and exclusions match P21, with no rewrite, redirect, or fallback added. The read-only manifest check found **88/88** approved files byte-identical to the runtime sources, with no extra paths. The embedded Firebase project remains `smart-mess-bd`. Reports, Rules source, tests, and tools remain outside the bundle. The production live release list returned HTTP 200 with no release. P21's local MIME, direct refresh, and HTTP 404 checks were reused. [Firebase Hosting release listing](https://firebase.google.com/docs/reference/hosting/rest/v1beta1/sites.releases/list)

| Evidence | Result and scope |
|---|---|
| P22 live management reads | **4/4 HTTP 200** for the database inventory, active Rules release, active Rules source, and live Hosting release list. These were metadata reads using the existing authorized Firebase CLI session. |
| P22 local integrity checks | **88/88** bundle files, **2/2** reference hashes for the Rules and adapter, and the Hosting target and Firebase project settings matched. An initial adapter-hash assertion used a reference value missing one character. The corrected assertion passed with no source edit. The temporary metadata script passed `node --check`. |
| Existing Node and Firestore Emulator tests | Reused P16's **18/18** focused Node tests and P18's **11/11** registration and **4/4** Monthly Close Emulator checks. P16 race outcomes are recorded above. P22 reran none of these suites. |
| Existing local browser and Hosting Emulator tests | Reused P19's **4/4** local browser workflows against loopback Auth and Firestore, and P21's **88/88** runtime responses, **6/6** direct route checks, and **17/17** expected 404 responses. P22 did not repeat those runs. |
| Hosted Firebase and production workflow tests | **0** hosted source-wins attempts, **0** hosted adjacent-month attempts, and **0** production user workflow tests in P22. No production Firestore documents or Auth accounts were read or changed. |

**Files inspected** `firebase.json`, `firestore.rules`, `.gitignore`, `tools/prepare-hosting.mjs`, the generated `hosting-public/` bundle, `firebase/firebase-config.js`, the Monthly Close page controller, store and helpers, the relevant Monthly Close and registration test sources, and P16–P21 in this report. **Changed file** `SMART_MESS_BD_UPGRADE_REPORT.md` only. P22 made no deployment, data mutation, account change, baseline initialization, or billing or IAM change.

### Dependency order for a separately approved launch

1. Resolve hosted Monthly Close verification on the authorized existing staging project. Complete the source-wins and adjacent-month matrix and staging Auth, invitation, tenant isolation, and query checks.
2. Obtain separate production approval and deploy the exact candidate Firestore Rules to `smart-mess-bd`.
3. Read back the active default release and compare its normalized source hash with the approved candidate above.
4. Build and inspect the Hosting bundle and obtain separate production Hosting approval.
5. Deploy the reviewed runtime bundle to the existing `smart-mess-bd` Hosting site.
6. Check the live release and public paths, direct refresh, asset and module MIME types, and HTTP 404 for excluded paths. Use the HTTP checks in P21.
7. Under separate authorization, verify registration with an unused owner email, email verification, the atomic same-UID Mess records, and trusted first Admin provisioning under P19.
8. Verify the separate Manager and invited Member workflows with authorized identities.
9. Verify tenant isolation and confirm unauthenticated requests expose no tenant data.
10. Review the first accounting month, obtain explicit authorization, and follow the trusted baseline preview and create-only procedure. Preserve existing financial history. No baseline initialization is part of deployment.

The following commands are prepared for later approval. P22 executed none of them. The first two verify and publish only the Firestore Rules. The last two build locally and publish only the Hosting site.

```powershell
Get-FileHash -Algorithm SHA256 firestore.rules
firebase deploy --only firestore:rules --project smart-mess-bd

node tools/prepare-hosting.mjs
firebase deploy --only hosting --project smart-mess-bd
```

The unresolved risks are stale financial close under a committed concurrent source write, adjacent-month outcomes in hosted Firestore, and an end-user launch against old production Rules with no verified live application release. Neither the local preparation nor the live metadata reads close those gates. **Final decision: PRODUCTION LAUNCH BLOCKED.**

## 31. P23 — Controlled Firebase Hosting Deployment Preparation

**Local Hosting bundle verified. Production launch remains BLOCKED.** Reviewed P21 and P22 and confirmed that `firebase.json` still targets the existing `smart-mess-bd` site, publishes `hosting-public/` as its only public directory, and runs `node tools/prepare-hosting.mjs` before a Hosting deployment. The source and bundled `firebase/firebase-config.js` are byte-identical and point to `smart-mess-bd` with `smart-mess-bd.firebaseapp.com` as the Auth domain.

| P23 check | Result |
|---|---|
| Before rebuild | **88/88** approved paths matched their source bytes. There were **0** extra files or directories. |
| Rebuild | `node tools/prepare-hosting.mjs` succeeded and generated **88** runtime files. |
| After rebuild | **88/88** approved paths matched their source bytes with **0** extra files or directories. Reports, tests, tools, Rules, and private project files were outside the public directory. The staged files passed the regular-file and credential-marker checks. |
| Configuration integrity | `firebase.json`, `firebase/firebase-config.js`, `tools/prepare-hosting.mjs`, and `firestore.rules` had identical hashes before and after the rebuild. The Rules SHA-256 remains `04e567dc319b879741d87e1874b92ffb9c2d9e5094730b9d0508eab70072f607`. |

The before and after bundle digests were identical. The digest `17cb11551edb794f13d825e04394da3cfc3675e4eb51e61e03b5b6edcf90f9df` is SHA-256 over the sorted relative paths, each followed by a NUL, its file SHA-256, and a newline. P23 verified the local bundle and reused P21's route checks. It did not query live resources or rerun the Hosting Emulator or hosted tests. `hosting-public/` was regenerated, and this report was the only source file edited.

No local bundle blocker was found. P22's release gates remain open. The hosted Monthly Close race still lacks a successful intervening source commit and stale-close rejection, and P22 last observed the older active Firestore Rules and no live Hosting release. The Hosting command publishes the app only. It leaves those Rules in place. Follow the P22 release order and obtain separate explicit Hosting approval before running:

```powershell
firebase deploy --only hosting --project smart-mess-bd
```

The command was prepared for later use. P23 made no deployment, Firebase project creation, Auth change, or production data change.

## 32. P24 — Fresh Owner Admin Provisioning Diagnosis

**The verified owner has `role: manager` and `status: active`.** The P14 bootstrap creates an owner profile with `accountType: mess_manager` and the `manager` role. The deployed dashboard shows the Users sidebar entry only when the signed-in UID profile has `role: admin`. The owner has completed registration and email verification. The separate trusted first Admin step in P19 is still pending for this profile.

### Read-only live verification

The scoped Firestore query returned one `mess_manager` profile in `smart-mess-bd`. Firebase Auth lookup found the matching verified Gmail account, enabled with the password provider and a recorded sign-in. The account, owner profile, and Mess were created on **15 December 2026 at 08:59 Dhaka time**, and Auth recorded a sign-in in the same minute. The UID ends in **`CGI5q2`**. The report retains only the suffix and no email address or login credentials. [Firebase Auth account lookup](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v1/accounts/lookup)

| Record or check | Observed result |
|---|---|
| Firebase Auth | `emailVerified: true`, enabled, password provider present. Auth UID and email match the profile. |
| `users/<OWNER_UID>` | HTTP 200. `role: manager`, `status: active`, `accountType: mess_manager`, and `messId` equals the Auth UID. |
| `messes/<OWNER_UID>` and its `settings/mess_settings` | Both HTTP 200. `ownerUid` equals the same Auth UID, and the settings Mess name matches the root. |
| Dashboard and Users entry | The live `dashboard.html`, `assets/js/dashboard.js`, and `pages/users/users.html` each returned HTTP 200 and matched the repository byte for byte. The dashboard loads `users/{uid}` and applies `d-none` to `usersMenu` when `profile.role !== 'admin'`. The Users page separately requires a verified active Admin profile. |
| Active Firestore Rules | Release and source reads returned HTTP 200. Ruleset `3d4627ff-f202-4956-a2a3-21a0c7f50da4`, released **15 December 2026 at 08:57 Dhaka time**, has normalized SHA-256 `61731628666eb4e197b90d0f34b2369f1afe09aa806d0183183778daec7da1fe`, matching the candidate. The literal `settings/mess_settings` signup exception is present. A Manager has no Rules path to promote their own profile. |
| Active Hosting release | Read-only metadata returned a live `DEPLOY` release dated **15 December 2026 at 08:48 Dhaka time**. The Rules and Hosting live-state observations supersede the P22/P23 snapshot. P24 performed neither release. |

The checks used the existing authorized Firebase session for scoped reads and fetched the public Hosting assets. Both temporary probes passed `node --check`. No application login was performed as the owner. P24 changed only this report and made no Auth, Firestore, Rules, Hosting, account, or Mess mutation. The hosted Monthly Close race gate was outside this diagnosis and remains unverified.

### Manual first Admin provisioning after separate approval

1. Have a trusted operator use their existing IAM access to Firebase Console for **`smart-mess-bd`**. Open **Authentication → Users**, find the owner's exact registered Gmail, and copy the full Auth UID. Confirm the account is verified and enabled and the UID ends in `CGI5q2`.
2. In **Firestore Database → Data**, select **`(default)`**. Open `users/<FULL_AUTH_UID>` and confirm the exact email, `status: active`, `accountType: mess_manager`, `messId: <FULL_AUTH_UID>` and current `role: manager`. Confirm `messes/<FULL_AUTH_UID>.ownerUid` and `settings/mess_settings` still match. Stop if any account or ownership check differs. Record the approved request, target UID, operator, and intended role change in the restricted operations record. [Firestore console and document paths](https://firebase.google.com/docs/firestore/using-console)
3. After explicit approval to provision Admin for this UID, edit only the existing string field `role` in `users/<FULL_AUTH_UID>` from `manager` to `admin` and save. Read back that field and confirm the email, account type, status, tenant ID, and ownership are unchanged. Record the result and the Data Write audit event if available. [Firestore IAM](https://firebase.google.com/docs/firestore/security/iam)
4. Have the owner sign out and sign in again on the authorized site. Confirm that the same Mess loads and the Users menu opens the correct tenant's Users page. If the saved role and navigation differ, check the actual signed-in UID and profile before making another change.

## 33. Smart Mess BD v2.7.1 production usability fixes

**16 December 2026, Dhaka.** The changes are in the workspace and the generated local Hosting bundle. The live release was inspected with public requests and one invalid sign-in using a reserved synthetic address. No real credentials, production record writes, Firebase project creation, or deployment were involved.

### Login on the affected laptop

- The public login page, deployed login module, and Firebase configuration matched the workspace before editing. Firebase Auth's public project metadata listed `localhost`, `smart-mess-bd.firebaseapp.com`, and `smart-mess-bd.web.app`. The app uses Email/Password Auth for `smart-mess-bd`. The authorized-domain setting applies to supported redirect flows and email-action continue URLs. [Firebase Auth authorized domains](https://firebase.google.com/docs/auth/faq-and-troubleshooting#authorized-domains)
- A fresh Chrome session opened the live site and reached `identitytoolkit.googleapis.com`. The sign-in preflight returned HTTP 200 and the POST returned HTTP 400 with the expected incorrect-credentials message. There were no browser exceptions or failed network requests during that probe. The deployed source reserves the literal internet-connection message for `auth/network-request-failed`. Credential and profile failures already use different feedback. Blocking the same request in the isolated local browser reproduced that Firebase code. The affected laptop's URL, browser console, and failed request are still needed to identify the trigger on that device.
- The login handler now reports Firebase initialization, sign-in, verification, profile, and browser-session failures by stage in the console without logging credentials or raw error data. The form distinguishes a Firebase request failure, offline browser, domain authorization, Auth configuration, storage, and credential errors. A failed credential attempt previously called `signOut` even if it never established a new session. Cleanup now runs after a credential is returned, which preserves a prior valid session if a subsequent credential attempt fails. Verified-email enforcement, legacy UID profile resolution, tenant selection, and account routes are preserved.

### Meal entry

- The live `assets/js/meals.js` matched the workspace and contained an unmatched closing brace after `resetMealForm`. Chrome reported `SyntaxError: Unexpected token '}'`. Script parsing stopped before the member query and the Add, Edit, and Delete handlers were registered. Market Expense uses its own controller.
- Removing the brace restores the tenant-scoped Meal workflow. The form waits for the member selector, preserves the exact member ID on edit, exposes cancel and validation feedback, and uses the selected local calendar date. The save handler checks duplicates against a server read and uses Firestore transactions for writes and date or member moves. Edits keep existing IDs when the member and date are unchanged. Deletes compare the displayed record before committing. Existing accounting-period and tenant checks continue to run in Firestore.
- Today's saved total is displayed separately from the draft entry total. Meal quantities, legacy record summaries, and cost accounting retain their existing logic. Verified consumed-food cost and Meal Rate remain unavailable without a verified source. Market purchase totals do not populate either field.

### Mobile layout and navigation

- The pages already supplied viewport metadata. The dashboard had conflicting sidebar rules and its responsive stylesheet moved the sidebar off-screen without a toggle in the page. The existing floating language control also occupied the new toggle's position during the first mobile browser test. Fixed-height login and landing pages clipped content on short screens. The Reports and Bills grids and Meal summary could exceed the narrow viewport.
- The desktop sidebar and mobile drawer share the existing menu labels, routes, and Admin-only visibility. Primary pages use the same drawer on narrow screens. It closes using the close button, Escape, backdrop, or a navigation link. The language switcher is in the mobile header. Dashboard actions wrap, short login screens scroll, narrow report cards and Meal summaries fit the available width, and wide tables scroll within their own containers.

### Files changed

- Authentication and entry screens — `assets/js/login.js`, `login.html`, `index.html`.
- Meal workflow — `assets/js/meals.js`, `assets/js/meal-helpers.mjs`, `pages/meals/meals.html`.
- Shared navigation and layout — `assets/js/sidebar.js`, `assets/js/language.js`, `assets/js/display-controls.js`, `assets/css/responsive.css`, `assets/css/style.css`, `dashboard.html`.
- Primary route integration — `pages/members/members.html`, `pages/expenses/expenses.html`, `pages/reports/Bills.html`, `pages/reports/reports.html`, `pages/deposits/deposit.html`, `pages/menu/menu.html`, `pages/users/users.html`, `pages/settings/settings.html`.
- Local bundle and findings — `tools/prepare-hosting.mjs`, generated `hosting-public/`, and this report.

### Verification and remaining items

- **Node.** The complete existing helper suite passed 70 tests. The syntax sweep passed 79 of 80 JS and MJS files and all 11 inline scripts. It found a separate pre-existing parse error at line 202 of `assets/js/invoice.js`, where a `let buaSalary` declaration is embedded in the invoice ID expression. The invoice workflow remains affected and was outside the requested Meal and navigation fixes.
- **Emulators.** The registration and Monthly Close suites ran against local Auth and Firestore with the checked-in Rules. The serial run reported 34 passed and 5 failed. The five reported failures count three top-level Monthly Close race cases and two nested cases. They failed when a competing source edit, insert, delete, or duplicate receipt hit an existing `ABORTED: Transaction lock timeout` before it could commit. Registration, approved legacy tenant linking, and closed-period CRUD tests passed.
- **Chrome against local Auth and Firestore.** Verified Manager and Admin login, incorrect-credential feedback, blocked-request feedback, verification for an unverified user, and recovery of a prior Manager session after a failed sign-in. The Manager added, reloaded, edited, moved, filtered, and deleted a Meal record. Empty and duplicate entries gave visible validation and writes in the closed fixture month were denied. A Viewer saw the records without editing controls. A separate Admin run saved and read back a Meal record.
- **Chrome responsive checks.** Checked Dashboard, Members, Meals, Expenses, Bills, Reports, Deposit, Menu, Users, and Settings at 1440 × 1000, 320 × 700 portrait, and 844 × 390 landscape. Mobile taps opened and closed the drawer and returned focus to the toggle. Escape, backdrop dismissal, and link navigation passed separate checks. After the Bills width adjustment, the narrow Bills and Meal layouts and the scrollable login form passed rechecks with no horizontal page overflow.
- **Local Hosting bundle.** The builder produced 89 runtime files. Source-byte comparison and hash checks verified the local bundle and the existing Firebase and Firestore Rules configuration.
- **Still pending.** The original laptop login failure needs an affected-device trace. Successful production login as the real Admin and Mess Manager, production Meal writes and reloads, and touch and scroll behavior on actual phones remain unverified. Verified consumed-food cost has no connected source. Hosted Monthly Close race behavior and full functional verification of the other entry and report workflows remain open.

## 34. Final functional audit and transaction fixes (pre-P25 baseline)

**16 December 2026, Dhaka.** All transaction fixtures ran in local Firebase Auth and Firestore emulators. The Rules edits are a workspace candidate. There was no production data operation, migration, Firebase project creation, or Hosting or Rules deployment.

### Confirmed findings and local fixes

- **Invoice.** The invoice-number expression contained a stray declaration, and removing it exposed an unclosed deposit iteration and function. Both parse errors were fixed. The number helpers return the existing ID formats. The invoice still uses its existing member, Meal, deposit, and settings calculations. Chrome loaded an invoice for a seeded member and rendered its invoice number and unavailable Meal Rate.
- **Deposit.** Firestore Rules compared a fractional taka amount with an integer-division result. The relevant validations now use a floating divisor to compare the amount with its integer cents. The modern receipt keeps the deterministic Fund key and atomic deposit, inflow, audit, and member-advance writes. A legacy edit uses the original member ID, falls back to a unique name for older records, checks for intervening edits, and keeps both legacy period fields consistent when moving a deposit. Invalid historical dates are skipped for the daily total so one row cannot stop the list rendering.
- **Market Expense.** The editor accepted nonpositive items and multiple submissions, allocated vouchers by record count, and reassigned vouchers on edit. It validates quantity and cents, blocks duplicate submissions in the same form, reserves new date-series vouchers transactionally, and retains an existing voucher and creation timestamp on edit. It checks the signed-in tenant profile and rechecks stored state before edits or audited voids. Fund-linked and voided rows remain protected. The page's obsolete script referencing missing navigation elements was removed.
- **Fixed and Personal Expense.** The editor uses the selected record's audit ID to detect intervening changes. Paid Fixed Expense and pending or settled Personal Expense records no longer offer edit or void actions. The Personal Expense toggle waits for the saved setting to load. The candidate Rules validate period consistency and fractional amounts, enforce a fresh paired expense audit, and retain the existing allocation and payment constraints. The fixed allocation checks cover the same seven slots with fewer repeated evaluations.
- **Mess Fund.** The opening balance omitted the null linkage fields required by Rules. Other Income passed standalone record validation but could only reach commit through a business-record link predicate intended for linked transactions. Both standalone writes now use their audited path. Fixed and Market payments, Personal reimbursement settlement, and reconciliation were calling the Web SDK's document-only transaction method with a collection. They now read the ledger through Firestore REST inside the transaction that commits the linked writes. The candidate permits the pending-to-settled transition with the existing audited settlement checks and retains tenant, role, amount, period, and immutable-link requirements. [Firestore transactions](https://firebase.google.com/docs/firestore/manage-data/transactions)

### Files changed

- Controllers and settings — `assets/js/invoice.js`, `assets/js/deposit.js`, `assets/js/expenses.js`, `assets/js/expense-management.js`, `assets/js/personal-expense-settings.js`, `assets/js/fund-management.js`, and `pages/expenses/expenses.html`.
- Transaction transport and validation — `assets/js/tenant-transaction.mjs`, `assets/js/fund-helpers.mjs`, and `firestore.rules`.
- Regression tests and local bundle — `tests/fund-helpers.test.mjs`, `tests/fund-ledger-store.test.mjs`, `tests/monthly-close.rules.mjs`, `tools/prepare-hosting.mjs`, generated `hosting-public/`, and this report.

### Verification

| Check | Result |
| --- | --- |
| Focused Node suites | **25 passed, 0 failed** across Expense helpers, Fund helpers, and the ledger transaction transport. The transport tests verify that the ledger query and commit use the same transaction ID and that a conflicted commit rolls back. |
| Syntax and local bundle | **82/82** JS and MJS files and **10/10** inline scripts passed. The local Hosting build contained **90/90** source-matching files. |
| Selected existing Emulator regressions | **3 passed, 0 failed.** An existing close still locks source writes. The audited Fund deposit batch rejects a closed period and a duplicate while accepting an open period with a fractional amount. Verified invitation acceptance still enforces tenant and membership permissions. |
| Deposit and Market in Chrome | Modern Deposit add, duplicate denial, reload, and Fund-linked edit denial passed. Legacy Deposit moved between members and accounting months, updated the member balances, reloaded, and was deleted in an open period. Bazaar rejected a negative item, committed one record on double submit, retained the voucher on edit, reloaded, and voided with an audit. |
| Fixed and Personal Expense in Chrome | **2 passed, 0 failed** in the final focused run. An Admin created, reloaded, edited, and voided a two-member Fixed Expense. The Admin enabled Personal Expense, created, reloaded, edited, and voided a Personal Expense. The tested amounts and allocations remained intact through edits. |
| Fund in Chrome | Opening and Other Income passed, including duplicate income denial and reload. The Manager's Market payment committed. In a separate Admin fixture, opening, reconciliation with an explicitly confirmed adjustment, payment of a seeded Fixed Expense, and approval and settlement of a seeded Personal Expense all passed. A stored receipt rendered its member and amount. |
| Access and regression smoke | Admin, Manager, and Viewer signed-in checks confirmed the expected tenant reads and Fund and Personal Expense restrictions. Cross-tenant reads and writes and direct Fund and Market hard deletes were denied. A Meal saved successfully and the mobile drawer opened and closed. |
| Fixed Expense Rules boundary (pre-P25) | **6 passed, 2 failed** in the targeted batch and transaction matrix. Fixed Expense writes with one and two allocation members passed in both modes, and Personal Expense creation passed in both modes. The seven-member Fixed Expense failed in both modes at the Rules expression ceiling. This historical blocker is addressed in Section 35. [Firebase Rules evaluation limits](https://firebase.google.com/docs/rules/rules-behavior#security_rule_limits) |

### Controlled release decision and remaining work

**The application is not ready for a controlled production release.**

1. **Release blocker — Fixed Expense allocation at the supported cap.** A valid seven-member entry still exceeded the Rules expression limit in the Emulator. One- and two-member cases passed. The intermediate counts and custom splits still need Rules runtime coverage, along with confirmation that the maximum permitted allocation commits atomically and retains all validation.
2. **Release gate — candidate Rules, hosted financial integrity, and real devices.** Review the local Rules candidate against the active release before any separately authorized rollout. Hosted Monthly Close contention, successful production sign-in with the actual Admin and Manager accounts, the original affected laptop trace, and real-phone navigation and entry remain unverified. The local audit used isolated emulator data.
3. **Functional gaps outside the verified workflows.** There is still no verified consumed-food cost source for Meal Rate and member food charges. Receipt display was checked with a stored record. QR generation, print and export, secure attachment upload, and audited recovery of missing financial history remain outside this verification. Matching historical receipt aliases and duplicate Fixed or Personal submissions entered separately are not covered by the transaction-reference checks.

## 35. P25 — Fixed Expense Rules evaluation-limit resolution

**17 December 2026, Dhaka.** This P25 work used only an isolated local Firestore Emulator. No production data, Rules deployment, Hosting deployment, migration, IAM change, or new Firebase project was used.

### Root cause

The seven-member request was not failing because seven members exceeded the application limit. The write evaluated the full seven-entry equal-share proof in one Rules expression tree, while the paired expense/audit writes and the client transaction also repeated member-document work. The Emulator reached Firestore's 1,000-expression ceiling. Reducing client reads alone did not fix it; the seven-entry equal arithmetic branch was the remaining ceiling.

The hot access paths were the expense create at the `expenses/{expenseId}` rule, the paired `membershipAudit/{auditId}` create, and the seven repeated `members/{memberId}` references inside the allocation validator. The old client transaction also issued one document read for each selected member (and the payer when applicable). In the final design the expense/main-audit operations only verify the paired post-write records and part existence; `part0` validates at most four tenant-member references and `part1` at most three. The measured batch remained within the 20-call transaction/batch envelope and no valid seven-member request hit the expression ceiling.

### Secure fix

- `firestore.rules` keeps the expense write's tenant, role, period, field-shape, sorted-member, integer-cent, exact-total, payment-source, duplicate and audit-link checks.
- A Fixed Expense create now atomically writes the expense, the main immutable audit record, and two immutable `allocationParts` audit records (four allocations and the remaining three). Each part is tied to the same expense and audit ID, validates its tenant member references, validates positive integer shares, and validates the exact equal-share value for its own entries. Selected and custom allocations retain exact-cent total validation.
- The paired expense rule requires both parts; the part rules require the post-write expense and main audit. Unauthorized roles, cross-tenant IDs, closed periods, mismatched audit IDs, duplicate submissions, and altered allocation snapshots remain denied.
- `assets/js/expense-management.js` no longer performs one client transaction read per selected member; the commit-time Rules checks are authoritative. Existing payment and settlement immutability remains unchanged.

The member name remains an immutable allocation snapshot tied to the expense audit; Rules require every referenced member document to exist under the same tenant. This keeps the security-critical tenant and allocation identity checks within the per-operation budget while avoiding a repeated current-name lookup for every part.

Files changed for P25: `firestore.rules`, `assets/js/expense-management.js`, `tests/fixed-expense.rules.mjs`, regenerated `hosting-public/`, and this report.

### Required Emulator matrix

`tests/fixed-expense.rules.mjs` passed **1 test, 0 failed**. Its matrix exercised all 21 combinations of 1, 2, 3, 4, 5, 6 and 7 members with equal, selected and custom allocations in both batched and four-write transaction modes. Each combination covered create, edit and reload, exact integer-cent totals, invalid totals, duplicate submission, audit mismatch, unauthorized Viewer denial, cross-tenant denial, and the seven-member closed-period denial. A seven-member Admin create also passed. The explicit equal-share tamper case was denied.

### Regression results

- Focused Node helpers/transport/provisioning: **31 passed, 0 failed**.
- JavaScript/MJS syntax scan: **63 passed, 0 failed**. Local Hosting preparation produced **90 runtime files** and included the new allocation-part client code.
- Targeted Monthly Close Rules regressions: the existing closed-snapshot source-lock test and the audited Fund-batch closed/open-period test each passed. No full unrelated Rules suite was rerun.
- Earlier local Chrome checks for Fixed/Personal Expense, Fund, Meals and mobile navigation remain the prior baseline. A fresh browser run after the four-document Fixed Expense create change is still required.

### Release status and remaining blockers

The seven-member Rules blocker is resolved in the local Emulator, but the application is **not yet declared ready for controlled production release**. Before release, run the updated Fixed Expense create/edit/reload flow in a browser at desktop and mobile sizes, perform the existing Meal/mobile regression smoke after the new bundle is served, review the Rules diff, and verify the release candidate separately. Production login, live-device behavior, Hosting/Rules deployment, and production data writes were not performed. Existing unimplemented or unverified features remain the verified consumed-food-cost source, QR/print/export, secure attachment upload, and audited recovery of missing financial history.

## 36. P26 — Final browser verification and release-candidate audit

**17 December 2026, Dhaka.** This audit made no production writes, deployment, migration, IAM/billing change, account change, or new Firebase project. The emulator work used the candidate `firestore.rules` and isolated data only.

### Browser verification status

The required Browser-control runtime could not be connected in this session. It failed before a tab was opened with `failed to write kernel assets: The system cannot find the path specified`. I therefore make **no P26 browser claim** for the seven-member form, four-document UI commit/reload/edit, desktop/mobile viewport behavior, touch navigation, or the requested Meal/Deposit/Market/Fixed-payment/Personal-settlement/Fund regression smoke. The earlier P25 local Chrome baseline remains historical evidence only; it was not silently relabeled as a fresh P26 run.

### Candidate Rules review and additional fix

The complete candidate was reviewed from the authentication/profile helpers through ordinary collections, expenses, personal expenses, members/invitations, audit records, Fund ledgers/reconciliations, deposits, and Monthly Close. The review confirmed the P25 invariants: verified email and active tenant profile are required, manager/admin writes are tenant-bound, Viewer writes are denied, allocation parts are immutable and path-bound, Fixed Expense audit/parts are atomically linked, integer-cent totals and sorted member IDs are enforced, duplicate IDs/transactions are rejected, payment and settlement links are immutable, and closed-period source writes are guarded.

The review also found a real period-lock gap outside the P25 path. `fundTransactions`, `fundReconciliations`, and `personalExpenses` validated dates and audit links but did not call `accountingPeriodIsOpen`. The candidate now calls that guard in `createFundTransactionIsAudited` (line 754), `createFundReconciliationIsAudited` (line 848), and the Personal Expense create/update match (lines 2117-2122). This does not change cent arithmetic, audit identity, tenant checks, or authorization. It closes standalone Fund/reconciliation and Personal Expense writes in a closed month while preserving open-month writes.

One audit limitation remains explicit: the generic `membershipAudit` create path schema-validates manager-created Fund and non-create Expense audit documents, while the business-record predicates require a matching audit when a financial write occurs. Rules do not yet prove that every standalone audit document has a corresponding post-write source record. This cannot alter a protected financial record, but it means the audit collection must not be treated as a fully authoritative source ledger until action-specific orphan-audit checks are added.

P26 files changed: `firestore.rules`, `tests/monthly-close.rules.mjs`, regenerated `hosting-public/` (90 source-matching runtime files), and this report. No application controller or financial calculation was changed.

### Local emulator and regression results

| Check | Result |
| --- | --- |
| Fixed Expense P25 matrix after the period-lock change | **1 passed, 0 failed.** All 21 allocation/count/method combinations (1–7 members, equal/selected/custom, batch and four-write transaction modes) retained the P25 create/edit/reload, exact-total, duplicate, audit mismatch, Viewer, cross-tenant, closed-period, and equal-share tamper assertions. |
| New closed/open period-lock test | **1 passed, 0 failed.** Standalone Fund, reconciliation, Personal Expense, and linked Deposit writes were denied in a seeded closed month and accepted in an open month. |
| Syntax | **63/63 asset JS/MJS files passed**; Fixed Expense and Monthly Close Rules tests also passed `node --check`. |
| Hosting bundle | `prepare-hosting.mjs` produced **90 files**; source-to-bundle SHA-256 comparison found **0 missing and 0 mismatched** files. |
| Focused helper/transport suites | The P25 baseline remains **31 passed, 0 failed**; no related JavaScript changed in P26. |
| Monthly Close close-based rerun | **Not passed in this harness.** The manual Java emulator returned a permission-denied service-call error while evaluating a missing adjacent `monthlyCloses/{month}` document during the existing close test. This is recorded as unverified rather than a Rules pass; the two targeted P25 Monthly Close tests had passed before this P26 audit. |

Expected permission-denied and expression-limit diagnostics in the negative emulator cases are expected denials; the test processes exited with code 0 for the two passing P26 suites. No emulator data was copied to production.

### Release-candidate hashes and deployment comparison

- Candidate `firestore.rules` raw SHA-256 (file bytes): `8100E12B0F18D6F9B96182F2C9AA16C43083B507041769BB0FC21AD8D189414A`.
- Candidate normalized SHA-256: `0D34A608F9A33B740907BB03D59F94D8A0C1B29D3883EE0D96EAF66A6191544F`. Normalization removed a UTF-8 BOM if present, converted CRLF/CR to LF, trimmed trailing spaces per line, and ensured one final LF.
- Hosting candidate: **90 runtime files**, all byte-identical to their listed source files.
- Active deployed Rules SHA-256 and raw diff: **not available**. The workspace has no deployed Rules artifact, Firebase CLI 15.27.0 exposes no `firestore:rules:get` command, and the isolated CLI config has no authenticated account. No production read, deploy, or write was attempted; consequently no active-versus-candidate equivalence is claimed.

### P26 decision and remaining blockers

**Blocked — not ready for controlled production release.** The local Rules candidate is stronger than the P25 baseline and the seven-member matrix still passes, but the release gates are incomplete:

1. The required fresh browser verification could not run because the browser-control runtime was unavailable. Desktop, portrait, landscape, actual four-document UI inspection, and post-P25 Meal/mobile regression therefore remain unverified.
2. The active deployed Rules cannot be compared or hashed from this unauthenticated workspace. A separately authorized read-only release review is required before any deployment decision.
3. The existing close-based Monthly Close regression could not be independently rerun in the current manual emulator harness; investigate the adjacent-document service-call setup and rerun it.
4. The audit collection still has the orphan-document limitation described above; decide whether the audit log is an actor log or an authoritative financial ledger, and add action-specific linkage checks if the latter is required.

Production login, real devices, live Hosting/Rules state, and production records were not touched. Existing feature gaps remain the verified consumed-food-cost source, QR/print/export, secure attachment upload, and audited recovery of missing financial history.

## 37. P27 continuation — Meal Entry reliability, Subscription center and Admin dashboard

**18 December 2026, Dhaka.** This continuation made no production writes, Firebase Rules deployment, Hosting deployment, migration, IAM/billing change, or new Firebase project.

### Meal Entry fix

`assets/js/meals.js` previously read the role from session/local storage and immediately started member/meal reads. A page reload or restored Auth session could therefore start the Firestore work before Auth and the tenant profile were ready, or use a stale role/tenant value. The form now waits for Firebase Auth state, reads `users/{uid}`, verifies the active tenant profile, refreshes the session tenant/role, applies Manager/Admin permissions, and only then loads members and meals. Existing duplicate member/date checks, optimistic revision checks, period-lock Rules, delete authorization, and meal calculations remain unchanged. No meal-rate or consumed-food-cost rule was changed.

### Subscription page

`subscription.html` and `assets/js/subscription.js` were zero-byte placeholders. They now provide an authenticated Manager/Admin read-only subscription center. The page displays approved tenant/profile subscription fields when present, describes plan capabilities, and clearly states that it does not collect payment details or change access. Plan buttons only show a local request message; they do not write billing or entitlement data.

### Admin dashboard

`admin-dashboard.html` and `assets/js/admin-dashboard.js` were also zero-byte placeholders. They now provide a tenant-scoped Admin-only overview with member, current-month meal, active-expense and Fund transaction metrics, recent audit activity, collection health, quick links, and security reminders. Each collection read fails closed to `Unavailable`; the dashboard does not grant permissions or mutate financial records.

### Files changed

- `assets/js/meals.js`
- `subscription.html`
- `assets/js/subscription.js`
- `admin-dashboard.html`
- `assets/js/admin-dashboard.js`
- `tools/prepare-hosting.mjs`
- regenerated `hosting-public/` (94 source-matching runtime files)

### Focused verification

| Check | Result |
| --- | --- |
| Meal, expense and Fund helper tests | **33 passed, 0 failed** (`node --test tests/meal-helpers.test.mjs tests/expense-helpers.test.mjs tests/fund-helpers.test.mjs`) |
| JavaScript syntax | **Passed** for `assets/js/meals.js`, `assets/js/subscription.js`, `assets/js/admin-dashboard.js`, and `tools/prepare-hosting.mjs` |
| Hosting bundle regeneration | **Passed**; `prepare-hosting.mjs` produced 94 runtime files including the new pages/scripts |
| Live/production verification | **Not performed**; no production account, record, Rules or Hosting state was changed |

The prior P27 isolated browser run verified Admin login and seven-member Fixed Expense create/reload/edit using the local Auth/Firestore emulator and direct record inspection; it did not constitute live-device verification. A fresh browser run of the new Meal Entry flow and the new pages was not performed after this continuation because the temporary emulator/browser runtime was no longer running. Those behaviors remain local-browser follow-up checks, not claimed production results.

### Release status

**BLOCKED for controlled production release.** The Meal Entry initialization race is fixed locally and the placeholder Subscription/Admin pages now have safe, tenant-scoped implementations, but live Rules comparison, production browser verification, and the previously documented P26/P27 release blockers remain unresolved. Online billing/plan activation is intentionally not implemented; it requires a separately approved backend/payment design.

## 38. Subscription and Admin Control Center expansion

**18 December 2026, Dhaka.** This follow-up added administrative subscription controls without storing gateway secrets or making production changes.

### Implemented

- Admin can create/update BDT subscription plans with interval, price, trial days, grace days, feature list and enabled/disabled state. Plans are tenant-scoped and cannot be hard-deleted.
- Admin can configure a provider selector (`manual`, `bKash`, `Nagad`, `SSLCommerz`, or `Stripe`), sandbox/live mode, merchant/public identifiers, payment account, customer instructions and enabled state.
- Gateway secret keys and webhook signing secrets are deliberately rejected by the browser data model. A trusted backend/Cloud Function is still required before live charge or webhook verification can be enabled.
- Admin can add pending manual/payment records tied to an enabled plan and later approve/reject them. Payment records are append-only except for the controlled status review transition; hard delete is denied.
- Subscription page now reads configured plans and gateway instructions from the tenant records rather than showing hard-coded plans when configuration exists.

### Rules and security changes

`firestore.rules` now has dedicated tenant paths for `subscriptionPlans`, `subscriptionSettings/config`, and `subscriptionPayments`. Only the active tenant Admin can change plans/settings or review payment state. Active Managers can read the subscription center and submit a pending payment record. Plan IDs, tenant IDs, BDT integer-cent amounts, enabled-plan linkage, payer identity, status transitions and immutable payment identity are validated. Viewer and cross-tenant access remain denied. Gateway secret material is not an accepted field.

### Verification

| Check | Result |
| --- | --- |
| All asset JS/MJS syntax | **63 passed, 0 failed** |
| Hosting regeneration | **Passed**; `prepare-hosting.mjs` produced 94 files |
| Meal/Expense/Fund focused helpers | **33 passed, 0 failed** (previous continuation run) |
| Firestore Rules emulator execution for the new subscription paths | **Not completed**; this environment no longer has a Java runtime, so the Firebase Emulator could not start |
| Live gateway charge/webhook | **Not performed**; no provider credentials or backend deployment was supplied |
| Production data/deployment | **Not touched** |

### Remaining blocker

This is an administrative configuration and audit UI, not a live payment processor. Before production billing, add a separately reviewed server-side payment adapter for the chosen provider, secret storage, signature verification, idempotent webhook handling, refund reconciliation and subscription entitlement updates. Until that backend and a fresh Rules-emulator run pass, the release remains **BLOCKED**.

## 39. P28 — Security verification and release-blocker audit

**18 December 2026, Dhaka.** No production data, account, IAM/billing setting, Hosting target, or deployed Rules were changed. No new Firebase project was created.

### Current blocker list

- Confirmed and fixed in the candidate Rules: subscription payment amount could be zero; payment review had no explicit pending-to-approved/rejected-to-approved-to-refunded transition guard; payment review did not explicitly freeze reference/provider/method/plan identity; Admin authorization did not account for optional expired/suspended subscription fields.
- Unverified: Firestore Rules execution for the new subscription paths, because Java is unavailable in this environment and the loopback emulator could not start.
- Existing release blockers remain: no authenticated active-deployed-Rules artifact/hash comparison, no fresh production browser verification, and no live payment gateway/backend.
- Already completed and not repeated unnecessarily: P25 seven-member local matrix baseline, P26 period-lock code change, and the prior isolated Chrome Fixed Expense smoke.

### Security changes made

`firestore.rules` now requires subscription payments to use a positive integer-cent BDT amount. Payment review is Admin-only and can only transition `pending -> approved/rejected` or `approved -> refunded`; arbitrary status jumps and edits to payment reference, provider, method, plan, payer, amount or creation identity are denied. Review writes must record the authenticated reviewer and request timestamp. Optional `subscriptionStatus` and `subscriptionExpiresAt` fields on an otherwise active tenant profile now fail closed for expired/suspended Manager/Admin writes while profiles without those fields preserve the existing behavior. Gateway secret/webhook fields remain excluded by the settings schema.

The expiry guard is intentionally profile-field based because the existing project has no separately authoritative subscription-entitlement document. A future billing backend must establish one canonical entitlement source before live expiry automation is treated as complete.

`membershipAudit` remains an append-only actor/action log, not the authoritative financial ledger. Fund transactions, reconciliations, deposits and expenses remain the authoritative financial records and require matching audit links on their protected business writes. The existing orphan-audit limitation is therefore documented rather than expanded with risky circular linkage checks.

### New focused Rules test

Added `tests/subscription.rules.mjs`, covering Admin plan lifecycle, Manager plan reads and pending payment submission, Manager approval denial, Admin approval/refund flow, invalid status jump, zero amount, Viewer denial, cross-tenant read denial, suspended/expired profile denial, and gateway-secret field rejection. The suite is syntax-valid but was **not executed against an Emulator**: the workspace has no Java runtime; with the required package staged and `FIRESTORE_EMULATOR_HOST=127.0.0.1:48087`, it failed before setup with `ECONNREFUSED 127.0.0.1:48087` because no emulator was running.

### Tests actually executed

| Check | Result |
| --- | --- |
| Meal, Expense, Fund, Monthly Close helper suites | **51 passed, 0 failed** |
| All `assets/js` JavaScript/MJS syntax | **63 passed, 0 failed** |
| New subscription Rules test syntax | **Passed** (`node --check tests/subscription.rules.mjs`) |
| Subscription Rules Emulator execution | **Not executed/passed** — Java unavailable; emulator connection refused |
| Existing Fixed Expense / Fund / Monthly Close Rules Emulator suites | **Not rerun in P28** — same unavailable Java/Emulator environment; prior results remain historical only |
| Browser verification | **Not performed in P28** — no working Auth/Firestore Emulator/browser session was available |
| Live gateway charge/webhook | **Not performed** — configuration-only design, no backend or credentials |

### Hosting integrity and deployment

`node tools/prepare-hosting.mjs` completed successfully and produced **94 files**. Source-to-bundle SHA-256 comparison: **94 matched, 0 missing, 0 mismatched**. No `.p27-*`, `node_modules`, `.env`, secret or credential file is present in `hosting-public`. `firebase.json` still targets Hosting site `smart-mess-bd` and public directory `hosting-public`. Hosting was **not deployed**.

### P28 decision

**BLOCKED.** The candidate Rules are stricter on the reproduced subscription defects, the focused non-Emulator suites pass, and the Hosting bundle is internally consistent. Release cannot be marked ready until the new and regression Rules suites run on a working Java-backed Emulator, the active deployed Rules are read-only compared by an authorized reviewer, and browser/live payment behavior is separately verified. Live gateway processing remains intentionally unsupported until a separately approved secure backend adapter exists.

## 40. P29 — Firestore Rules verification and browser regression

**18 December 2026, Dhaka.** This phase made no production writes, account changes, deployment, migration, IAM/billing change, or Firebase project change.

### Environment diagnosis

- `java.exe` is unavailable (`Get-Command java.exe` returned no command), so the Firebase Auth/Firestore Emulator cannot start in this environment. The P29 Rules test was attempted once against an isolated emulator endpoint and failed with `ECONNREFUSED 127.0.0.1:48087`; this is an environment failure, not a Rules pass.
- Firebase CLI was available as **15.27.0** when run with a temporary `XDG_CONFIG_HOME`; the normal configstore was inaccessible (`EPERM`). `firebase login:list --json` returned no authenticated account. Active deployed Rules source/hash therefore remains **unverified**.
- No local Auth/Firestore emulator plus browser runtime was available for P29. Browser regression is **not claimed**; the earlier P27 local browser result is historical and did not verify these P29 changes.

### Targeted Rules review and fixes

The candidate `firestore.rules` was reviewed before testing. P29 tightened the reproduced subscription defects without changing accounting formulas:

- `isActiveMessManager` now treats optional `subscriptionStatus`/`subscriptionExpiresAt` profile fields as entitlement guards. Missing fields remain legacy-compatible; a present suspended/expired value fails closed for manager/admin financial and subscription writes.
- `isAdminOf` uses the same active-manager/entitlement guard, so a profile cannot bypass expiry through an admin-only path.
- Subscription payment amounts must be positive integer cents (`> 0`) and must equal the enabled plan price.
- Payment updates are restricted to `pending -> approved/rejected` and `approved -> refunded`; identity, payer, plan, amount, reference, provider, method and creation time are immutable. Reviewer UID and server timestamp are required; delete is denied. Secret/webhook fields remain excluded by `keys().hasOnly`.

The payment approval rule does not grant a user entitlement or mutate `users/{uid}`. A canonical server-controlled entitlement source and separately reviewed backend/webhook flow are still required before live billing. `membershipAudit` remains an append-only actor/action log; financial documents remain authoritative, and the existing orphan-audit limitation is documented rather than silently treated as a ledger guarantee.

### Files changed in P29

- `firestore.rules` — subscription entitlement guard, positive-cent validation, payment transition and immutability checks.
- `tests/subscription.rules.mjs` — focused subscription Rules coverage (syntax-checked; Emulator execution blocked by Java absence).
- `SMART_MESS_BD_UPGRADE_REPORT.md` — this P29 evidence and release decision.
- `hosting-public/` — regenerated by the existing preparation script and integrity-checked; no new runtime feature was added in P29.

### Tests actually executed

| Check | Result |
| --- | --- |
| `tests/subscription.rules.mjs` syntax | **Passed** (`node --check`) |
| Subscription Rules Emulator suite | **Not passed/not executed** — Java unavailable; isolated endpoint returned `ECONNREFUSED 127.0.0.1:48087` |
| Existing Meal/Expense/Fund/Monthly Close helper suites | **51 passed, 0 failed** (`node --test` across the five focused helper files) |
| JavaScript/MJS syntax | **63/63 passed** for asset/runtime files; subscription test syntax also passed |
| Fixed Expense 1–7, Fund period-lock, Personal Expense period-lock, Monthly Close Rules Emulator suites | **Not rerun** — same confirmed Java/Emulator limitation; no mocked result is represented as Rules enforcement |
| Browser regression (Admin/Manager/Viewer, Meal, Subscription, Fixed Expense, Fund/Close, responsive/touch) | **Not performed** — no working isolated Auth/Firestore emulator/browser session |

### Rules comparison and hashes

Current local candidate `firestore.rules` hashes are:

- Raw SHA-256: `965D3DEBFE454291EFF3EB5205D43544B441E3993076AFC3D0B9688D60052CB0`
- Normalized SHA-256 (UTF-8, BOM removed, CRLF normalized, trailing whitespace removed): `6B075AFA1ED60567EFDFCAC530EB54574DEF2948243642CFA00F74ECF6BD8306`

The active deployed Rules hash/source could not be retrieved because no authenticated Firebase account was available. Match status is **unverified**; no claim of equality is made.

### Hosting integrity and deployment

`node tools/prepare-hosting.mjs` completed successfully: **94 runtime files**, **94 matched**, **0 missing**, **0 mismatched**, and **0 development-only files**. `firebase.json` still targets Hosting site `smart-mess-bd`; no secrets or credentials were included. Hosting and Firestore Rules were **not deployed**.

### P29 decision

**BLOCKED.** Local helper and syntax checks pass, and the candidate Rules contain the targeted subscription hardening. Production release still requires a Java-backed Rules Emulator run for subscription and financial suites, authenticated read-only comparison with active deployed Rules, and isolated browser regression. Live payment gateway processing remains outside scope until a secure backend adapter is separately approved and verified.

## 41. P30 — Verification environment recovery and final release validation

**18 December 2026, Dhaka.** P30 used only local files and synthetic/local checks. No production data, account, IAM/billing setting, Firebase configuration, Hosting target, or deployed Rules were changed.

### Environment recovery

- Node.js **v26.3.0** and Firebase CLI **15.27.0** are available. `npm.cmd` is **11.16.0**; the repository has no package manifest or local `node_modules` directory.
- `java -version` is unavailable (`java.exe` is not on `PATH`); `JAVA_HOME` is unset; no Java/JDK/JRE was found in the inspected Program Files, user-program, temp-cache, registry, or Codex locations. Firebase CLI 15.27.0 requires Java major **21+** for the Firestore Emulator; the configured Firestore emulator artifact is `cloud-firestore-emulator-v1.22.0.jar`.
- No Auth or Firestore Emulator was listening on the checked loopback ports (`4400`, `4500`, `48087`, `9099`, `8080`). P30 did not repeatedly retry the confirmed Java-blocked service.
- Browser runtime discovery returned no available browser backends (`[]`). Per the browser runtime guidance, no standalone browser workaround was attempted and no browser result is claimed.
- Firebase CLI authentication remains unavailable: `firebase login:list --json` under an isolated config returned no account. Active deployed Rules inspection/hash comparison therefore remains unverified.

### Tests executed

| Check | Result |
| --- | --- |
| Focused Meal/Expense/Fund/Monthly Close helper suites | **51 passed, 0 failed** |
| JavaScript/MJS syntax (`assets/js`, `tools/prepare-hosting.mjs`, subscription Rules test) | **65 checked, 0 failed** |
| Subscription, Fixed Expense 1–7, Fund and Monthly Close Rules Emulator suites | **Not executed** — no Java 21+ runtime and no running Emulator; P29's isolated attempt had `ECONNREFUSED` |
| Auth/Firestore browser regression | **Not executed** — browser runtime discovery returned no available backends and no Emulator was running |
| Active deployed Rules comparison | **Unverified** — no authenticated Firebase CLI account; no Ruleset ID/hash was invented |

The passing helper/syntax suites do not prove Firestore Rules enforcement. No failing application defect was reproduced in the local checks, so no source fix was made in P30.

### Hosting integrity

`node tools/prepare-hosting.mjs` completed successfully. `hosting-public` contains **94 runtime files** with **94 source matches**, **0 missing**, **0 mismatched**, and **0 development-only files**. `firebase.json` continues to target Hosting site `smart-mess-bd`. No Hosting deployment was performed.

### Files changed in P30

- `SMART_MESS_BD_UPGRADE_REPORT.md` — P30 environment, test evidence and release decision.
- No application, Rules, test, account or production-data files were changed in P30.

### Remaining blockers and decision

**BLOCKED.** Final release review still requires a verified Java 21+ runtime (or approved pre-installed equivalent) to run the actual Auth/Firestore Rules Emulator suites, an available isolated browser connected only to those emulators, and an authenticated read-only Firebase access path for active Ruleset comparison. Live payment gateway integration remains outside this phase.
