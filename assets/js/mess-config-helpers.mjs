export const SUPPORTED_CURRENCIES = Object.freeze([
  { country:"Bangladesh", countryCode:"BD", code:"BDT", symbol:"৳", name:"Bangladeshi Taka" },
  { country:"India", countryCode:"IN", code:"INR", symbol:"₹", name:"Indian Rupee" },
  { country:"United States", countryCode:"US", code:"USD", symbol:"$", name:"US Dollar" },
  { country:"United Kingdom", countryCode:"GB", code:"GBP", symbol:"£", name:"Pound Sterling" },
  { country:"United Arab Emirates", countryCode:"AE", code:"AED", symbol:"د.إ", name:"UAE Dirham" },
  { country:"Saudi Arabia", countryCode:"SA", code:"SAR", symbol:"﷼", name:"Saudi Riyal" },
  { country:"Qatar", countryCode:"QA", code:"QAR", symbol:"ر.ق", name:"Qatari Riyal" },
  { country:"Kuwait", countryCode:"KW", code:"KWD", symbol:"د.ك", name:"Kuwaiti Dinar" },
  { country:"Oman", countryCode:"OM", code:"OMR", symbol:"ر.ع.", name:"Omani Rial" },
  { country:"Bahrain", countryCode:"BH", code:"BHD", symbol:"د.ب", name:"Bahraini Dinar" },
  { country:"Malaysia", countryCode:"MY", code:"MYR", symbol:"RM", name:"Malaysian Ringgit" },
  { country:"Singapore", countryCode:"SG", code:"SGD", symbol:"S$", name:"Singapore Dollar" },
  { country:"Canada", countryCode:"CA", code:"CAD", symbol:"C$", name:"Canadian Dollar" },
  { country:"Australia", countryCode:"AU", code:"AUD", symbol:"A$", name:"Australian Dollar" },
  { country:"Euro Area", countryCode:"EU", code:"EUR", symbol:"€", name:"Euro" },
  { country:"Japan", countryCode:"JP", code:"JPY", symbol:"¥", name:"Japanese Yen" },
  { country:"South Korea", countryCode:"KR", code:"KRW", symbol:"₩", name:"South Korean Won" },
  { country:"Turkey", countryCode:"TR", code:"TRY", symbol:"₺", name:"Turkish Lira" },
  { country:"Pakistan", countryCode:"PK", code:"PKR", symbol:"₨", name:"Pakistani Rupee" },
  { country:"Nepal", countryCode:"NP", code:"NPR", symbol:"रू", name:"Nepalese Rupee" },
  { country:"Sri Lanka", countryCode:"LK", code:"LKR", symbol:"Rs", name:"Sri Lankan Rupee" },
  { country:"South Africa", countryCode:"ZA", code:"ZAR", symbol:"R", name:"South African Rand" }
]);

export const SUPPORTED_LANGUAGES = Object.freeze([
  { code:"bn", name:"বাংলা" },
  { code:"en", name:"English" }
]);

export function getCurrencyByCountry(countryCode){
  return SUPPORTED_CURRENCIES.find((item)=>item.countryCode === countryCode) || null;
}

export function validateMessConfiguration(input){
  const currency = SUPPORTED_CURRENCIES.find((item)=>item.code === input?.currencyCode);
  const language = SUPPORTED_LANGUAGES.find((item)=>item.code === input?.language);
  if(!currency) throw new Error("Select a supported country and currency.");
  if(!language) throw new Error("Select a supported app language.");
  if(input.countryCode !== currency.countryCode){
    throw new Error("Country and currency selection do not match.");
  }
  return {
    countryCode:currency.countryCode,
    currencyCode:currency.code,
    currency:currency.symbol,
    currencyName:currency.name,
    language:language.code
  };
}

export function normalizeCurrencySettings(settings = {}){
  const code = typeof settings.currencyCode === "string" ? settings.currencyCode : "BDT";
  const currency = SUPPORTED_CURRENCIES.find((item)=>item.code === code)
    || SUPPORTED_CURRENCIES[0];
  return {
    countryCode:settings.countryCode || currency.countryCode,
    currencyCode:currency.code,
    currency:currency.symbol,
    currencyName:currency.name,
    language:SUPPORTED_LANGUAGES.some((item)=>item.code === settings.language)
      ? settings.language : "en",
    currencyVersion:Number.isSafeInteger(settings.currencyVersion) && settings.currencyVersion > 0
      ? settings.currencyVersion : 1,
    activeCurrencyPeriodId:typeof settings.activeCurrencyPeriodId === "string"
      ? settings.activeCurrencyPeriodId : null,
    lastClosedCurrencyPeriodId:typeof settings.lastClosedCurrencyPeriodId === "string"
      ? settings.lastClosedCurrencyPeriodId : null
  };
}
