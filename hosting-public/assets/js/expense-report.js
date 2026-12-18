import { db } from "../../firebase/firebase-config.js";
import {
  collection,
  getDocs
} from "../../firebase/tenant-data.js";
import { moneyToCents } from "./report-helpers.mjs";

const expenseTable = document.getElementById("expenseTable");
const searchBox = document.getElementById("searchBox");
const dateFilter = document.getElementById("filterDate");
const categoryFilter = document.getElementById("filterCategory");
const totalExpenseCard = document.getElementById("totalExpenseCard");
const foodExpenseCard = document.getElementById("foodExpenseCard");
const fixedExpenseCard = document.getElementById("fixedExpenseCard");
const todayExpenseCard = document.getElementById("todayExpenseCard");
const errorBox = document.getElementById("expenseReportError");
const foodCategories = new Set([
  "Bazaar",
  "Fish",
  "Meat",
  "Rice",
  "Oil",
  "Vegetables"
]);

let expenses = [];

function localDateKey(date){
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function expenseDateKey(value){
  if(typeof value === "string"){
    return value.slice(0, 10);
  }
  if(value instanceof Date && !Number.isNaN(value.getTime())){
    return localDateKey(value);
  }
  if(value && typeof value.toDate === "function"){
    return localDateKey(value.toDate());
  }
  return "";
}

function formatCurrency(cents){
  return `${new Intl.NumberFormat(undefined, {
    minimumFractionDigits:0,
    maximumFractionDigits:2
  }).format(cents / 100)} ৳`;
}

function createExpenseRow(expense){
  const row = document.createElement("tr");
  const values = [
    expense.date,
    expense.category,
    expense.description,
    formatCurrency(expense.amountCents)
  ];

  values.forEach((value)=>{
    const cell = document.createElement("td");
    cell.textContent = value;
    row.appendChild(cell);
  });
  return row;
}

function updateSummary(){
  const today = localDateKey(new Date());
  let totalCents = 0;
  let foodCents = 0;
  let fixedCents = 0;
  let todayCents = 0;

  expenses.forEach((expense)=>{
    const cents = expense.amountCents;
    totalCents += cents;
    if(foodCategories.has(expense.category)){
      foodCents += cents;
    }else{
      fixedCents += cents;
    }
    if(expense.date === today){
      todayCents += cents;
    }
  });

  totalExpenseCard.textContent = formatCurrency(totalCents);
  foodExpenseCard.textContent = formatCurrency(foodCents);
  fixedExpenseCard.textContent = formatCurrency(fixedCents);
  todayExpenseCard.textContent = formatCurrency(todayCents);
}

function updateCategoryOptions(){
  const selected = categoryFilter.value;
  const allOption = categoryFilter.options[0];
  categoryFilter.replaceChildren(allOption);

  Array.from(new Set(expenses.map((expense)=>expense.category)))
    .filter(Boolean)
    .sort((left, right)=>left.localeCompare(right))
    .forEach((category)=>{
      const option = document.createElement("option");
      option.value = category;
      option.textContent = category;
      categoryFilter.appendChild(option);
    });

  categoryFilter.value = expenses.some((expense)=>expense.category === selected)
    ? selected
    : "all";
}

function renderExpenses(){
  const search = searchBox.value.trim().toLocaleLowerCase();
  const selectedDate = dateFilter.value;
  const selectedCategory = categoryFilter.value;
  const filtered = expenses.filter((expense)=>{
    const matchesSearch = [
      expense.date,
      expense.category,
      expense.description
    ].some((value)=>value.toLocaleLowerCase().includes(search));
    const matchesDate = !selectedDate || expense.date === selectedDate;
    const matchesCategory =
      selectedCategory === "all" || expense.category === selectedCategory;
    return matchesSearch && matchesDate && matchesCategory;
  });

  expenseTable.replaceChildren();
  if(!filtered.length){
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 4;
    cell.className = "text-center text-muted";
    cell.textContent = expenses.length
      ? "No expenses found for the selected filters."
      : "No expense records found.";
    row.appendChild(cell);
    expenseTable.appendChild(row);
    return;
  }

  filtered.forEach((expense)=>{
    expenseTable.appendChild(createExpenseRow(expense));
  });
}

function showLoadError(error){
  console.error("Unable to load expense report:", error);
  errorBox.hidden = false;
  const label = document.createElement("span");
  label.dataset.lang = "Unable to load expense report";
  const detail = document.createElement("code");
  detail.textContent = `: ${error.message}`;
  errorBox.replaceChildren(label, detail);
}

async function loadExpenses(){
  try{
    const snapshot = await getDocs(collection(db, "expenses"));
    expenses = snapshot.docs
      .filter((expenseDoc)=>expenseDoc.data().status !== "void")
      .map((expenseDoc)=>{
      const data = expenseDoc.data();
      const amountCents = moneyToCents(
        data.amount,
        `Expense ${expenseDoc.id} amount`
      );

      const category = String(data.category || "");
      const items = Array.isArray(data.items)
        ? data.items.map((item)=>String(item.name || "")).filter(Boolean)
        : [];
      return {
        date:expenseDateKey(data.date),
        category,
        description:items.join(", ") || String(data.note || category),
        amountCents
      };
    });

    expenses.sort((left, right)=>right.date.localeCompare(left.date));
    updateCategoryOptions();
    updateSummary();
    renderExpenses();
  }catch(error){
    showLoadError(error);
    expenseTable.replaceChildren();
  }
}

searchBox.addEventListener("input", renderExpenses);
dateFilter.addEventListener("change", renderExpenses);
categoryFilter.addEventListener("change", renderExpenses);

const now = new Date();
document.getElementById("dt").textContent = now.toLocaleString();
document.getElementById("gd").textContent = now.toLocaleDateString();
document.getElementById("gt").textContent = now.toLocaleTimeString();

loadExpenses();
