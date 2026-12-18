const PERMISSION_LABELS = {
  view_meals: "View meals",
  view_expenses: "View expenses",
  view_market: "View market records",
  view_deposits: "View deposits",
  view_reports: "View reports",
  view_member_directory: "View member directory"
};

function normalizedEmail(value){
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function isNonEmptyString(value){
  return typeof value === "string" && value.trim().length > 0;
}

export function resolveMemberDashboardAccess(user, profile, membership){
  if(!user){
    return "unauthenticated";
  }
  if(!profile){
    return "not-accepted";
  }
  if(profile.accountType !== "mess_member"){
    return "other-account";
  }
  if(
    !normalizedEmail(user.email) ||
    normalizedEmail(profile.email) !== normalizedEmail(user.email)
  ){
    return "identity-mismatch";
  }
  if(!user.emailVerified){
    return "email-unverified";
  }
  if(profile.status !== "active"){
    return "inactive";
  }
  if(
    profile.role !== "viewer" ||
    !isNonEmptyString(profile.messId) ||
    !isNonEmptyString(profile.memberId) ||
    !isNonEmptyString(profile.invitationId)
  ){
    return "profile-incomplete";
  }
  if(!membership){
    return "membership-unavailable";
  }
  if(
    membership.authUid !== user.uid ||
    normalizedEmail(membership.invitationEmail) !== normalizedEmail(user.email) ||
    membership.invitationId !== profile.invitationId ||
    membership.accessStatus !== "active" ||
    membership.status !== "Active"
  ){
    return membership.accessStatus === "deactivated" ||
      membership.accessStatus === "revoked" ||
      membership.accessStatus === "pending"
      ? "inactive"
      : "membership-mismatch";
  }
  if(membership.role !== "viewer"){
    return "membership-mismatch";
  }
  return "active";
}

export function buildMemberDashboardModel(user, profile, membership, messName = ""){
  const permissions = Array.isArray(membership.permissions)
    ? membership.permissions
      .filter((permission)=>Object.prototype.hasOwnProperty.call(
        PERMISSION_LABELS,
        permission
      ))
      .map((permission)=>PERMISSION_LABELS[permission])
    : [];

  return {
    name: isNonEmptyString(membership.name)
      ? membership.name.trim()
      : isNonEmptyString(profile.username) ? profile.username.trim() : "",
    email: user.email,
    verificationStatus: user.emailVerified ? "Verified" : "Not Verified",
    role: "Member — Read Only",
    membershipStatus: membership.status,
    invitationStatus: "Accepted",
    acceptedAt: membership.acceptedAt || null,
    joiningDate: membership.joiningDate || null,
    messName: isNonEmptyString(messName) ? messName.trim() : "",
    permissions
  };
}
