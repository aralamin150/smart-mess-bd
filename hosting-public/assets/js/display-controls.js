(function(){
  const MIN_ZOOM = 0.8;
  const MAX_ZOOM = 1.3;
  const MIN_FONT_SCALE = 0.8;
  const MAX_FONT_SCALE = 1.3;
  const FONT_TARGETS = "h1,h2,h3,h4,h5,h6,p,a,button,label,input,select,textarea,th,td,li,span,small,strong,em,b,legend";

  function readScale(key, fallback, min, max){
    const stored = Number.parseFloat(localStorage.getItem(key));
    return Number.isFinite(stored)
      ? Math.min(max, Math.max(min, stored))
      : fallback;
  }

  let zoom = readScale("appPageZoom", 1, MIN_ZOOM, MAX_ZOOM);
  let fontScale = 1;
  const savedFontScale = readScale("appFontScale", 1, MIN_FONT_SCALE, MAX_FONT_SCALE);
  let toolbar;

  function createButton(label, title, action){
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-sm btn-outline-secondary";
    button.textContent = label;
    button.title = title;
    button.setAttribute("aria-label", title);
    button.dataset.displayAction = action;
    return button;
  }

  function updateZoomLabel(){
    const label = toolbar && toolbar.querySelector("[data-zoom-label]");
    if(label){
      label.textContent = `${Math.round(zoom * 100)}%`;
    }
  }

  function applyZoom(value){
    zoom = Math.round(
      Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value)) * 10
    ) / 10;
    document.body.style.zoom = zoom === 1
      ? ""
      : `${Math.round(zoom * 100)}%`;
    localStorage.setItem("appPageZoom", String(zoom));
    updateZoomLabel();
  }

  function fontTargets(root){
    const elements = [];
    if(root instanceof Element && root.matches(FONT_TARGETS)){
      elements.push(root);
    }
    if(root.querySelectorAll){
      elements.push(...root.querySelectorAll(FONT_TARGETS));
    }
    return elements.filter((element)=>!element.closest(".app-accessibility-toolbar"));
  }

  function registerFontTargets(root, targetScale = fontScale){
    const elements = fontTargets(root);

    if(targetScale === 1){
      elements.forEach((element)=>{
        if(!element.dataset.appBaseFontSize){
          return;
        }
        element.style.fontSize = element.dataset.appOriginalFontSize || "";
        delete element.dataset.appBaseFontSize;
        delete element.dataset.appOriginalFontSize;
      });
      return;
    }

    elements.forEach((element)=>{
      if(element.dataset.appBaseFontSize){
        return;
      }

      const currentSize = Number.parseFloat(getComputedStyle(element).fontSize);
      if(Number.isFinite(currentSize) && currentSize > 0){
        const parentSize = element.parentElement
          ? Number.parseFloat(getComputedStyle(element.parentElement).fontSize)
          : NaN;
        const inheritedSize =
          fontScale !== 1 &&
          !element.style.fontSize &&
          currentSize === parentSize;
        element.dataset.appBaseFontSize = String(
          inheritedSize ? currentSize / fontScale : currentSize
        );
        element.dataset.appOriginalFontSize = element.style.fontSize;
      }
    });

    elements.forEach((element)=>{
      const baseSize = Number.parseFloat(element.dataset.appBaseFontSize);
      if(Number.isFinite(baseSize)){
        element.style.fontSize = `${baseSize * targetScale}px`;
      }
    });
  }

  function applyFontScale(value){
    const targetScale = Math.round(
      Math.min(MAX_FONT_SCALE, Math.max(MIN_FONT_SCALE, value)) * 10
    ) / 10;
    registerFontTargets(document.body, targetScale);
    fontScale = targetScale;
    localStorage.setItem("appFontScale", String(fontScale));
  }

  function ensureResponsiveTables(root = document.body){
    if(!window.matchMedia("(max-width: 991.98px)").matches){
      return;
    }

    const tables = [];
    if(root instanceof HTMLTableElement){
      tables.push(root);
    }
    if(root.querySelectorAll){
      tables.push(...root.querySelectorAll("table"));
    }

    tables.forEach((table)=>{
      if(!table.parentNode){
        return;
      }

      let wrapper = table.closest(".table-responsive");
      if(!wrapper){
        wrapper = document.createElement("div");
        wrapper.className = "table-responsive";
        table.parentNode.insertBefore(wrapper, table);
        wrapper.appendChild(table);
      }
      if(!wrapper.hasAttribute("tabindex")){
        wrapper.tabIndex = 0;
      }
    });
  }

  function addToolbar(){
    toolbar = document.createElement("div");
    toolbar.className = "app-accessibility-toolbar";
    toolbar.setAttribute("role", "group");
    toolbar.setAttribute("aria-label", "Page display controls");

    const zoomOut = createButton("−", "Zoom out", "zoom-out");
    const zoomLabel = document.createElement("span");
    zoomLabel.dataset.zoomLabel = "";
    zoomLabel.setAttribute("aria-live", "polite");
    const zoomIn = createButton("+", "Zoom in", "zoom-in");
    const fontDown = createButton("A−", "Decrease text size", "font-down");
    const fontUp = createButton("A+", "Increase text size", "font-up");
    const reset = createButton("↺", "Reset display settings", "reset");
    reset.className += " app-display-reset";

    toolbar.append(zoomOut, zoomLabel, zoomIn, fontDown, fontUp, reset);
    toolbar.addEventListener("click", (event)=>{
      const button = event.target.closest("[data-display-action]");
      if(!button){
        return;
      }

      switch(button.dataset.displayAction){
        case "zoom-out":
          applyZoom(zoom - 0.1);
          break;
        case "zoom-in":
          applyZoom(zoom + 0.1);
          break;
        case "font-down":
          applyFontScale(fontScale - 0.1);
          break;
        case "font-up":
          applyFontScale(fontScale + 0.1);
          break;
        case "reset":
          applyZoom(1);
          applyFontScale(1);
          break;
        default:
          break;
      }
    });

    document.body.appendChild(toolbar);
    updateZoomLabel();
  }

  document.addEventListener("DOMContentLoaded", ()=>{
    addToolbar();
    applyZoom(zoom);
    applyFontScale(savedFontScale);
    ensureResponsiveTables();
    window.addEventListener("resize", ()=>ensureResponsiveTables());

    const observer = new MutationObserver((mutations)=>{
      mutations.forEach((mutation)=>{
        mutation.addedNodes.forEach((node)=>{
          if(node instanceof Element){
            registerFontTargets(node);
            ensureResponsiveTables(node);
          }
        });
      });
    });

    observer.observe(document.body, {subtree:true, childList:true});
  });
})();
