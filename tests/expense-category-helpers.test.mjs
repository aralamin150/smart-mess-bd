import test from "node:test";
import assert from "node:assert/strict";
import {
  addExpenseCategory, buildDefaultCategoryRegistry, deleteExpenseCategory,
  findCategoryForHistoricalName, renameExpenseCategory
} from "../assets/js/expense-category-helpers.mjs";

test("default categories include food and house rent", ()=>{
  const registry = buildDefaultCategoryRegistry();
  assert.ok(registry.some((item)=>item.type === "fixed" && item.name === "Food Expense"));
  assert.ok(registry.some((item)=>item.type === "fixed" && item.name === "House Rent"));
});

test("custom categories can be added and renamed with immutable audit history", ()=>{
  let registry = addExpenseCategory(buildDefaultCategoryRegistry(), {
    id:"custom-food",type:"fixed",name:"Snacks",actorUid:"manager-1",at:"2026-12-19T00:00:00Z"
  });
  registry = renameExpenseCategory(registry,"custom-food","Refreshments",{
    actorUid:"manager-1",at:"2026-12-20T00:00:00Z"
  });
  const item = registry.find((entry)=>entry.id === "custom-food");
  assert.equal(item.name,"Refreshments");
  assert.deepEqual(item.aliases,["Snacks"]);
  assert.deepEqual(item.history[1],{
    action:"renamed",oldName:"Snacks",newName:"Refreshments",
    actorUid:"manager-1",at:"2026-12-20T00:00:00Z"
  });
  assert.equal(findCategoryForHistoricalName(registry,"fixed","Snacks").id,"custom-food");
});

test("used categories cannot be deleted and defaults are protected", ()=>{
  const registry = addExpenseCategory(buildDefaultCategoryRegistry(),{
    id:"custom-1",type:"fixed",name:"Special",actorUid:"manager",at:"now"
  });
  assert.throws(()=>deleteExpenseCategory(registry,"custom-1",{usageCount:2}),/cannot be deleted/);
  assert.throws(()=>deleteExpenseCategory(registry,"fixed-default-0"),/Default/);
  const archived = deleteExpenseCategory(registry,"custom-1",{
    usageCount:0,actorUid:"manager",at:"2026-12-21T00:00:00Z"
  }).find((x)=>x.id==="custom-1");
  assert.equal(archived.active,false);
  assert.equal(archived.history.at(-1).action,"deleted");
  assert.equal(archived.history.at(-1).actorUid,"manager");
});

test("duplicate names and malformed categories are rejected", ()=>{
  const registry = buildDefaultCategoryRegistry();
  assert.throws(()=>addExpenseCategory(registry,{
    id:"x",type:"fixed",name:" house   rent ",actorUid:"m",at:"now"
  }),/already exists/);
  assert.throws(()=>renameExpenseCategory(registry,"fixed-default-0",""),/1–60/);
});
