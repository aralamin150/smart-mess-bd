function renderConnectionStatus() {
  let banner = document.getElementById("smartMessConnectionStatus");
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "smartMessConnectionStatus";
    banner.setAttribute("role", "status");
    banner.setAttribute("aria-live", "polite");
    banner.style.cssText = "position:fixed;z-index:99999;left:0;right:0;bottom:0;padding:10px 14px;text-align:center;font:600 14px system-ui;background:#7f1d1d;color:#fff;display:none";
    document.body.append(banner);
  }
  if (!navigator.onLine) {
    banner.textContent = "অফলাইন: আগে খোলা পেজ দেখা যেতে পারে; নতুন হিসাব এন্ট্রি এখনো অফলাইনে সংরক্ষণের নিশ্চয়তা নেই।";
    banner.style.display = "block";
  } else {
    banner.textContent = "ইন্টারনেট সংযুক্ত";
    banner.style.background = "#166534";
    banner.style.display = "none";
  }
}
window.addEventListener("online", renderConnectionStatus);
window.addEventListener("offline", renderConnectionStatus);
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/service-worker.js", { scope: "/" })
      .catch(error => console.warn("Smart Mess offline shell registration failed:", error));
    renderConnectionStatus();
  }, { once: true });
}
