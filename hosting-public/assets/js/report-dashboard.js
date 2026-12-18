import { db } from "../../firebase/firebase-config.js";
import {
  collection,
  getDocs
} from "../../firebase/tenant-data.js";
import { sumMoneyInCents } from "./report-helpers.mjs";
import { calculateAllTimeMealSummary } from "./meal-helpers.mjs";

const errorBox = document.getElementById("reportDashboardError");

async function loadReportDashboard(){
  try{
    const [members, meals, expenses] = await Promise.all([
      getDocs(collection(db, "members")),
      getDocs(collection(db, "meals")),
      getDocs(collection(db, "expenses"))
    ]);

    const mealSummary = calculateAllTimeMealSummary(
      meals.docs.map((item)=>({ id: item.id, ...item.data() }))
    );

    document.getElementById("totalReports").textContent =
      String(document.querySelectorAll(".grid > a").length);
    document.getElementById("totalMembers").textContent =
      String(members.size);
    document.getElementById("totalMeals").textContent =
      new Intl.NumberFormat(undefined, {maximumFractionDigits:3})
        .format(mealSummary.mealUnits);
    if(mealSummary.warnings.length){
      errorBox.hidden = false;
      errorBox.textContent =
        "Some invalid or ambiguous meal records were excluded from this summary.";
    }
    document.getElementById("totalExpense").textContent =
      `${new Intl.NumberFormat(undefined, {
        minimumFractionDigits:0,
        maximumFractionDigits:2
      }).format(sumMoneyInCents(
        expenses.docs
          .filter((item)=>item.data().status !== "void")
          .map((item)=>item.data().amount),
        expenses.docs
          .filter((item)=>item.data().status !== "void")
          .map((item)=>`Expense ${item.id} amount`)
      ) / 100)} ৳`;
  }catch(error){
    console.error("Unable to load report dashboard:", error);
    errorBox.hidden = false;
    const label = document.createElement("span");
    label.dataset.lang = "Unable to load report dashboard";
    const detail = document.createElement("code");
    detail.textContent = `: ${error.message}`;
    errorBox.replaceChildren(label, detail);
  }
}

loadReportDashboard();
