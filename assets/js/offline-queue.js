const DATABASE_NAME = "smart-mess-offline";
const STORE_NAME = "mealWrites";
const BAZAAR_STORE = "bazaarWrites";
let databasePromise;

function openDatabase() {
  if (!("indexedDB" in globalThis)) return Promise.reject(new Error("এই ব্রাউজারে নিরাপদ Offline Queue সমর্থিত নয়।"));
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, 2);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "operationId" });
        }
        if (!db.objectStoreNames.contains(BAZAAR_STORE)) {
          db.createObjectStore(BAZAAR_STORE, { keyPath: "operationId" });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          databasePromise = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error || new Error("Offline Queue খোলা যায়নি।"));
    }).catch(error => {
      // Do not permanently cache a rejected open promise after a transient failure.
      databasePromise = null;
      throw error;
    });
  }
  return databasePromise;
}

async function storeRequest(mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, mode);
    const store = transaction.objectStore(STORE_NAME);
    let result;
    try { result = operation(store); } catch (error) { reject(error); return; }
    transaction.oncomplete = () => resolve(result?.result);
    transaction.onerror = () => reject(transaction.error || new Error("Offline Queue সংরক্ষণ ব্যর্থ।"));
    transaction.onabort = () => reject(transaction.error || new Error("Offline Queue transaction বাতিল হয়েছে।"));
  });
}

export async function queueMealEntry({ messId, uid, targetId, data }) {
  if (![messId, uid, targetId].every(value => typeof value === "string" && value.trim())) {
    throw new Error("Offline meal entry needs a verified Mess, user and record ID.");
  }
  const operationId = JSON.stringify([messId, uid, targetId]);
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    let outcome;
    let failure;
    const get = store.get(operationId);
    get.onsuccess = () => {
      const existing = get.result;
      if (existing) {
        if (existing.status === "conflict" || JSON.stringify(existing.data) !== JSON.stringify(data)) {
          failure = new Error("এই দিনের একটি Meal Entry ইতিমধ্যে Sync-এর অপেক্ষায় আছে। আগে সেটি Sync করুন।");
          transaction.abort();
          return;
        }
        outcome = existing;
        return;
      }
      outcome = {
        operationId, messId, uid, targetId, data,
        status: "pending", createdAt: new Date().toISOString(), lastError: ""
      };
      store.add(outcome);
    };
    get.onerror = () => {
      failure = get.error || new Error("Offline Queue পড়া যায়নি।");
      transaction.abort();
    };
    transaction.oncomplete = () => resolve(outcome);
    transaction.onerror = () => reject(failure || transaction.error || new Error("Offline Queue সংরক্ষণ ব্যর্থ।"));
    transaction.onabort = () => reject(failure || transaction.error || new Error("Offline Queue transaction বাতিল হয়েছে।"));
  });
}

export async function listPendingMealEntries(messId, uid) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result.filter(item =>
      item.messId === messId && item.uid === uid
    ));
    request.onerror = () => reject(request.error || new Error("Pending Meal Entry পড়া যায়নি।"));
  });
}

export async function removePendingMealEntry(operationId) {
  return storeRequest("readwrite", store => store.delete(operationId));
}

export async function markPendingMealConflict(operationId, message) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(operationId);
    request.onsuccess = () => {
      if (!request.result) return;
      store.put({ ...request.result, status: "conflict", lastError: String(message || "Needs review") });
    };
    request.onerror = () => reject(request.error || new Error("Pending status update failed."));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Pending status update failed."));
  });
}


export async function queueBazaarBill({ messId, uid, operationId, bill }) {
  if (![messId, uid, operationId].every(value => typeof value === "string" && value.trim())) {
    throw new Error("Offline bazar bill needs a verified Mess, user and operation ID.");
  }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(BAZAAR_STORE, "readwrite");
    const store = transaction.objectStore(BAZAAR_STORE);
    let outcome;
    let failure;
    const get = store.get(operationId);
    get.onsuccess = () => {
      const existing = get.result;
      if (existing) {
        if (existing.status === "conflict" || JSON.stringify(existing.bill) !== JSON.stringify(bill)) {
          failure = new Error("এই বাজারের বিলটি ইতিমধ্যে Queue-তে আছে বা যাচাই প্রয়োজন।");
          transaction.abort();
          return;
        }
        outcome = existing;
        return;
      }
      outcome = {
        operationId, messId, uid, bill,
        status: "pending", createdAt: new Date().toISOString(), lastError: ""
      };
      store.add(outcome);
    };
    get.onerror = () => {
      failure = get.error || new Error("Offline Bazar Queue পড়া যায়নি।");
      transaction.abort();
    };
    transaction.oncomplete = () => resolve(outcome);
    transaction.onerror = () => reject(failure || transaction.error || new Error("Offline Bazar Queue সংরক্ষণ ব্যর্থ।"));
    transaction.onabort = () => reject(failure || transaction.error || new Error("Offline Bazar Queue transaction বাতিল হয়েছে।"));
  });
}

export async function listPendingBazaarBills(messId, uid) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(BAZAAR_STORE, "readonly");
    const request = transaction.objectStore(BAZAAR_STORE).getAll();
    request.onsuccess = () => resolve(request.result.filter(item =>
      item.messId === messId && item.uid === uid
    ));
    request.onerror = () => reject(request.error || new Error("Pending Bazar Bill পড়া যায়নি।"));
  });
}

export async function removePendingBazaarBill(operationId) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(BAZAAR_STORE, "readwrite");
    transaction.objectStore(BAZAAR_STORE).delete(operationId);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Pending Bazar Bill মুছতে ব্যর্থ।"));
  });
}

export async function markPendingBazaarConflict(operationId, message) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(BAZAAR_STORE, "readwrite");
    const store = transaction.objectStore(BAZAAR_STORE);
    const request = store.get(operationId);
    request.onsuccess = () => {
      if (request.result) store.put({ ...request.result, status: "conflict", lastError: String(message || "Needs review") });
    };
    request.onerror = () => reject(request.error || new Error("Pending Bazar status update failed."));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Pending Bazar status update failed."));
  });
}
