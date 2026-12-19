import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const browserModules = [
  "assets/js/mess-register.js",
  "assets/js/manager-registration.js",
  "assets/js/settings.js",
  "assets/js/expense-management.js",
  "assets/js/expenses.js",
  "assets/js/deposit.js",
  "assets/js/currency-display.js",
  "assets/js/language.js"
];

for(const path of browserModules){
  test(`browser module syntax: ${path}`,()=>{
    try{
      execFileSync(process.execPath,["--check",path],{stdio:"pipe"});
    }catch(error){
      assert.fail(error.stderr?.toString() || error.message);
    }
  });
}
