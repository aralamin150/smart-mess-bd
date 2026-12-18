import { auth, db } from "../../firebase/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  doc,
  tenantDoc,
  where
} from "../../firebase/tenant-data.js";

const list = document.getElementById("notificationList");
const count = document.getElementById("notificationCount");
const bellCount = document.getElementById("notificationBellCount");
const refreshButton = document.getElementById("refreshNotifications");
const markAllButton = document.getElementById("markAllNotificationsRead");
let latestNotifications = [];
let loading = false;

export function makeNotificationSourceId(prefix, value) {
  if (typeof prefix !== "string" || !/^[A-Za-z0-9_-]{1,20}$/.test(prefix)) {
    throw new Error("Invalid notification source prefix.");
  }
  let hashA = 2166136261;
  let hashB = 0x9e3779b9;
  for (const character of String(value ?? "")) {
    const code = character.charCodeAt(0);
    hashA = Math.imul(hashA ^ code, 16777619);
    hashB = Math.imul(hashB ^ code, 2246822519);
  }
  return prefix + "_" +
    (hashA >>> 0).toString(16).padStart(8, "0") +
    (hashB >>> 0).toString(16).padStart(8, "0");
}

const labels = {
  bazar_duty: "Bazar duty",
  bazar_expense: "Bazar expense",
  fund_low: "Low fund balance",
  fund_due: "Member due",
  fund_deposit: "Fund deposit",
  meal_reminder: "Meal entry reminder",
  monthly_close: "Monthly closing",
  sync_status: "Offline sync",
  system: "System notice"
};

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function render(items) {
  latestNotifications = items;
  if (!list) return;
  list.replaceChildren();
  const unread = items.filter(item => !item.readAt).length;
  if (count) count.textContent = String(unread);
  if (bellCount) bellCount.textContent = String(unread);
  if (!items.length) {
    list.append(element("p", "notification-empty", "কোনো নোটিফিকেশন নেই।"));
    return;
  }
  for (const item of items) {
    const card = element("article", `notification-item ${item.readAt ? "is-read" : "is-unread"}`);
    const heading = element("div", "notification-heading");
    heading.append(
      element("strong", "", item.title || labels[item.type] || "Mess notification"),
      element("span", `notification-priority priority-${["critical","high","normal","info"].includes(item.priority) ? item.priority : "info"}`, item.priority || "info")
    );
    card.append(heading);
    card.append(element("p", "notification-message", item.message || ""));
    card.append(element("small", "notification-meta",
      [labels[item.type] || "Notice", item.createdAt?.toDate?.().toLocaleString("en-BD") || "সময় অনুপলব্ধ"].join(" • ")
    ));
    if (!item.readAt && item.id) {
      const button = element("button", "btn btn-sm btn-outline-primary mt-2", "পড়া হয়েছে");
      button.type = "button";
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          await updateDoc(doc(db, "notifications", item.id), {
            readAt: serverTimestamp(),
            readBy: auth.currentUser.uid
          });
          await loadNotifications();
        } catch (error) {
          button.disabled = false;
          console.error("Notification read update failed:", error);
        }
      });
      card.append(button);
    }
    list.append(card);
  }
}

export async function loadNotifications() {
  if (!list || loading || !auth.currentUser) return;
  loading = true;
  const uid = auth.currentUser.uid;
  try {
    const snapshot = await getDocs(query(
      collection(db, "notifications"),
      where("recipientUid", "==", uid),
      orderBy("createdAt", "desc"),
      limit(30)
    ));
    if (auth.currentUser?.uid !== uid) return;
    const items = snapshot.docs.map(entry => ({ ...entry.data(), id: entry.id }))
      .filter(item => item.recipientUid === uid);
    render(items);
  } catch (error) {
    console.error("Notification load failed:", error);
    list.replaceChildren(element("p", "notification-empty", "নোটিফিকেশন লোড করা যায়নি।"));
  } finally {
    loading = false;
  }
}

// Manager-only publishing API. Firestore Rules independently enforce tenant,
// actor, recipient and payload validation; this client helper is not a trust boundary.
export async function publishMessNotification({
  recipientUid, type, priority = "normal", title, message, sourceId = null
}) {
  if (!auth.currentUser?.uid) throw new Error("Sign in is required.");
  if (typeof recipientUid !== "string" || !recipientUid.trim()) throw new Error("A recipient is required.");
  if (!Object.hasOwn(labels, type)) throw new Error("Unsupported notification type.");
  if (!["critical", "high", "normal", "info"].includes(priority)) throw new Error("Unsupported priority.");
  if (typeof title !== "string" || !title.trim() || title.length > 120) throw new Error("A valid title is required.");
  if (typeof message !== "string" || !message.trim() || message.length > 500) throw new Error("A valid message is required.");
  if (typeof sourceId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(sourceId)) {
    throw new Error("A stable sourceId is required for duplicate prevention.");
  }
  const actorProfile = await getDoc(doc(db, "users", auth.currentUser.uid));
  if(!actorProfile.exists()) throw new Error("The notification actor profile could not be verified.");
  const actorMessId = actorProfile.data().messId;
  if(typeof actorMessId !== "string" || !actorMessId.trim()) throw new Error("The notification actor Mess could not be verified.");
  const settingsSnapshot = await getDoc(tenantDoc(db, actorMessId, "settings", "mess_settings"));
  const preferences = settingsSnapshot.exists() ? settingsSnapshot.data() : {};
  const preferenceKey = ({
    bazar_duty: "notifyBazarDuty",
    bazar_expense: "notifyBazarExpense",
    fund_low: "notifyFundAlerts",
    fund_due: "notifyFundAlerts",
    fund_deposit: "notifyFundAlerts",
    meal_reminder: "notifyMealReminder",
    monthly_close: "notifyMonthlyClose",
    sync_status: "notifySystem",
    system: "notifySystem"
  })[type];
  if(preferenceKey && preferences[preferenceKey] === false) return null;
  const notificationId = `${type}_${recipientUid}_${sourceId}`;
  const reference = doc(db, "notifications", notificationId);
  const existing = await getDoc(reference);
  if (existing.exists()) return reference;
  const payload = {
    recipientUid, actorUid: auth.currentUser.uid, type, priority,
    title: title.trim(), message: message.trim(), sourceId,
    readAt: null, readBy: null, createdAt: serverTimestamp()
  };
  try {
    await setDoc(reference, payload);
  } catch (error) {
    // Concurrent retries may race to create the same deterministic ID.
    const afterRace = await getDoc(reference);
    if (!afterRace.exists()) throw error;
  }
  return reference;
}

if (refreshButton) refreshButton.addEventListener("click", loadNotifications);
if (markAllButton) markAllButton.addEventListener("click", async () => {
  if (!auth.currentUser || !latestNotifications.some(item => !item.readAt)) return;
  markAllButton.disabled = true;
  try {
    const batch = writeBatch(db);
    for (const item of latestNotifications) {
      if (!item.readAt && item.id) batch.update(doc(db, "notifications", item.id), {
        readAt: serverTimestamp(), readBy: auth.currentUser.uid
      });
    }
    await batch.commit();
    await loadNotifications();
  } catch (error) {
    console.error("Mark all notifications read failed:", error);
  } finally {
    markAllButton.disabled = false;
  }
});
onAuthStateChanged(auth, async user => {
  if (!user) {
    if (list) render([]);
    return;
  }
  if (!list) return;
  try {
    const profileSnapshot = await getDoc(doc(db, "users", user.uid));
    if (auth.currentUser?.uid !== user.uid || !profileSnapshot.exists()) return;
    const messId = profileSnapshot.data().messId;
    if (typeof messId !== "string" || !messId.trim()) return;
    sessionStorage.setItem("messId", messId);
    localStorage.setItem("messId", messId);
    await loadNotifications();
  } catch (error) {
    console.error("Notification account initialization failed:", error);
  }
});
