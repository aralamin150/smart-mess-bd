const GENERIC_SUCCESS_MESSAGE =
  "If an account exists for this email, a reset link will be sent. Open the link and save a new password. After the change is confirmed, sign in with the same email.";

const ERROR_MESSAGES = {
  "auth/invalid-email":
    "Invalid email address",
  "auth/operation-not-allowed":
    "Firebase password reset is unavailable. Contact the administrator.",
  "auth/too-many-requests":
    "Too many reset attempts. Try again later.",
  "auth/network-request-failed":
    "Network unavailable. Check your connection and try again."
};

export function normalizePasswordResetEmail(value){
  const email = typeof value === "string" ? value.trim() : "";
  if(email.length > 254 || !/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(email)){
    throw new Error(ERROR_MESSAGES["auth/invalid-email"]);
  }
  return email;
}

export function getPasswordResetFeedback(errorCode = ""){
  if(!errorCode || errorCode === "auth/user-not-found"){
    return {
      status: "success",
      message: GENERIC_SUCCESS_MESSAGE
    };
  }

  return {
    status: "error",
    message: ERROR_MESSAGES[errorCode] ||
      "Password reset email could not be requested. Please try again."
  };
}
