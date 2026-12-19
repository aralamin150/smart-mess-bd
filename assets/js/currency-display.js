import { auth, db } from "../../firebase/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { currentMessId, doc, getDoc } from "../../firebase/tenant-data.js";

function replaceCurrencyInNode(node,symbol){
  if(node.nodeType === Node.TEXT_NODE){
    if(node.parentElement?.closest("script,style,textarea,code")) return;
    if(node.nodeValue.includes("৳")) node.nodeValue = node.nodeValue.replaceAll("৳",symbol);
    return;
  }
  if(node.nodeType !== Node.ELEMENT_NODE) return;
  if(node.matches("script,style,textarea,code")) return;
  for(const attribute of ["placeholder","title","aria-label","alt"]){
    const value = node.getAttribute(attribute);
    if(value?.includes("৳")) node.setAttribute(attribute,value.replaceAll("৳",symbol));
  }
  if(node instanceof HTMLInputElement && node.value.includes("৳")){
    node.value = node.value.replaceAll("৳",symbol);
  }
  const walker = document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
  let textNode;
  while((textNode = walker.nextNode())){
    if(textNode.parentElement?.closest("script,style,textarea,code")) continue;
    if(textNode.nodeValue.includes("৳")) textNode.nodeValue = textNode.nodeValue.replaceAll("৳",symbol);
  }
}

function applyCurrency(symbol,code,version){
  window.MESS_CURRENCY = {symbol,code,version};
  localStorage.setItem("messCurrencySymbol",symbol);
  localStorage.setItem("messCurrencyCode",code);
  replaceCurrencyInNode(document.body,symbol);
  if(window.setAppLanguage){
    window.setAppLanguage(localStorage.getItem("language") || "en");
  }
  if(window.__messCurrencyObserver) window.__messCurrencyObserver.disconnect();
  window.__messCurrencyObserver = new MutationObserver((mutations)=>{
      for(const mutation of mutations){
        if(mutation.type === "characterData"){
          replaceCurrencyInNode(mutation.target,symbol);
        }else{
          mutation.addedNodes.forEach((node)=>replaceCurrencyInNode(node,symbol));
          if(mutation.type === "attributes") replaceCurrencyInNode(mutation.target,symbol);
        }
      }
  });
  window.__messCurrencyObserver.observe(document.body,{
      subtree:true,childList:true,characterData:true,attributes:true,
      attributeFilter:["placeholder","title","aria-label","alt"]
    });
  }
}

window.addEventListener("mess-currency-changed",(event)=>{
  const config = event.detail || {};
  if(config.currency && config.currencyCode){
    applyCurrency(config.currency,config.currencyCode,config.currencyVersion || 1);
  }
  if(["bn","en"].includes(config.language)){
    localStorage.setItem("language",config.language);
    window.setAppLanguage?.(config.language);
  }
});

onAuthStateChanged(auth,async(user)=>{
  if(!user) return;
  try{
    currentMessId();
    const snapshot = await getDoc(doc(db,"settings","mess_settings"));
    const settings = snapshot.exists() ? snapshot.data() : {};
    applyCurrency(
      settings.currency || "৳",
      settings.currencyCode || "BDT",
      settings.currencyVersion || 1
    );
    if(["bn","en"].includes(settings.language)){
      localStorage.setItem("language",settings.language);
      window.setAppLanguage?.(settings.language);
    }
  }catch(error){
    console.error("Mess currency configuration could not be loaded:",error);
    applyCurrency(localStorage.getItem("messCurrencySymbol") || "৳",
      localStorage.getItem("messCurrencyCode") || "BDT",1);
  }
});
