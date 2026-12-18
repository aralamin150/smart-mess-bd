import { app, auth, db } from "../../firebase/firebase-config.js";
import { managerRegistrationError, managerRegistrationMessage, registerMessManager } from "./manager-registration.js";
import {
  createUserWithEmailAndPassword,
  getAuth,
  sendEmailVerification,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getApps,
  initializeApp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  collection, deleteDoc, doc, getDocFromServer, getDocs, getFirestore, query, setDoc, where
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const userCreationApp = getApps().find(
  (firebaseApp)=>firebaseApp.name === "user-management"
) || initializeApp(app.options, "user-management");
const userCreationAuth = getAuth(userCreationApp);

const userForm = document.getElementById("userForm");
const userTable = document.getElementById("userTable");
const searchUser = document.getElementById("searchUser");
const roleField = document.getElementById("role");
const messNameField = document.getElementById("messNameField");
const messNameInput = document.getElementById("messName");
let tenantUsers;

async function loadAdministratorProfile(user){
  const profile = (await getDocFromServer(doc(db, "users", user.uid))).data();
  const status = profile && Object.hasOwn(profile, "status") ? profile.status : "active";
  if(auth.currentUser?.uid !== user.uid || profile?.role !== "admin"
    || !["active", "Active"].includes(status) || !profile.messId){
    return null;
  }
  return profile;
}

roleField.addEventListener("change", ()=>{
  const isNewMessManager = roleField.value === "mess_manager";
  messNameField.classList.toggle("d-none", !isNewMessManager);
  messNameInput.required = isNewMessManager;
});

userForm.addEventListener("submit", async(event)=>{
  event.preventDefault();

  const username = document.getElementById("username").value.trim();
  const email = document.getElementById("email").value.trim().toLowerCase();
  const password = document.getElementById("password").value;
  const selectedRole = roleField.value;
  const isNewMessManager = selectedRole === "mess_manager";
  const messName = messNameInput.value.trim();

  if(!username || !email || !password || !selectedRole ||
     (isNewMessManager && !messName)){
    showToast("Fill all required fields", "error");
    return;
  }

  if(selectedRole === "viewer"){
    showToast("Members must be invited from Member Management.", "error");
    return;
  }
  const submitButton = userForm.querySelector('button[type="submit"]');
  if(submitButton.disabled){
    return;
  }
  submitButton.disabled = true;

  try{
    await auth.authStateReady();
    const administrator = auth.currentUser;
    await administrator?.reload();
    if(!administrator?.emailVerified){
      showToast("ইমেইল যাচাই করা অ্যাডমিন অ্যাকাউন্ট দিয়ে সাইন ইন করুন।", "error");
      return;
    }
    const administratorProfile = await loadAdministratorProfile(administrator);
    if(!administratorProfile){
      showToast("শুধু সক্রিয় মেস অ্যাডমিন অ্যাকাউন্ট তৈরি করতে পারেন।", "error");
      return;
    }

    if(isNewMessManager){
      const result = await registerMessManager(userCreationAuth, getFirestore(userCreationApp), {
        email, password, managerName: username, messName
      });
      showToast(managerRegistrationMessage(result), result.verificationError ? "error" : "success");
    }else{
      const { user } = await createUserWithEmailAndPassword(userCreationAuth, email, password);
      await setDoc(doc(db, "users", user.uid), {
        username,
        email: user.email,
        role: selectedRole,
        status: "active",
        messId: administratorProfile.messId,
        accountType: "user",
        createdAt: new Date().toISOString()
      });
      try{
        await sendEmailVerification(user);
        showToast("User Created Successfully");
      }catch{
        showToast("Account created, but verification email could not be sent. Please ask the user to sign in and retry.", "error");
      }
    }

    userForm.reset();
    messNameField.classList.add("d-none");
    messNameInput.required = false;
  }catch(error){
    showToast(isNewMessManager ? managerRegistrationError(error) : "Failed To Create User", "error");
    return;
  }finally{
    try{
      await signOut(userCreationAuth);
    }catch{
      showToast("নিবন্ধন সেশন বন্ধ করা যায়নি। পেজটি আবার খুলুন।", "error");
    }
    submitButton.disabled = false;
  }
  await loadUsers();
});

async function loadUsers(){
  if(!tenantUsers){
    return;
  }
  userTable.innerHTML = "";

  try{
    const userSnapshot = await getDocs(tenantUsers);

    const searchValue = searchUser.value.trim().toLowerCase();

    userSnapshot.forEach((userDoc)=>{
      const data = userDoc.data();
      const username = data.username || "";

      if(searchValue && !username.toLowerCase().includes(searchValue)){
        return;
      }

      const roleBadge = data.role === "admin"
        ? '<span class="badge bg-danger">Admin</span>'
        : data.accountType === "mess_manager"
          ? '<span class="badge bg-success">Mess Manager</span>'
          : data.role === "manager"
            ? '<span class="badge bg-warning text-dark">Manager</span>'
            : data.role === "viewer"
              ? '<span class="badge bg-primary">Member</span>'
              : '<span class="badge bg-secondary">User</span>';

      userTable.innerHTML += `
        <tr>
          <td>
            <div class="d-flex align-items-center gap-2">
              <div style="width:40px;height:40px;border-radius:50%;background:#008f4c;color:white;display:flex;justify-content:center;align-items:center;font-weight:bold;">
                ${(username || "U").charAt(0).toUpperCase()}
              </div>
              ${username}
            </div>
          </td>
          <td>${data.email || ""}</td>
          <td>${roleBadge}</td>
          <td><span class="badge bg-success">${data.status || "Active"}</span></td>
          <td>
            <button class="btn btn-warning btn-sm me-1"
              onclick="toggleUserStatus('${userDoc.id}')">Disable</button>
            <button class="btn btn-danger btn-sm"
              onclick="deleteUser('${userDoc.id}')">Delete</button>
          </td>
        </tr>
      `;
    });
  }catch(error){
    console.error(error);
    showToast(error.message || "Failed To Load Users", "error");
  }
}

if(searchUser){
  searchUser.addEventListener("input", loadUsers);
}

window.toggleUserStatus = ()=>{
  alert("Disable Feature Coming Soon");
};

window.deleteUser = async(uid)=>{
  if(!confirm("Delete this user?")){
    return;
  }

  try{
    await deleteDoc(doc(db, "users", uid));
    showToast("User Deleted Successfully");
    await loadUsers();
  }catch(error){
    console.error(error);
    showToast(error.message || "Failed To Delete User", "error");
  }
};

try{
  await auth.authStateReady();
  const administrator = auth.currentUser;
  if(!administrator?.emailVerified){
    window.location.replace("../../login.html");
  }else{
    const profile = await loadAdministratorProfile(administrator);
    if(!profile){
      window.location.replace("../../dashboard.html");
    }else{
      tenantUsers = query(collection(db, "users"), where("messId", "==", profile.messId));
      await loadUsers();
    }
  }
}catch(error){
  console.error(error);
  showToast("Failed To Verify Administrator Access", "error");
}
