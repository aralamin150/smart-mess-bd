export const DEFAULT_FIXED_CATEGORIES = Object.freeze([
  "Food Expense", "House Rent", "Electricity", "Gas", "Water", "Internet",
  "Cleaning", "Maintenance", "Caretaker", "Common Supplies", "Other Fixed Expense"
]);
export const DEFAULT_PERSONAL_CATEGORIES = Object.freeze([
  "Personal Food", "Medicine", "Personal Shopping", "Personal Items",
  "Personal Transport", "Other Personal Expense"
]);

export function normalizeExpenseCategoryName(value){
  const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if(!name || name.length > 60) throw new Error("Category name must contain 1–60 characters.");
  if(/[<>]/.test(name)) throw new Error("Category name contains unsupported characters.");
  return name;
}

export function normalizeCategoryRegistry(input = {}){
  const categories = Array.isArray(input.categories) ? input.categories : [];
  const normalized = categories.map((category)=>{
    if(!category || typeof category.id !== "string" || !category.id
      || !["fixed", "personal"].includes(category.type)){
      throw new Error("Expense category registry contains an invalid record.");
    }
    return {
      id:category.id,
      type:category.type,
      name:normalizeExpenseCategoryName(category.name),
      aliases:Array.isArray(category.aliases)
        ? [...new Set(category.aliases.filter((item)=>typeof item === "string").map(normalizeExpenseCategoryName))]
        : [],
      isDefault:category.isDefault === true,
      createdAt:category.createdAt || null,
      updatedAt:category.updatedAt || null,
      history:Array.isArray(category.history) ? category.history : [],
      active:category.active !== false
    };
  });
  const ids = new Set();
  const names = new Set();
  for(const category of normalized){
    const nameKey = category.type + ":" + category.name.toLocaleLowerCase();
    if(ids.has(category.id) || names.has(nameKey)) throw new Error("Duplicate expense category.");
    ids.add(category.id);
    names.add(nameKey);
  }
  return normalized;
}

export function buildDefaultCategoryRegistry(){
  return [
    ...DEFAULT_FIXED_CATEGORIES.map((name,index)=>({
      id:"fixed-default-"+index,type:"fixed",name,aliases:[],isDefault:true,active:true,history:[]
    })),
    ...DEFAULT_PERSONAL_CATEGORIES.map((name,index)=>({
      id:"personal-default-"+index,type:"personal",name,aliases:[],isDefault:true,active:true,history:[]
    }))
  ];
}

export function addExpenseCategory(registry, {id,type,name,actorUid,at}){
  const categories = normalizeCategoryRegistry({categories:registry});
  if(!["fixed","personal"].includes(type)) throw new Error("Select a valid category type.");
  const normalizedName = normalizeExpenseCategoryName(name);
  if(categories.some((item)=>item.type === type
    && [item.name,...item.aliases].some((entry)=>entry.toLocaleLowerCase() === normalizedName.toLocaleLowerCase()))){
    throw new Error("This category name already exists.");
  }
  categories.push({
    id,type,name:normalizedName,aliases:[],isDefault:false,active:true,
    createdAt:at,updatedAt:at,history:[{
      action:"created",name:normalizedName,actorUid,at
    }]
  });
  return categories;
}

export function renameExpenseCategory(registry, id, nextName, {actorUid,at} = {}){
  const categories = normalizeCategoryRegistry({categories:registry});
  const category = categories.find((item)=>item.id === id);
  if(!category) throw new Error("Expense category was not found.");
  const name = normalizeExpenseCategoryName(nextName);
  if(categories.some((item)=>item.id !== id && item.type === category.type
    && [item.name,...item.aliases].some((entry)=>entry.toLocaleLowerCase() === name.toLocaleLowerCase()))){
    throw new Error("This category name already exists.");
  }
  if(name === category.name) return categories;
  category.aliases = [...new Set([...category.aliases,category.name])];
  category.history = [...category.history,{
    action:"renamed",oldName:category.name,newName:name,actorUid:actorUid || null,at:at || null
  }];
  category.name = name;
  category.updatedAt = at || null;
  return categories;
}

export function deleteExpenseCategory(registry, id, {usageCount = 0,actorUid = null,at = null} = {}){
  const categories = normalizeCategoryRegistry({categories:registry});
  const category = categories.find((item)=>item.id === id);
  if(!category) throw new Error("Expense category was not found.");
  if(category.isDefault) throw new Error("Default expense categories cannot be deleted.");
  if(!Number.isSafeInteger(usageCount) || usageCount < 0) throw new Error("Category usage count is invalid.");
  if(usageCount > 0) throw new Error("This category has accounting entries and cannot be deleted. Rename it instead.");
  if(!category.active) return categories;
  category.active = false;
  category.updatedAt = at;
  category.history = [...category.history,{
    action:"deleted",name:category.name,actorUid,at
  }];
  return categories;
}

export function findCategoryForHistoricalName(registry, type, name){
  const normalized = String(name || "").trim().toLocaleLowerCase();
  return normalizeCategoryRegistry({categories:registry}).find((item)=>
    item.type === type && [item.name,...item.aliases].some((entry)=>entry.toLocaleLowerCase() === normalized)
  ) || null;
}
