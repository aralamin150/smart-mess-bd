export function normalizeInvitationEmail(value){
  if(typeof value !== "string"){
    throw new Error("Invalid email address");
  }

  const email = value.trim().toLowerCase();
  if(
    email.length > 254 ||
    !/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(email)
  ){
    throw new Error("Invalid email address");
  }

  return email;
}

export function assertInvitationCanBeAccepted(invitation, user, messId){
  if(!invitation || invitation.status !== "pending"){
    throw new Error("Invitation is no longer pending");
  }

  if(invitation.messId !== messId){
    throw new Error("Invitation belongs to a different mess");
  }

  if(!user || user.emailVerified !== true){
    throw new Error("Verify your email before accepting this invitation");
  }

  const invitedEmail = normalizeInvitationEmail(invitation.email);
  const authenticatedEmail = normalizeInvitationEmail(user.email);
  if(invitedEmail !== authenticatedEmail){
    throw new Error("Signed-in email does not match the invitation");
  }

  if(!invitation.memberId || !invitation.invitationId){
    throw new Error("Invitation data is incomplete");
  }
}
