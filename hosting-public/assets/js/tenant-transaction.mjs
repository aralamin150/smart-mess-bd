import { decodeFields } from "./monthly-close-store.mjs";

function encode(value){
  if(value === null) return { nullValue:null };
  if(typeof value === "string") return { stringValue:value };
  if(typeof value === "boolean") return { booleanValue:value };
  if(Number.isSafeInteger(value)) return { integerValue:String(value) };
  if(typeof value === "number" && Number.isFinite(value) && !Number.isInteger(value)){
    return { doubleValue:value };
  }
  if(Array.isArray(value)) return { arrayValue:{ values:value.map(encode) } };
  if(value && Object.getPrototypeOf(value) === Object.prototype){
    return { mapValue:{ fields:Object.fromEntries(
      Object.entries(value).map(([key, field])=>[key, encode(field)])
    ) } };
  }
  throw new Error("The write contains an unsupported Firestore value.");
}

// The browser SDK can read documents in a transaction, but it cannot run a collection query in one.
export async function runTenantTransaction({ db, user, messId, timestamp, operation }, prepare){
  const { databaseId, settings } = db.toJSON();
  const origin = settings.host === "firestore.googleapis.com" && settings.ssl
    ? "https://firestore.googleapis.com"
    : /^127\.0\.0\.1:\d+$/.test(settings.host) && !settings.ssl
      ? `http://${settings.host}`
      : null;
  if(!origin || !user?.emailVerified || !messId || messId.includes("/")){
    throw new Error("A verified session and a recognized Firestore endpoint are required.");
  }
  const root = `projects/${databaseId.projectId}/databases/${databaseId.database}/documents`;
  const tenantPath = `messes/${messId}/`;
  const tenantName = `${root}/${tenantPath}`;
  const endpoint = `${origin}/v1/${root}`;
  const token = await user.getIdToken();

  async function request(path, body){
    const response = await fetch(endpoint + path, {
      method:"POST",
      redirect:"error",
      headers:{ Authorization:`Bearer ${token}`, "Content-Type":"application/json" },
      body:JSON.stringify(body)
    });
    const result = await response.json();
    if(!response.ok || result.error){
      const status = result.error?.status || response.status;
      if(status === "ABORTED"){
        throw new Error(`The ${operation} data changed during this operation. Reload and review before retrying.`);
      }
      throw new Error(`Firestore could not complete the ${operation} operation (${status}).`);
    }
    return result;
  }

  function documentName(ref){
    if(ref.firestore !== db || !ref.path.startsWith(tenantPath) ||
      ref.path.slice(tenantPath.length).split("/").length !== 2){
      throw new Error("Invalid tenant document path.");
    }
    return `${root}/${ref.path}`;
  }

  const { transaction } = await request(":beginTransaction", {
    options:{ readWrite:{ concurrencyMode:"OPTIMISTIC" } }
  });
  if(!transaction) throw new Error(`Firestore could not start the ${operation} transaction.`);
  const writes = [];

  async function get(ref){
    const name = documentName(ref);
    const result = await request(":batchGet", { documents:[name], transaction });
    if(Array.isArray(result) && result.length === 1){
      if(result[0].found?.name === name) return decodeFields(result[0].found.fields);
      if(result[0].missing === name) return null;
    }
    throw new Error("Firestore returned an invalid document response.");
  }

  async function getCollectionData(collectionId){
    if(!/^[A-Za-z][A-Za-z0-9]*$/.test(collectionId)){
      throw new Error("Invalid tenant collection.");
    }
    const result = await request(`/messes/${encodeURIComponent(messId)}:runQuery`, {
      transaction,
      structuredQuery:{ from:[{ collectionId }] }
    });
    if(!Array.isArray(result) || !result.length || result.some((row)=>row.error)){
      throw new Error("Firestore did not return the complete collection.");
    }
    return result.filter((row)=>row.document).map(({ document })=>{
      if(!document.name.startsWith(`${tenantName}${collectionId}/`)){
        throw new Error("Firestore returned a record outside the requested tenant collection.");
      }
      return decodeFields(document.fields);
    });
  }

  function write(ref, data, update){
    const fields = {};
    const updateTransforms = [];
    for(const [fieldPath, value] of Object.entries(data)){
      if(timestamp.isEqual(value)){
        updateTransforms.push({ fieldPath, setToServerValue:"REQUEST_TIME" });
      }else{
        fields[fieldPath] = encode(value);
      }
    }
    writes.push({
      update:{ name:documentName(ref), fields },
      ...(update && { updateMask:{ fieldPaths:Object.keys(fields) } }),
      ...(updateTransforms.length && { updateTransforms }),
      currentDocument:{ exists:update }
    });
  }

  try{
    await prepare({
      get,
      getCollectionData,
      create:(ref, data)=>write(ref, data, false),
      update:(ref, data)=>write(ref, data, true)
    });
    await request(":commit", { transaction, writes });
  }catch(error){
    await request(":rollback", { transaction }).catch(()=>{});
    throw error;
  }
}
