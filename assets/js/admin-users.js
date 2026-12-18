import { auth, db } from "../../firebase/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, getDocs, limit, query, where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { doc, getDoc } from "../../firebase/tenant-data.js";

const state=document.getElementById("usersState"),content=document.getElementById("usersContent"),rows=document.getElementById("usersRows"),search=document.getElementById("usersSearch"),pageInfo=document.getElementById("usersPageInfo"),previous=document.getElementById("usersPrev"),next=document.getElementById("usersNext"),limitNote=document.getElementById("usersLimitNote");
const pageSize=20,fetchLimit=200;let accounts=[],page=1;
function showError(message){state.className="alert alert-danger";state.textContent=message;}
function cell(value){const node=document.createElement("td");node.textContent=value==null||value===""?"—":String(value);return node;}
function filtered(){const term=search.value.trim().toLowerCase();return term?accounts.filter(a=>[a.username,a.name,a.email,a.role,a.status,a.accountType].filter(Boolean).join(" ").toLowerCase().includes(term)):accounts;}
function render(){
 const list=filtered(),pages=Math.max(1,Math.ceil(list.length/pageSize));page=Math.min(page,pages);rows.replaceChildren();
 const visible=list.slice((page-1)*pageSize,page*pageSize);
 if(!visible.length){const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=5;td.textContent=accounts.length?"No accounts match this search.":"No accounts were found for this Mess.";tr.append(td);rows.append(tr);}
 else for(const account of visible){const tr=document.createElement("tr"),nameCell=document.createElement("td"),avatar=document.createElement("span"),name=document.createElement("span"),label=account.username||account.name||"Unnamed account";avatar.className="user-avatar";avatar.textContent=label.trim().charAt(0).toUpperCase()||"U";name.className="fw-semibold";name.textContent=label;nameCell.append(avatar,name);tr.append(nameCell,cell(account.email),cell(account.role||"user"),cell(account.status||"active"),cell(account.accountType||"legacy"));rows.append(tr);}
 pageInfo.textContent=`Page ${page} of ${pages} · ${list.length} account(s)`;previous.disabled=page<=1;next.disabled=page>=pages;
}
search.addEventListener("input",()=>{page=1;render();});previous.addEventListener("click",()=>{page=Math.max(1,page-1);render();});next.addEventListener("click",()=>{page++;render();});
onAuthStateChanged(auth,async user=>{
 if(!user){showError("Sign in with an approved administrator account.");return;}
 try{
  await user.reload();if(auth.currentUser?.uid!==user.uid||!user.emailVerified)throw new Error("A verified email is required.");
  const profileSnapshot=await getDoc(doc(db,"users",user.uid));if(!profileSnapshot.exists())throw new Error("Your tenant profile could not be verified.");
  const profile=profileSnapshot.data();if(profile.role!=="admin"||!["active","Active",undefined].includes(profile.status)||!profile.messId)throw new Error("This page is restricted to an active Mess Admin.");
  const accountQuery=query(collection(db,"users"),where("messId","==",profile.messId),limit(fetchLimit)),snapshot=await getDocs(accountQuery);
  if(auth.currentUser?.uid!==user.uid)return;
  accounts=snapshot.docs.map(item=>({id:item.id,...item.data()}));accounts.sort((a,b)=>String(a.username||a.email||"").localeCompare(String(b.username||b.email||"")));render();
  limitNote.textContent=accounts.length===fetchLimit?`Showing the first ${fetchLimit} matching Mess accounts. Contact support if the directory is larger.`:`Loaded ${accounts.length} Mess account(s).`;
  state.hidden=true;content.hidden=false;
 }catch(error){showError(error.message||"The Mess user directory could not be loaded.");}
});