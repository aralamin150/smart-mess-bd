const MAX_MEAL_QUANTITY = 1000;
const UNIT_SCALE = 1000;

function isValidMonth(value){
  if(typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)){
    return false;
  }

  const [year, month] = value.split("-").map(Number);
  return year >= 1900 && year <= 9999 && month >= 1 && month <= 12;
}

export function isValidMealDate(value){
  if(typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)){
    return false;
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
}

export function currentMonthKey(date = new Date()){
  if(!(date instanceof Date) || Number.isNaN(date.getTime())){
    throw new Error("A valid date is required");
  }

  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function mealQuantityToMilliUnits(value, label = "Meal quantity"){
  if(typeof value === "string" && !value.trim()){
    throw new Error(`${label} must be a non-negative number`);
  }

  const quantity = Number(value);
  if(!Number.isFinite(quantity) || quantity < 0 || quantity > MAX_MEAL_QUANTITY){
    throw new Error(`${label} must be between 0 and ${MAX_MEAL_QUANTITY}`);
  }

  const milliUnits = Math.round(quantity * UNIT_SCALE);
  if(
    !Number.isSafeInteger(milliUnits) ||
    Math.abs(quantity * UNIT_SCALE - milliUnits) > 1e-7
  ){
    throw new Error(`${label} supports at most three decimal places`);
  }

  return milliUnits;
}

function mealComponent(record, key, label){
  const value = record[key] === undefined || record[key] === null
    ? 0
    : mealQuantityToMilliUnits(record[key], label);

  if(value !== 0 && value !== UNIT_SCALE){
    throw new Error(`${label} must be either 0 or 1`);
  }

  return value;
}

export function mealBreakdownFromRecord(record){
  if(!record || typeof record !== "object" || Array.isArray(record)){
    throw new Error("Meal record must be an object");
  }

  const hasComponents = [
    "breakfast",
    "lunch",
    "dinner",
    "guestMeals",
    "guestMeal"
  ].some((key)=>record[key] !== undefined && record[key] !== null);

  if(!hasComponents){
    const totalMilliUnits = mealQuantityToMilliUnits(
      record.total,
      "Total meal units"
    );
    return {
      ownMealUnitsMilli: totalMilliUnits,
      guestMealUnitsMilli: 0,
      totalMealUnitsMilli: totalMilliUnits
    };
  }

  const breakfast = mealComponent(record, "breakfast", "Breakfast");
  const lunch = mealComponent(record, "lunch", "Lunch");
  const dinner = mealComponent(record, "dinner", "Dinner");
  const guestValue = record.guestMeals ?? record.guestMeal ?? 0;
  const guestMeals = mealQuantityToMilliUnits(guestValue, "Guest meals");
  const ownMeals = breakfast + lunch + dinner;
  const derivedTotal = ownMeals + guestMeals;

  if(
    record.total !== undefined &&
    record.total !== null &&
    mealQuantityToMilliUnits(record.total, "Stored total") !== derivedTotal
  ){
    throw new Error("Stored meal total does not match its meal quantities");
  }

  return {
    ownMealUnitsMilli: ownMeals,
    guestMealUnitsMilli: guestMeals,
    totalMealUnitsMilli: derivedTotal
  };
}

export function mealUnitsFromRecord(record){
  return mealBreakdownFromRecord(record).totalMealUnitsMilli;
}

export function normalizeMealEntry(input){
  if(!input || typeof input !== "object" || Array.isArray(input)){
    throw new Error("Meal entry is required");
  }

  const memberId = typeof input.memberId === "string"
    ? input.memberId.trim()
    : "";
  const member = typeof input.member === "string" ? input.member.trim() : "";
  if(!memberId || !member){
    throw new Error("Select a valid member");
  }

  if(!isValidMealDate(input.date) || !isValidMonth(input.date.slice(0, 7))){
    throw new Error("Enter a valid meal date between 1900 and 9999");
  }

  const breakfast = mealComponent(input, "breakfast", "Breakfast");
  const lunch = mealComponent(input, "lunch", "Lunch");
  const dinner = mealComponent(input, "dinner", "Dinner");
  const guestMeals = mealQuantityToMilliUnits(
    input.guestMeals ?? input.guestMeal ?? 0,
    "Guest meals"
  );
  if(guestMeals % UNIT_SCALE !== 0){
    throw new Error("Guest meals must be a whole meal unit");
  }
  const totalMilliUnits = breakfast + lunch + dinner + guestMeals;

  if(totalMilliUnits === 0){
    throw new Error("Select at least one meal");
  }

  return {
    memberId,
    member,
    date: input.date,
    breakfast: breakfast / UNIT_SCALE,
    lunch: lunch / UNIT_SCALE,
    dinner: dinner / UNIT_SCALE,
    guestMeals: guestMeals / UNIT_SCALE,
    total: totalMilliUnits / UNIT_SCALE,
    month: input.date.slice(0, 7)
  };
}

function sameMemberAndDate(record, entry){
  if(record.date !== entry.date){
    return false;
  }

  if(typeof record.memberId === "string" && record.memberId){
    return record.memberId === entry.memberId;
  }

  return typeof record.member === "string" &&
    record.member.trim().toLocaleLowerCase() ===
      entry.member.trim().toLocaleLowerCase();
}

export function validateMealEntry(input, existingMeals = [], editingId = null){
  const entry = normalizeMealEntry(input);
  const duplicate = existingMeals.find((record)=>
    record.id !== editingId && sameMemberAndDate(record, entry)
  );

  if(duplicate){
    throw new Error("A meal record already exists for this member and date");
  }

  return entry;
}

export function hasMealRecordChanged(expected, current){
  if(!expected || !current){
    return true;
  }

  function sameValue(left, right){
    if(left instanceof Date && right instanceof Date){
      return left.getTime() === right.getTime();
    }

    if(
      left &&
      right &&
      typeof left.toMillis === "function" &&
      typeof right.toMillis === "function"
    ){
      return left.toMillis() === right.toMillis();
    }

    return Object.is(left, right);
  }

  return [
    "memberId",
    "member",
    "date",
    "breakfast",
    "lunch",
    "dinner",
    "guestMeals",
    "guestMeal",
    "total",
    "month",
    "createdAt",
    "updatedAt",
    "revision"
  ].some((key)=>!sameValue(expected[key], current[key]));
}

export function mealRecordId(memberId, date, memberName = memberId){
  if(
    typeof memberId !== "string" ||
    !memberId.trim() ||
    typeof memberName !== "string" ||
    !memberName.trim() ||
    !isValidMealDate(date)
  ){
    throw new Error("Member and valid date are required for a meal record ID");
  }

  const legacyCompatibleName = memberName.trim().replaceAll("/", "%2F");
  return `${legacyCompatibleName}_${date}`;
}

export function canManageMeals(role){
  return role === "admin" || role === "manager";
}

function roundedIntegerRatio(numerator, denominator){
  if(denominator <= 0n){
    throw new Error("A positive denominator is required");
  }

  const result = (numerator + denominator / 2n) / denominator;
  if(result > BigInt(Number.MAX_SAFE_INTEGER)){
    throw new Error("Calculated amount exceeds the supported range");
  }
  return Number(result);
}

function validateFoodCostSource(source, month){
  if(!source){
    return {
      status: "unavailable",
      totalCostCents: null,
      message: "Verified consumed-food cost is unavailable"
    };
  }

  if(source.kind !== "verified_consumed_food"){
    return {
      status: "provisional",
      totalCostCents: null,
      message: "Purchase or unverified expense data cannot determine consumed-food cost"
    };
  }

  const sourceIds = Array.isArray(source.sourceIds)
    ? source.sourceIds.map((id)=>typeof id === "string" ? id.trim() : "")
    : [];
  if(
    source.month !== month ||
    !Number.isSafeInteger(source.totalCostCents) ||
    source.totalCostCents < 0 ||
    sourceIds.length === 0 ||
    sourceIds.some((id)=>!id) ||
    new Set(sourceIds).size !== sourceIds.length
  ){
    return {
      status: "invalid",
      totalCostCents: null,
      message: "Verified food-cost source is incomplete or contains duplicate references"
    };
  }

  return {
    status: "verified",
    totalCostCents: source.totalCostCents,
    message: ""
  };
}

export function calculateMonthlyMealSummary(
  mealRecords,
  month,
  verifiedFoodCostSource = null
){
  if(!isValidMonth(month)){
    throw new Error("Month must use YYYY-MM format");
  }
  if(!Array.isArray(mealRecords)){
    throw new Error("Meal records must be an array");
  }

  const warnings = [];
  const records = [];

  mealRecords.forEach((record, index)=>{
    if(!record || typeof record !== "object" || Array.isArray(record)){
      warnings.push(`Meal record ${index + 1} is invalid and was omitted`);
      return;
    }

    if(!isValidMealDate(record.date)){
      if(record.month === month || String(record.date || "").startsWith(month)){
        warnings.push(`Meal record ${record.id || index + 1} has an invalid date and was omitted`);
      }
      return;
    }

    if(record.date.slice(0, 7) !== month){
      return;
    }

    if(
      typeof record.member !== "string" ||
      !record.member.trim() ||
      (record.memberId !== undefined &&
        record.memberId !== null &&
        typeof record.memberId !== "string")
    ){
      warnings.push(`Meal record ${record.id || index + 1} has no valid member and was omitted`);
      return;
    }

    try{
      const breakdown = mealBreakdownFromRecord(record);
      records.push({
        record,
        unitsMilli: breakdown.totalMealUnitsMilli,
        ownUnitsMilli: breakdown.ownMealUnitsMilli,
        guestUnitsMilli: breakdown.guestMealUnitsMilli,
        memberName: record.member.trim(),
        memberId: typeof record.memberId === "string"
          ? record.memberId.trim()
          : ""
      });
    }catch(error){
      warnings.push(
        `Meal record ${record.id || index + 1} was omitted: ${error.message}`
      );
    }
  });

  const recordsByDayAndName = new Map();
  records.forEach((item)=>{
    const key = `${item.record.date}\u0000${item.memberName.toLocaleLowerCase()}`;
    const group = recordsByDayAndName.get(key) || [];
    group.push(item);
    recordsByDayAndName.set(key, group);
  });

  const uniqueRecords = [];
  recordsByDayAndName.forEach((group)=>{
    const legacyRecords = group.filter((item)=>!item.memberId);
    const recordsByMemberId = new Map();
    group.filter((item)=>item.memberId).forEach((item)=>{
      const byId = recordsByMemberId.get(item.memberId) || [];
      byId.push(item);
      recordsByMemberId.set(item.memberId, byId);
    });

    if(
      legacyRecords.length > 1 ||
      (legacyRecords.length > 0 && recordsByMemberId.size > 0)
    ){
      warnings.push(
        `Ambiguous duplicate meal records for ${group[0].memberName} on ${group[0].record.date} were omitted`
      );
      return;
    }

    if(legacyRecords.length === 1){
      uniqueRecords.push(legacyRecords[0]);
      return;
    }

    recordsByMemberId.forEach((memberRecords)=>{
      if(memberRecords.length > 1){
        warnings.push(
          `Duplicate meal records for ${group[0].memberName} on ${group[0].record.date} were omitted`
        );
        return;
      }
      uniqueRecords.push(memberRecords[0]);
    });
  });

  let mealUnitsMilli = 0;
  const memberTotals = new Map();
  const dailyTotals = new Map();

  uniqueRecords.forEach((item)=>{
    mealUnitsMilli += item.unitsMilli;
    if(!Number.isSafeInteger(mealUnitsMilli)){
      throw new Error("Monthly meal units exceed the supported range");
    }

    const memberKey = item.memberId || item.memberName.toLocaleLowerCase();
    const memberSummary = memberTotals.get(memberKey) || {
      memberId: item.memberId || null,
      member: item.memberName,
      mealUnitsMilli: 0,
      ownMealUnitsMilli: 0,
      guestMealUnitsMilli: 0,
      mealCostCents: null
    };
    memberSummary.mealUnitsMilli += item.unitsMilli;
    memberSummary.ownMealUnitsMilli += item.ownUnitsMilli;
    memberSummary.guestMealUnitsMilli += item.guestUnitsMilli;
    if(!Number.isSafeInteger(memberSummary.mealUnitsMilli)){
      throw new Error("Member meal units exceed the supported range");
    }
    memberTotals.set(memberKey, memberSummary);

    dailyTotals.set(
      item.record.date,
      (dailyTotals.get(item.record.date) || 0) + item.unitsMilli
    );
  });

  const cost = validateFoodCostSource(verifiedFoodCostSource, month);
  let mealRateCents = null;
  if(cost.status === "verified" && mealUnitsMilli > 0){
    try{
      mealRateCents = roundedIntegerRatio(
        BigInt(cost.totalCostCents) * BigInt(UNIT_SCALE),
        BigInt(mealUnitsMilli)
      );
    }catch(error){
      cost.status = "invalid";
      cost.totalCostCents = null;
      warnings.push(error.message);
    }
  }else if(cost.status === "verified"){
    warnings.push("Meal rate is unavailable because the month has no meal units");
  }else{
    warnings.push(cost.message);
  }

  const members = [...memberTotals.values()];
  if(mealRateCents !== null){
    try{
      members.forEach((member)=>{
        member.mealCostCents = roundedIntegerRatio(
          BigInt(member.mealUnitsMilli) * BigInt(mealRateCents),
          BigInt(UNIT_SCALE)
        );
      });
    }catch(error){
      cost.status = "invalid";
      cost.totalCostCents = null;
      mealRateCents = null;
      warnings.push(error.message);
      members.forEach((member)=>{ member.mealCostCents = null; });
    }
  }

  const normalizedMembers = members
    .map((member)=>({
        ...member,
        mealUnits: member.mealUnitsMilli / UNIT_SCALE
      }))
    .sort((a, b)=>a.member.localeCompare(b.member));

  const daily = [...dailyTotals.entries()]
    .map(([date, unitsMilli])=>({
      date,
      mealUnitsMilli: unitsMilli,
      mealUnits: unitsMilli / UNIT_SCALE
    }))
    .sort((a, b)=>a.date.localeCompare(b.date));

  return {
    month,
    mealUnitsMilli,
    mealUnits: mealUnitsMilli / UNIT_SCALE,
    members: normalizedMembers,
    daily,
    costStatus: cost.status,
    verifiedFoodCostCents: cost.status === "verified"
      ? cost.totalCostCents
      : null,
    mealRateCents,
    warnings
  };
}

export function calculateAllTimeMealSummary(mealRecords){
  if(!Array.isArray(mealRecords)){
    throw new Error("Meal records must be an array");
  }

  const monthKeys = new Set();
  const warnings = [];
  mealRecords.forEach((record, index)=>{
    if(isValidMealDate(record?.date)){
      monthKeys.add(record.date.slice(0, 7));
    }else if(record && typeof record === "object"){
      warnings.push(`Meal record ${record.id || index + 1} has an invalid date and was omitted`);
    }
  });

  let mealUnitsMilli = 0;
  const membersByKey = new Map();
  const dailyByDate = new Map();

  [...monthKeys].sort().forEach((month)=>{
    const summary = calculateMonthlyMealSummary(mealRecords, month);
    mealUnitsMilli += summary.mealUnitsMilli;
    summary.members.forEach((member)=>{
      const key = member.memberId || member.member.toLocaleLowerCase();
      const total = membersByKey.get(key) || {
        memberId: member.memberId,
        member: member.member,
        mealUnitsMilli: 0,
        ownMealUnitsMilli: 0,
        guestMealUnitsMilli: 0,
        mealUnits: 0,
        mealCostCents: null
      };
      total.mealUnitsMilli += member.mealUnitsMilli;
      total.ownMealUnitsMilli += member.ownMealUnitsMilli;
      total.guestMealUnitsMilli += member.guestMealUnitsMilli;
      total.mealUnits = total.mealUnitsMilli / UNIT_SCALE;
      membersByKey.set(key, total);
    });
    summary.daily.forEach((day)=>{
      dailyByDate.set(
        day.date,
        (dailyByDate.get(day.date) || 0) + day.mealUnitsMilli
      );
    });
    warnings.push(...summary.warnings.filter((warning)=>
      /^(Meal record|Duplicate|Ambiguous duplicate)/.test(warning)
    ));
  });

  if(!Number.isSafeInteger(mealUnitsMilli)){
    throw new Error("All-time meal units exceed the supported range");
  }

  return {
    mealUnitsMilli,
    mealUnits: mealUnitsMilli / UNIT_SCALE,
    members: [...membersByKey.values()].sort((a, b)=>
      a.member.localeCompare(b.member)
    ),
    daily: [...dailyByDate.entries()]
      .map(([date, unitsMilli])=>({
        date,
        mealUnitsMilli: unitsMilli,
        mealUnits: unitsMilli / UNIT_SCALE
      }))
      .sort((a, b)=>a.date.localeCompare(b.date)),
    warnings
  };
}

export function formatCents(cents){
  if(!Number.isSafeInteger(cents) || cents < 0){
    throw new Error("A non-negative safe integer amount in cents is required");
  }

  const whole = Math.floor(cents / 100);
  const fraction = String(cents % 100).padStart(2, "0");
  return `${whole}.${fraction}`;
}
