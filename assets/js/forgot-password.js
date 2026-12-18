import { auth } from "../../firebase/firebase-config.js";
import { sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getPasswordResetFeedback,
  normalizePasswordResetEmail
} from "./password-reset-helpers.mjs";

const resetForm = document.getElementById("passwordResetForm");
const emailInput = document.getElementById("resetEmail");
const submitButton = document.getElementById("resetSubmit");
const resetState = document.getElementById("resetState");

const emailFromLink = new URLSearchParams(window.location.search).get("email");
emailInput.defaultValue = emailFromLink ||
  localStorage.getItem("rememberUser") ||
  "";

function showFeedback(feedback){
  resetState.textContent = feedback.message;
  resetState.className = `alert alert-${
    feedback.status === "success" ? "success" : "danger"
  } mt-3`;
}

emailInput.addEventListener("input", ()=>{
  resetState.classList.add("d-none");
});

resetForm.addEventListener("submit", async(event)=>{
  event.preventDefault();
  resetState.classList.add("d-none");

  let email;
  try{
    email = normalizePasswordResetEmail(emailInput.value);
  }catch(error){
    showFeedback({
      status: "error",
      message: error.message
    });
    emailInput.focus();
    return;
  }

  submitButton.disabled = true;
  try{
    auth.languageCode = localStorage.getItem("language") === "bn" ? "bn" : "en";
    await sendPasswordResetEmail(auth, email);
    showFeedback(getPasswordResetFeedback());
  }catch(error){
    console.error("Firebase password reset request failed:", error?.code || "unknown");
    showFeedback(getPasswordResetFeedback(error?.code));
  }finally{
    submitButton.disabled = false;
  }
});
