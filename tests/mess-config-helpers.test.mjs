import test from "node:test";
import assert from "node:assert/strict";
import {
  getCurrencyByCountry,
  normalizeCurrencySettings,
  validateMessConfiguration
} from "../assets/js/mess-config-helpers.mjs";

test("country selection resolves the correct currency", ()=>{
  assert.equal(getCurrencyByCountry("AE").code, "AED");
  assert.equal(getCurrencyByCountry("SA").symbol, "﷼");
  assert.equal(getCurrencyByCountry("IN").symbol, "₹");
});

test("mess configuration requires a matching country, currency and language", ()=>{
  assert.deepEqual(validateMessConfiguration({
    countryCode:"AE", currencyCode:"AED", language:"bn"
  }), {
    countryCode:"AE", currencyCode:"AED", currency:"د.إ",
    currencyName:"UAE Dirham", language:"bn"
  });
  assert.throws(()=>validateMessConfiguration({
    countryCode:"AE", currencyCode:"SAR", language:"bn"
  }), /do not match/);
  assert.throws(()=>validateMessConfiguration({
    countryCode:"AE", currencyCode:"AED", language:"xx"
  }), /language/);
});

test("legacy settings remain BDT and invalid settings fail safely to defaults", ()=>{
  assert.equal(normalizeCurrencySettings({}).currencyCode, "BDT");
  assert.equal(normalizeCurrencySettings({currencyCode:"USD",language:"bn"}).currency, "$");
  assert.equal(normalizeCurrencySettings({currencyCode:"UNKNOWN"}).currencyCode, "BDT");
});
