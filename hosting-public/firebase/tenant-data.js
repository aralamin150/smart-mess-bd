import {
  addDoc,
  collection as firestoreCollection,
  deleteDoc,
  deleteField,
  doc as firestoreDoc,
  getDocs,
  getDocsFromServer,
  getDoc,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export {
  addDoc,
  deleteDoc,
  deleteField,
  getDocs,
  getDocsFromServer,
  getDoc,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch
};

export function currentMessId(){
  const messId =
    sessionStorage.getItem("messId") ||
    localStorage.getItem("messId");

  if(!messId){
    throw new Error("No mess is selected for this account.");
  }

  return messId;
}

export function collection(db, name, ...segments){
  if(name === "users"){
    return query(
      firestoreCollection(db, "users"),
      where("messId", "==", currentMessId())
    );
  }

  if(name === "messes"){
    return firestoreCollection(db, name, ...segments);
  }

  return tenantCollection(db, currentMessId(), name, ...segments);
}

export function doc(db, name, ...segments){
  if(name === "users" || name === "messes"){
    return firestoreDoc(db, name, ...segments);
  }

  return tenantDoc(db, currentMessId(), name, ...segments);
}

export function tenantCollection(db, messId, name, ...segments){
  if(typeof messId !== "string" || !messId.trim()){
    throw new Error("A mess ID is required for tenant data access.");
  }

  return firestoreCollection(db, "messes", messId, name, ...segments);
}

export function tenantDoc(db, messId, name, ...segments){
  if(typeof messId !== "string" || !messId.trim()){
    throw new Error("A mess ID is required for tenant data access.");
  }

  return firestoreDoc(db, "messes", messId, name, ...segments);
}

