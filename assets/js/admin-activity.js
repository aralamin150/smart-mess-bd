import { auth, db } from "../../firebase/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc, getDocs, limit, orderBy, query, tenantCollection } from "../../firebase/tenant-data.js";
import { collection as rootCollection } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const state = document.getElementById("activityState");
const content = document.getElementById("activityContent");
const rows = document.getElementById("activityRows");
const search = document.getElementById("activitySearch");
const pageInfo = document.getElementById("activityPageInfo");
const previous = document.getElementById("activityPrev");
const next = document.getElementById("activityNext");
const pageSize = 15;
let events = [];
let page = 1;

function showError(message){
  state.className = "alert alert-danger";
  state.textContent = message;
}

function displayDate(value){
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString() : "—";
}

function makeCell(value, className = ""){
  const cell = document.createElement("td");
  if(className) cell.className = className;
  cell.textContent = value == null || value === "" ? "—" : String(value);
  return cell;
}

function filteredEvents(){
  const term = search.value.trim().toLowerCase();
  if(!term) return events;
  return events.filter((item)=>{
    const searchable = [item.action,item.actorUid,item.actorRole,item.recordId,item.targetMemberId,item.targetUid,item.targetInvitationId,item.recordType]
      .filter(Boolean).join(" ").toLowerCase();
    return searchable.includes(term);
  });
}

function render(){
  const filtered = filteredEvents();
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  page = Math.min(page, pageCount);
  const visible = filtered.slice((page - 1) * pageSize, page * pageSize);
  rows.replaceChildren();

  if(!visible.length){
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 4;
    cell.textContent = events.length ? "No activity matches this search." : "No audited activity is available.";
    row.append(cell);
    rows.append(row);
  }else{
    for(const item of visible){
      const row = document.createElement("tr");
      const action = makeCell(item.action || item.recordType || "Activity", "activity-action");
      const actor = makeCell([item.actorUid, item.actorRole].filter(Boolean).join(" · "));
      const record = makeCell(item.recordId || item.targetMemberId || item.targetInvitationId || item.targetUid || "—");
      const time = makeCell(displayDate(item.createdAt));
      row.append(action, actor, record, time);
      rows.append(row);
    }
  }

  pageInfo.textContent = `Page ${page} of ${pageCount} · ${filtered.length} event(s)`;
  previous.disabled = page <= 1;
  next.disabled = page >= pageCount;
}

search.addEventListener("input", ()=>{ page = 1; render(); });
previous.addEventListener("click", ()=>{ page = Math.max(1, page - 1); render(); });
next.addEventListener("click", ()=>{ page += 1; render(); });

onAuthStateChanged(auth, async(user)=>{
  if(!user){ showError("Sign in with an approved administrator account."); return; }
  try{
    await user.reload();
    if(auth.currentUser?.uid !== user.uid || !user.emailVerified){
      throw new Error("A verified email is required.");
    }
    const profileSnapshot = await getDoc(doc(db, "users", user.uid));
    if(!profileSnapshot.exists()) throw new Error("Your tenant profile could not be verified.");
    const profile = profileSnapshot.data();
    const tokenResult = await user.getIdTokenResult(true);
    const globalAdmin = tokenResult.claims.globalAdmin === true;
    if(globalAdmin){
      document.querySelectorAll('[id="adminDashboardMenu"]').forEach((item)=>item.classList.remove("d-none"));
      sessionStorage.setItem("userRole","admin");
    }
    if(!globalAdmin && (profile.role !== "admin" || !["active","Active",undefined].includes(profile.status) || !profile.messId)){
      throw new Error("This page is restricted to an active Mess Admin.");
    }
    const activeMessId = globalAdmin ? (sessionStorage.getItem("globalAdminMessId") || profile.messId) : profile.messId;
    if(globalAdmin){ sessionStorage.setItem("messId", activeMessId); sessionStorage.setItem("userRole", "admin"); }

    const activityQuery = query(
      tenantCollection(db, activeMessId, "membershipAudit"),
      orderBy("createdAt", "desc"),
      limit(100)
    );
    const permissionAuditQuery = query(
      tenantCollection(db, activeMessId, "userPermissionAudit"),
      orderBy("createdAt", "desc"),
      limit(100)
    );
    const globalAuditPromise = globalAdmin
      ? getDocs(query(rootCollection(db, "globalAdminAudit"), orderBy("createdAt", "desc"), limit(100)))
      : Promise.resolve({ docs: [] });
    const [snapshot, permissionSnapshot, globalAuditSnapshot] = await Promise.all([
      getDocs(activityQuery), getDocs(permissionAuditQuery), globalAuditPromise
    ]);
    if(auth.currentUser?.uid !== user.uid) return;
    events = [
      ...snapshot.docs.map((item)=>({ id:item.id, ...item.data() })),
      ...permissionSnapshot.docs.map((item)=>({ id:item.id, recordType:"permission", ...item.data() })),
      ...globalAuditSnapshot.docs.map((item)=>({ id:item.id, recordType:"global_admin", ...item.data() }))
    ].sort((a,b)=>{
      const time = value => value?.toMillis ? value.toMillis() : value instanceof Date ? value.getTime() : 0;
      return time(b.createdAt) - time(a.createdAt);
    }).slice(0,100);
    render();
    state.hidden = true;
    content.hidden = false;
  }catch(error){
    showError(error.message || "Activity history could not be loaded.");
  }
});
