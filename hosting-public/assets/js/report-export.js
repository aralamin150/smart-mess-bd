import {
  normalizeWorksheetRows,
  reportFileName
} from "./report-helpers.mjs";

(function(){
  const LIBRARIES = {
    xlsx: {
      globalName: "XLSX",
      url: "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js"
    },
    html2canvas: {
      globalName: "html2canvas",
      url: "https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js"
    },
    jspdf: {
      globalName: "jspdf",
      url: "https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js"
    }
  };
  const libraryLoads = new Map();
  let exporting = false;

  function notify(message, type){
    if(typeof window.showToast === "function"){
      window.showToast(message, type);
    }else{
      window.alert(message);
    }
  }

  function loadLibrary(key){
    const library = LIBRARIES[key];
    if(window[library.globalName]){
      return Promise.resolve(window[library.globalName]);
    }
    if(libraryLoads.has(key)){
      return libraryLoads.get(key);
    }

    const loading = new Promise((resolve, reject)=>{
      const script = document.createElement("script");
      script.src = library.url;
      script.async = true;
      script.onload = ()=>{
        if(window[library.globalName]){
          resolve(window[library.globalName]);
        }else{
          reject(new Error(`${key} did not initialize`));
        }
      };
      script.onerror = ()=>reject(new Error(`Unable to load ${key}`));
      document.head.appendChild(script);
    });

    libraryLoads.set(key, loading);
    loading.catch(()=>libraryLoads.delete(key));
    return loading;
  }

  function getReportFileName(){
    return reportFileName(document.title);
  }

  function reportRoot(){
    const explicit = document.querySelector("[data-export-content]");
    if(explicit){
      return explicit;
    }

    const candidates = Array.from(document.querySelectorAll(
      "#reportContent,#invoiceContent,.invoice-card,.receipt,.container-box,.report-container,.main-card,main,.main,.panel,.container,.wrap,.box"
    )).filter((element)=>element.getClientRects().length);

    candidates.sort((left, right)=>{
      const tableDifference =
        right.querySelectorAll("table").length - left.querySelectorAll("table").length;
      if(tableDifference){
        return tableDifference;
      }
      return right.innerText.trim().length - left.innerText.trim().length;
    });

    return candidates[0] || document.body;
  }

  function reportTables(){
    return Array.from(document.querySelectorAll("table"))
      .filter((table)=>
        table.getClientRects().length &&
        !table.closest(".app-report-export-toolbar,.app-accessibility-toolbar")
      );
  }

  function tableRows(table){
    let headerRowIndex = -1;
    const visibleRows = Array.from(table.rows)
      .filter((row)=>row.getClientRects().length);
    const rows = visibleRows.map((row, index)=>{
      if(headerRowIndex < 0 && row.querySelector("th")){
        headerRowIndex = index;
      }

      return Array.from(row.cells).map((cell)=>{
        const clone = cell.cloneNode(true);
        clone.querySelectorAll("button,a,svg").forEach((element)=>element.remove());
        return clone.innerText.trim().replace(/\s+/g, " ");
      });
    });

    return normalizeWorksheetRows(rows, headerRowIndex);
  }

  function addWorksheet(workbook, rows, name){
    if(!rows.length){
      return;
    }
    const sheet = window.XLSX.utils.aoa_to_sheet(rows);
    const columnCount = Math.max(...rows.map((row)=>row.length));
    sheet["!cols"] = Array.from({length:columnCount},(_, columnIndex)=>{
      const longest = Math.max(
        10,
        ...rows.map((row)=>String(row[columnIndex] || "").length)
      );
      return {wch:Math.min(40, longest + 2)};
    });
    window.XLSX.utils.book_append_sheet(
      workbook,
      sheet,
      name.slice(0, 31)
    );
  }

  function reportSummaryRows(){
    const root = reportRoot();
    const rows = Array.from(root.querySelectorAll(".cardx,.report-card"))
      .map((card)=>{
        const label = card.querySelector("small,h5,h6,p");
        const value = card.querySelector("h2,h3,h4");
        return [
          label ? label.innerText.trim() : "",
          value ? value.innerText.trim() : ""
        ];
      })
      .filter(([label, value])=>label && value);

    return rows.length ? [["Metric", "Value"], ...rows] : [];
  }

  async function exportExcel(){
    await loadLibrary("xlsx");
    const workbook = window.XLSX.utils.book_new();
    const tables = reportTables();
    addWorksheet(workbook, reportSummaryRows(), "Summary");

    tables.forEach((table, index)=>{
      addWorksheet(workbook, tableRows(table), `Report ${index + 1}`);
    });

    if(!tables.length){
      const lines = reportRoot().innerText
        .split(/\r?\n/)
        .map((line)=>line.trim())
        .filter(Boolean);
      addWorksheet(workbook, lines.map((line)=>[line]), "Report");
    }

    if(!workbook.SheetNames.length){
      throw new Error("No report data found");
    }

    window.XLSX.writeFile(workbook, `${getReportFileName()}.xlsx`);
  }

  async function captureReport(){
    await loadLibrary("html2canvas");
    const root = document.body;
    const hidden = Array.from(document.querySelectorAll(
      ".app-report-export-toolbar,.app-accessibility-toolbar,#languageToggleButton,.btn,button,input,select,.noprint,.watermark"
    )).map((element)=>({
      element,
      visibility:element.style.visibility
    }));
    const responsiveTables = Array.from(root.querySelectorAll(".table-responsive"))
      .map((element)=>({
        element,
        overflow:element.style.overflow,
        maxHeight:element.style.maxHeight,
        height:element.style.height
      }));

    hidden.forEach(({element})=>{
      element.style.visibility = "hidden";
    });
    responsiveTables.forEach(({element})=>{
      element.style.overflow = "visible";
      element.style.maxHeight = "none";
      element.style.height = "auto";
    });

    try{
      const width = Math.max(root.scrollWidth, root.clientWidth, 320);
      const height = Math.max(root.scrollHeight, root.clientHeight, 100);
      return await window.html2canvas(root, {
        backgroundColor:"#ffffff",
        scale:2,
        useCORS:true,
        logging:false,
        width,
        height,
        windowWidth:width,
        windowHeight:height,
        scrollX:0,
        scrollY:0
      });
    }finally{
      hidden.forEach(({element, visibility})=>{
        element.style.visibility = visibility;
      });
      responsiveTables.forEach(({element, overflow, maxHeight, height})=>{
        element.style.overflow = overflow;
        element.style.maxHeight = maxHeight;
        element.style.height = height;
      });
    }
  }

  function downloadBlob(blob, fileName){
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(()=>URL.revokeObjectURL(url), 1000);
  }

  async function exportJpg(){
    const canvas = await captureReport();
    const blob = await new Promise((resolve, reject)=>{
      canvas.toBlob((result)=>{
        if(result){
          resolve(result);
        }else{
          reject(new Error("Unable to create JPG image"));
        }
      }, "image/jpeg", 0.92);
    });
    downloadBlob(blob, `${getReportFileName()}.jpg`);
  }

  async function exportPdf(){
    await loadLibrary("jspdf");
    const canvas = await captureReport();
    const JsPdf = window.jspdf.jsPDF;
    const pdf = new JsPdf("p", "mm", "a4");
    const margin = 10;
    const pageWidth = pdf.internal.pageSize.getWidth() - margin * 2;
    const pageHeight = pdf.internal.pageSize.getHeight() - margin * 2;
    const pixelsPerMillimeter = canvas.width / pageWidth;
    const pageHeightPixels = Math.max(1, Math.floor(pageHeight * pixelsPerMillimeter));

    for(let top = 0, page = 0; top < canvas.height; top += pageHeightPixels, page += 1){
      const sliceHeight = Math.min(pageHeightPixels, canvas.height - top);
      const pageCanvas = document.createElement("canvas");
      pageCanvas.width = canvas.width;
      pageCanvas.height = sliceHeight;
      pageCanvas.getContext("2d").drawImage(
        canvas,
        0,
        top,
        canvas.width,
        sliceHeight,
        0,
        0,
        canvas.width,
        sliceHeight
      );
      if(page > 0){
        pdf.addPage();
      }
      pdf.addImage(
        pageCanvas.toDataURL("image/jpeg", 0.92),
        "JPEG",
        margin,
        margin,
        pageWidth,
        sliceHeight / pixelsPerMillimeter
      );
    }

    pdf.save(`${getReportFileName()}.pdf`);
  }

  async function runExport(format){
    if(exporting){
      return;
    }
    if(document.body.dataset.reportReady === "false"){
      notify("Report data is not ready yet.", "error");
      return;
    }
    exporting = true;
    try{
      if(/\bLoading\b|লোড হচ্ছে/i.test(reportRoot().innerText)){
        throw new Error("Report data is still loading. Please try again.");
      }
      if(format === "excel"){
        await exportExcel();
      }else if(format === "pdf"){
        await exportPdf();
      }else{
        await exportJpg();
      }
    }catch(error){
      console.error("Report export failed:", error);
      notify(`Report export failed: ${error.message}`, "error");
    }finally{
      exporting = false;
    }
  }

  function addExportToolbar(){
    const root = reportRoot();
    const formats = [
      ["Excel", "excel", /\bexcel\b/i],
      ["PDF", "pdf", /\bpdf\b/i],
      ["JPG", "jpg", /\bjpg\b|\bjpe?g\b/i]
    ];
    const available = new Set();
    let existingToolbar;

    Array.from(document.querySelectorAll("button,a")).forEach((element)=>{
      if(element.closest(".app-report-export-toolbar")){
        return;
      }

      const label = element.textContent.trim();
      const format = formats.find(([, , pattern])=>pattern.test(label));
      if(!format){
        return;
      }

      const [, key] = format;
      available.add(key);
      existingToolbar = existingToolbar ||
        element.closest(".noprint,.no-print,.toolbar,.nav-area,.btn-area");
      if(document.body.dataset.reportReady === "false" &&
        element instanceof HTMLButtonElement){
        element.disabled = true;
      }
      if(element.dataset.reportExportBound){
        return;
      }

      element.dataset.reportExportBound = "true";
      element.addEventListener("click", (event)=>{
        event.preventDefault();
        event.stopImmediatePropagation();
        runExport(key);
      }, true);
    });

    window.addEventListener("reportDataReady", ()=>{
      document.querySelectorAll(
        "[data-report-export-bound],.app-report-export-toolbar button"
      ).forEach((element)=>{
        if(element instanceof HTMLButtonElement){
          element.disabled = false;
        }
        element.removeAttribute("aria-disabled");
      });
    }, {once:true});

    const missing = formats.filter(([, key])=>!available.has(key));
    if(!missing.length){
      return;
    }

    const toolbar = existingToolbar || document.createElement("div");
    if(!existingToolbar){
      toolbar.className = "app-report-export-toolbar";
      toolbar.setAttribute("role", "group");
      toolbar.setAttribute("aria-label", "Export report");
    }

    missing.forEach(([label, format])=>{
      const button = document.createElement("button");
      button.type = "button";
      button.className = existingToolbar
        ? "btn btn-outline-primary ms-1"
        : "btn btn-sm btn-outline-primary";
      button.textContent = label;
      button.disabled = document.body.dataset.reportReady === "false";
      button.addEventListener("click", ()=>runExport(format));
      toolbar.appendChild(button);
    });

    if(!existingToolbar){
      root.insertBefore(toolbar, root.firstChild);
    }
  }

  document.addEventListener("DOMContentLoaded", addExportToolbar);
})();
