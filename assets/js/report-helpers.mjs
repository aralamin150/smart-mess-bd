export function normalizeWorksheetRows(rows, headerRowIndex = -1){
  const cleanRows = rows.map((row)=>
    row.map((cell)=>String(cell ?? "").trim())
  );
  const header = cleanRows[headerRowIndex] || [];
  const actionColumn = header.findIndex((value)=>
    /^(action|কাজ|কার্যক্রম)$/i.test(value)
  );

  return cleanRows
    .map((row)=>actionColumn < 0
      ? row
      : row.filter((_, index)=>index !== actionColumn)
    )
    .filter((row)=>row.some((cell)=>cell));
}

export function reportFileName(title){
  const name = String(title || "")
    .trim()
    .replace(/[^a-z0-9\u0980-\u09ff]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return name || "mess-report";
}

export function moneyToCents(value, label = "amount"){
  const raw = typeof value === "number"
    ? String(value)
    : typeof value === "string"
      ? value.trim()
      : "";
  const normalized = raw.startsWith(".") ? `0${raw}` : raw;
  const match = normalized.match(/^(\d+)(?:\.(\d*))?$/);
  if(!match){
    throw new Error(`${label} must be a non-negative monetary amount.`);
  }

  const fraction = match[2] || "";
  let cents =
    BigInt(match[1]) * 100n +
    BigInt((fraction + "00").slice(0, 2));
  if(fraction.length > 2 && fraction[2] >= "5"){
    cents += 1n;
  }
  if(cents > BigInt(Number.MAX_SAFE_INTEGER)){
    throw new Error(`${label} exceeds the supported monetary range.`);
  }
  return Number(cents);
}

export function sumMoneyInCents(values, labels = []){
  return values.reduce((total, value, index)=>{
    const sum = total + moneyToCents(value, labels[index] || "amount");
    if(!Number.isSafeInteger(sum)){
      throw new Error("The monetary total exceeds the supported range.");
    }
    return sum;
  }, 0);
}
