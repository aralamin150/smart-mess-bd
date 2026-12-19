import { auth, db } from "../../firebase/firebase-config.js";
import {
  collection, doc, getDoc, getDocs, runTransaction, serverTimestamp
} from "../../firebase/tenant-data.js";
import { canManageExpenses } from "./expense-helpers.mjs";
import { publishMessNotification } from "./notifications.js";

const days = [
  ["Sunday", "রবিবার"], ["Monday", "সোমবার"], ["Tuesday", "মঙ্গলবার"],
  ["Wednesday", "বুধবার"], ["Thursday", "বৃহস্পতিবার"],
  ["Friday", "শুক্রবার"], ["Saturday", "শনিবার"]
];
const root = document.getElementById("bazarDutySchedule");
const status = document.getElementById("bazarDutyStatus");
const form = document.getElementById("bazarDutyForm");
const save = document.getElementById("saveBazarDuty");
const list = document.getElementById("bazarDutyDashboardList");
const todayLabel = document.getElementById("todayBazarDuty");
let members = [];
let assignments = {};
let manager = false;
let saving = false;
let scheduleRevision = 0;

function showStatus(message, kind = "info") {
  if (!status) return;
  status.hidden = false;
  status.className = `alert alert-${kind}`;
  status.textContent = message;
}
function safeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[c]));
}
function renderDashboard() {
  if (!list) return;
  list.replaceChildren();
  const today = days[new Date().getDay()];
  const current = assignments[today[0]];
  if (todayLabel) todayLabel.textContent = current?.memberName || "আজকের বাজার দায়িত্ব নির্ধারিত হয়নি";
  for (const [day, bn] of days) {
    const item = document.createElement("div");
    item.className = "d-flex justify-content-between align-items-center border-bottom py-2 gap-2";
    const dayName = document.createElement("strong");
    dayName.textContent = bn;
    const person = document.createElement("span");
    person.textContent = assignments[day]?.memberName || "নির্ধারিত নয়";
    item.append(dayName, person);
    list.append(item);
  }
}
function renderForm() {
  if (!form || !manager) return;
  form.replaceChildren();
  for (const [day, bn] of days) {
    const wrap = document.createElement("div");
    wrap.className = "col-12 col-md-6 col-lg-4";
    const label = document.createElement("label");
    label.className = "form-label";
    label.htmlFor = `duty-${day}`;
    label.textContent = bn;
    const select = document.createElement("select");
    select.className = "form-select";
    select.id = `duty-${day}`;
    select.disabled = !manager;
    select.add(new Option("দায়িত্বপ্রাপ্ত সদস্য নির্বাচন", ""));
    for (const member of members) select.add(new Option(member.name, member.id));
    select.value = assignments[day]?.memberId || "";
    select.addEventListener("change", () => {
      const member = members.find(x => x.id === select.value);
      assignments[day] = member
        ? { memberId: member.id, memberName: member.name }
        : { memberId: "", memberName: "" };
      renderDashboard();
    });
    wrap.append(label, select);
    form.append(wrap);
  }
  if (save) save.hidden = !manager;
}
async function initialize() {
  if (!root && !list) return;
  try {
    await auth.authStateReady();
    const user = auth.currentUser;
    if (!user?.emailVerified) throw new Error("লগইন যাচাই করা যায়নি।");
    const profile = (await getDoc(doc(db, "users", user.uid))).data();
    if (!profile || typeof profile.messId !== "string" || !profile.messId.trim()) {
      throw new Error("Mess profile যাচাই করা যায়নি।");
    }
    sessionStorage.setItem("messId", profile.messId);
    localStorage.setItem("messId", profile.messId);
    manager = canManageExpenses(profile, profile.messId);
    const scheduleSnapshot = await getDoc(doc(db, "bazarDutySchedules", "weekly"));
    if (manager) {
      const memberSnapshot = await getDocs(collection(db, "members"));
      members = memberSnapshot.docs.map(d => ({id:d.id, name:d.data().name}))
      .filter(m => typeof m.name === "string" && m.name.trim())
      .map(m => ({...m, name:m.name.trim()}))
      .sort((a,b)=>a.name.localeCompare(b.name));
    }
    if (scheduleSnapshot.exists()) {
      const stored = scheduleSnapshot.data();
      assignments = stored.assignments || {};
      scheduleRevision = Number.isSafeInteger(stored.revision) ? stored.revision : 0;
    }
    renderDashboard();
    if (form) form.hidden = !manager;
    renderForm();
    if (!manager && root) showStatus("শুধু Manager/Admin বাজার দায়িত্ব পরিবর্তন করতে পারবেন।", "secondary");
  } catch (error) {
    console.error("Bazar duty load failed:", error);
    showStatus(error.message || "বাজার দায়িত্ব লোড করা যায়নি।", "danger");
  }
}
if (save) save.addEventListener("click", async () => {
  if (!manager || saving) return;
  saving = true;
  save.disabled = true;
  try {
    const previousAssignments = { ...assignments };
    const clean = {};
    for (const [day] of days) {
      const value = assignments[day];
      clean[day] = value?.memberId && value?.memberName
        ? {memberId:value.memberId, memberName:value.memberName}
        : {memberId:"", memberName:""};
    }
    const scheduleRef = doc(db, "bazarDutySchedules", "weekly");
    let nextRevision = 0;
    await runTransaction(db, async transaction => {
      const liveSnapshot = await transaction.get(scheduleRef);
      const liveRevision = liveSnapshot.exists() && Number.isSafeInteger(liveSnapshot.data().revision)
        ? liveSnapshot.data().revision : 0;
      if (liveRevision !== scheduleRevision) {
        throw new Error("অন্য Manager দায়িত্ব পরিবর্তন করেছেন। নতুন তালিকা লোড করে আবার চেষ্টা করুন।");
      }
      nextRevision = liveRevision + 1;
      transaction.set(scheduleRef, {
        assignments: clean, revision: nextRevision,
        updatedBy: auth.currentUser.uid, updatedAt: serverTimestamp()
      });
    });
    assignments = clean;
    scheduleRevision = nextRevision;
    const alerts = [];
    for (const [day, bn] of days) {
      const next = clean[day];
      const previous = previousAssignments[day];
      if (!next.memberId || next.memberId === previous?.memberId) continue;
      const assignedMember = members.find(member => member.id === next.memberId);
      if (assignedMember?.authUid) {
        alerts.push(publishMessNotification({
          recipientUid: assignedMember.authUid,
          type: "bazar_duty",
          priority: "normal",
          title: "বাজার দায়িত্ব পরিবর্তন",
          message: `${bn} বাজারের দায়িত্ব আপনার নামে দেওয়া হয়েছে।`,
          sourceId: `duty_${day}_r${nextRevision}`
        }));
      }
    }
    const outcomes = await Promise.allSettled(alerts);
    const failedAlerts = outcomes.filter(item => item.status === "rejected").length;
    showStatus(
      failedAlerts
        ? `দায়িত্ব সংরক্ষণ হয়েছে; ${failedAlerts}টি সদস্য নোটিফিকেশন পাঠানো যায়নি।`
        : "সাপ্তাহিক বাজার দায়িত্ব সংরক্ষণ হয়েছে।",
      failedAlerts ? "warning" : "success"
    );
    renderDashboard();
  } catch (error) {
    console.error("Bazar duty save failed:", error);
    showStatus(error.message || "সংরক্ষণ করা যায়নি।", "danger");
  } finally {
    saving = false;
    save.disabled = false;
  }
});
void initialize();
