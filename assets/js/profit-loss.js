import { db } from "../../firebase/firebase-config.js";
import { collection, getDocs } from "../../firebase/tenant-data.js";
import { sumMoneyInCents } from "./report-helpers.mjs";

async function loadProfitLoss(){
  try{
    const expenseSnapshot = await getDocs(collection(db, "expenses"));
    const totalExpenseCents = sumMoneyInCents(
      expenseSnapshot.docs
        .filter((expenseDoc)=>expenseDoc.data().status !== "void")
        .map((expenseDoc)=>expenseDoc.data().amount),
      expenseSnapshot.docs
        .filter((expenseDoc)=>expenseDoc.data().status !== "void")
        .map((expenseDoc)=>`Expense ${expenseDoc.id} amount`)
    );

    document.getElementById("totalCollection").innerText = "Unavailable";
    document.getElementById("totalExpense").innerText =
      `${(totalExpenseCents / 100).toFixed(2)} ৳`;
    document.getElementById("totalProfit").innerText = "Unavailable";
    document.getElementById("totalLoss").innerText = "Unavailable";
  }catch(error){
    console.error("Unable to load profit and loss report:", error);
    if(typeof window.showToast === "function"){
      window.showToast(error.message || "Unable to load profit and loss report", "error");
    }
  }
}

loadProfitLoss();
