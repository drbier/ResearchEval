/**
 * F.A.C.T. In-App Guided Tour Engine & Step Orchestration
 * Zero-dependency SVG multi-element spotlight + smart viewport positioning + modal-shift docking.
 */
(function () {
  const TOUR_STORAGE_KEY = "fact_guided_tour_seen_v1";

  let isTourOpen = false;
  let currentStepIndex = 0;
  let activeSteps = [];
  let rootEl = null;
  let tooltipEl = null;
  let maskEl = null;
  let ringsContainerEl = null;
  let pollInterval = null;
  let rafId = null;
  let lastScrolledStep = -1;
  let savedState = null;

  function hasLoadedAppraisal() {
    const resultBox = document.getElementById("resultBox");
    return Boolean(resultBox && !resultBox.classList.contains("hidden"));
  }

  function isElementVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 4 && r.height >= 12;
  }

  function buildFactTourSteps() {
    const paperLoaded = hasLoadedAppraisal();
    const steps = [
      {
        id: "welcome",
        title: "Welcome to F.A.C.T.!",
        description:
          "Find · Analyze · Contextualize · Talk — your evidence-grounded medical literature evaluation engine. Take a quick interactive tour of how F.A.C.T. helps you search verified studies, run rigorous critical appraisals, synthesize multi-paper briefings, and craft clinical commentary.",
        targetSelector: "",
        placement: "center",
      },
      {
        id: "master-nav",
        title: "The F.A.C.T. 3-Mode Workflow",
        description:
          "Switch seamlessly between the three core pillars: Find (search verified PubMed & Europe PMC literature), Analyze (deep single-paper critical appraisal with source-grounded highlights), and Contextualize (multi-paper synthesis briefings).",
        targetSelector: "#masterTabFinder & #masterTabAppraisal & #masterTabSummarizer",
        placement: "bottom",
        onEnter: () => {
          if (typeof closeSettingsModal === "function") closeSettingsModal();
        },
      },
      {
        id: "unified-input",
        title: "Instant Paper Input: PDF or Link / PMID",
        description:
          "Drop a PDF directly into F.A.C.T., or switch to Link / PMID to paste a PubMed URL, PMID, PMC ID, or DOI. F.A.C.T. automatically fetches full text when available and prepares your appraisal.",
        targetSelector: "#tabPdfBtn & #tabUrlBtn & #tabPdf, #tabPdfBtn & #tabUrlBtn & #tabUrl",
        placement: "bottom",
        onEnter: () => {
          if (typeof closeSettingsModal === "function") closeSettingsModal();
          if (typeof switchMasterMode === "function") switchMasterMode("appraisal");
        },
      },
      {
        id: "finder-mode",
        title: "Find: Search Verified Medical Literature",
        description:
          "Describe a clinical question or topic in plain language to search PubMed and Europe PMC. From the results, you can inspect abstracts, open full text, launch a single-paper Appraisal, or queue multiple papers directly into Contextualize.",
        targetSelector: "#finderSearchInput & #finderSubmitBtn, #finderContainer",
        placement: "bottom",
        onEnter: () => {
          if (typeof closeSettingsModal === "function") closeSettingsModal();
          if (typeof switchMasterMode === "function") switchMasterMode("finder");
        },
      },
    ];

    if (paperLoaded) {
      steps.push(
        {
          id: "study-framework",
          title: "Study Design Triage & Framework Selector",
          description:
            "F.A.C.T. automatically detects the study design (RCT, Observational, Meta-Analysis, Biomarker, Diagnostic Accuracy, etc.) and applies specialized methodological rules. Hover for rule details or click to switch frameworks and re-analyze.",
          targetSelector: "#studyBadgeBtn, #masterTabAppraisal",
          placement: "bottom",
          onEnter: () => {
            if (typeof closeSettingsModal === "function") closeSettingsModal();
            if (typeof switchMasterMode === "function") switchMasterMode("appraisal");
          },
        },
        {
          id: "appraisal-tabs",
          title: "Analyze & Talk: Four Deep-Dive Tabs",
          description:
            "Explore the structured Clinical Analysis, ask targeted questions in Ask, inspect the reasoning trail in Show Thinking / Audit, or draft and adversarial-QC social/clinical posts in Commentary & QC.",
          targetSelector:
            "#leftTabAppraisalBtn & #leftTabAskBtn & #leftTabThinkingBtn & #leftTabCommentaryBtn",
          placement: "bottom",
          onEnter: () => {
            if (typeof switchMasterMode === "function") switchMasterMode("appraisal");
            if (typeof switchLeftTab === "function") switchLeftTab("appraisal");
          },
        },
        {
          id: "challenge-export",
          title: "Challenge / Update & One-Click Export",
          description:
            "Use Challenge / Update to paste an external critique or verify specific claims against the manuscript, and open Export / Copy to copy WordPress-ready Visual/HTML formatting, Markdown, or PDF reports.",
          targetSelector: "#appraisalDiscussToggleBtn & #exportMenuBtn",
          placement: "bottom",
          onEnter: () => {
            if (typeof switchMasterMode === "function") switchMasterMode("appraisal");
          },
        },
        {
          id: "source-inspector",
          title: "Interactive PDF Source Inspector",
          description:
            "Click any coordinate pill in the analysis to jump straight to the exact page and highlighted passage in the original manuscript—keeping every clinical takeaway auditable and grounded in the source PDF.",
          targetSelector: "#rightPane",
          placement: "left",
          onEnter: () => {
            if (typeof switchMasterMode === "function") switchMasterMode("appraisal");
          },
        }
      );
    } else {
      steps.push({
        id: "analyze-overview",
        title: "Analyze: Split-Pane Appraisal & Source Inspector",
        description:
          "Once you upload a PDF or fetch a PMID, Analyze opens a split-pane workspace: structured Clinical Analysis, interactive Ask Q&A, Show Thinking / Audit, Commentary & Adversarial QC on the left—paired with a live highlighted PDF Source Inspector on the right.",
        targetSelector: "#masterTabAppraisal & #tabPdf, #masterTabAppraisal & #tabUrl",
        placement: "bottom",
        onEnter: () => {
          if (typeof closeSettingsModal === "function") closeSettingsModal();
          if (typeof switchMasterMode === "function") switchMasterMode("appraisal");
        },
      });
    }

    steps.push(
      {
        id: "summarizer-mode",
        title: "Contextualize: Multi-Paper Science Briefings",
        description:
          "Paste multiple URLs, PMIDs, or DOIs (or send papers over from Find) to generate a synthesized Science Briefing across studies—complete with WordPress/Markdown export and a built-in Verify & Discuss panel.",
        targetSelector: "#summarizerUrlsInput & #summarizerSubmitBtn, #summarizerContainer",
        placement: "bottom",
        onEnter: () => {
          if (typeof closeSettingsModal === "function") closeSettingsModal();
          if (typeof switchMasterMode === "function") switchMasterMode("summarizer");
        },
      },
      {
        id: "summarizer-voice",
        title: "Clinician Voice & Custom Framing",
        description:
          "Select Neutral Clinical or your personalized Clinician Voice preset, and add optional custom instructions to tailor the briefing's audience, tone, or clinical focus.",
        targetSelector: "#summarizerVoicePresetSelect & #summarizerCustomPrompt",
        placement: "bottom",
        onEnter: () => {
          if (typeof switchMasterMode === "function") switchMasterMode("summarizer");
        },
      },
      {
        id: "library-mode",
        title: "Library: Saved Appraisals & Folders",
        description:
          "Every saved appraisal lives in your Library. Filter by keyword, sort by date or title, organize papers into custom folders, and reopen any previous appraisal—including its commentary—with one click.",
        targetSelector: "#masterTabLibrary & #libraryFilterInput & #librarySortSelect, #masterTabLibrary",
        placement: "bottom",
        onEnter: () => {
          if (typeof closeSettingsModal === "function") closeSettingsModal();
          if (typeof switchMasterMode === "function") switchMasterMode("library");
        },
      },
      {
        id: "settings-appearance",
        title: "Settings (1/2): Theme & Highlight Palette",
        description:
          "Switch between Light and Dark mode and pick your preferred Highlight Color. Your chosen accent tints buttons, active tabs, and PDF evidence highlight boxes across the entire workspace.",
        targetSelector: "#settingsModalPanel",
        placement: "right",
        dockPosition: "side-right",
        onEnter: () => {
          if (typeof openSettingsModal === "function") openSettingsModal();
          if (typeof switchSettingsTab === "function") switchSettingsTab("appearance");
        },
      },
      {
        id: "settings-clinician",
        title: "Settings (2/2): Default View & Clinician Voice Profile",
        description:
          "Choose which F.A.C.T. mode opens on startup, define your therapeutic lens and preferred terminology, and add writing exemplars so Commentary & Contextualize match your authentic clinical voice.",
        targetSelector: "#settingsModalPanel",
        placement: "right",
        dockPosition: "side-right",
        onEnter: () => {
          if (typeof openSettingsModal === "function") openSettingsModal();
          if (typeof switchSettingsTab === "function") switchSettingsTab("clinician");
        },
      },
      {
        id: "replay-tour",
        title: "You're Ready — Replay Anytime!",
        description:
          "Click the Tour button next to Settings anytime you want a refresher (and when a paper is loaded, the tour even spotlights the live Split-Pane Appraisal & Source Inspector tools). Tip: use ← / → arrow keys or Esc during any tour.",
        targetSelector: "#guidedTourBtn & #settingsBtn",
        placement: "bottom",
        onEnter: () => {
          if (typeof closeSettingsModal === "function") closeSettingsModal();
          if (savedState && savedState.masterMode && typeof switchMasterMode === "function") {
            switchMasterMode(savedState.masterMode);
          }
        },
      }
    );

    return steps;
  }

  function measureSelectorRects(selectorString) {
    if (!selectorString) return { rects: [], unionRect: null, firstEl: null };

    const fallbackGroups = selectorString
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    for (const group of fallbackGroups) {
      const unionSelectors = group
        .split("&")
        .map((s) => s.trim())
        .filter(Boolean);
      const visibleRects = [];
      let firstEl = null;
      let allSegmentsMatched = true;

      for (const sel of unionSelectors) {
        let segmentMatched = false;
        let matches;
        try {
          matches = document.querySelectorAll(sel);
        } catch {
          allSegmentsMatched = false;
          break;
        }
        for (const el of Array.from(matches)) {
          if (isElementVisible(el)) {
            if (!firstEl) firstEl = el;
            visibleRects.push(el.getBoundingClientRect());
            segmentMatched = true;
            break;
          }
        }
        if (!segmentMatched) {
          allSegmentsMatched = false;
          break;
        }
      }

      if (allSegmentsMatched && visibleRects.length > 0) {
        const left = Math.min(...visibleRects.map((r) => r.left));
        const top = Math.min(...visibleRects.map((r) => r.top));
        const right = Math.max(...visibleRects.map((r) => r.right));
        const bottom = Math.max(...visibleRects.map((r) => r.bottom));
        return {
          rects: visibleRects,
          unionRect: { left, top, right, bottom, width: right - left, height: bottom - top },
          firstEl,
        };
      }
    }

    return { rects: [], unionRect: null, firstEl: null };
  }

  function applyTooltipPosition(step, highlightRects, unionRect) {
    if (!tooltipEl) return;

    const windowWidth = window.innerWidth || 1280;
    const windowHeight = window.innerHeight || 800;
    const measuredHeight = tooltipEl.getBoundingClientRect().height || 240;

    // Reset positioning props before applying new ones
    tooltipEl.style.top = "";
    tooltipEl.style.left = "";
    tooltipEl.style.right = "";
    tooltipEl.style.bottom = "";
    tooltipEl.style.transform = "";

    if (step.dockPosition === "bottom-right" && windowWidth >= 640) {
      tooltipEl.style.bottom = "24px";
      tooltipEl.style.right = "24px";
      tooltipEl.style.width = `${Math.min(390, windowWidth - 32)}px`;
      return;
    }

    if (step.dockPosition === "side-right" && windowWidth >= 1024) {
      const tooltipWidth = 370;
      const modalRight = unionRect ? unionRect.right : windowWidth - 410;
      const left = Math.max(16, Math.min(modalRight + 16, windowWidth - tooltipWidth - 16));
      const desiredTop = unionRect
        ? unionRect.top + Math.max(0, (unionRect.height - measuredHeight) / 2)
        : (windowHeight - measuredHeight) / 2;
      const clampedTop = Math.max(16, Math.min(desiredTop, windowHeight - measuredHeight - 16));
      tooltipEl.style.top = `${clampedTop}px`;
      tooltipEl.style.left = `${left}px`;
      tooltipEl.style.width = `${tooltipWidth}px`;
      return;
    }

    if (!unionRect) {
      tooltipEl.style.top = "50%";
      tooltipEl.style.left = "50%";
      tooltipEl.style.transform = "translate(-50%, -50%)";
      tooltipEl.style.width = "min(440px, calc(100vw - 24px))";
      return;
    }

    const margin = 16;
    const isLandscape = step.layout === "landscape" && windowWidth >= 768;
    const tooltipWidth = isLandscape
      ? Math.min(780, windowWidth - 32)
      : Math.min(390, windowWidth - 24);

    if (windowWidth < 640) {
      const placeAbove = unionRect.bottom > windowHeight * 0.55;
      tooltipEl.style.left = "50%";
      tooltipEl.style.transform = "translateX(-50%)";
      tooltipEl.style.width = `${tooltipWidth}px`;
      if (placeAbove) {
        tooltipEl.style.top = "16px";
      } else {
        tooltipEl.style.bottom = "16px";
      }
      return;
    }

    const clampTop = (desiredTop) =>
      Math.max(16, Math.min(desiredTop, windowHeight - measuredHeight - 16));
    const clampLeft = (desiredLeft) =>
      Math.max(16, Math.min(desiredLeft, windowWidth - tooltipWidth - 16));

    tooltipEl.style.width = `${tooltipWidth}px`;

    switch (step.placement) {
      case "right": {
        const rightSpace = windowWidth - unionRect.right - margin;
        const left =
          rightSpace >= tooltipWidth + 16
            ? unionRect.right + margin
            : clampLeft(unionRect.left - tooltipWidth - margin);
        const desiredTop =
          unionRect.height > windowHeight * 0.7
            ? (windowHeight - measuredHeight) / 2
            : unionRect.top;
        tooltipEl.style.top = `${clampTop(desiredTop)}px`;
        tooltipEl.style.left = `${clampLeft(left)}px`;
        break;
      }
      case "left": {
        const primaryRect =
          highlightRects.length > 1 ? highlightRects[highlightRects.length - 1] : unionRect;
        const leftSpace = primaryRect.left - margin;
        const left =
          leftSpace >= tooltipWidth + 16
            ? clampLeft(primaryRect.left - tooltipWidth - margin)
            : clampLeft(unionRect.left - tooltipWidth - margin);
        const desiredTop =
          primaryRect.height > windowHeight * 0.7
            ? (windowHeight - measuredHeight) / 2
            : primaryRect.top;
        tooltipEl.style.top = `${clampTop(desiredTop)}px`;
        tooltipEl.style.left = `${left}px`;
        break;
      }
      case "bottom": {
        const spaceBelow = windowHeight - unionRect.bottom - margin;
        const spaceAbove = unionRect.top - margin;
        const centerX = unionRect.left + unionRect.width / 2 - tooltipWidth / 2;
        if (spaceBelow >= measuredHeight + 16) {
          tooltipEl.style.top = `${unionRect.bottom + margin}px`;
          tooltipEl.style.left = `${clampLeft(centerX)}px`;
        } else if (spaceAbove >= measuredHeight + 16) {
          tooltipEl.style.top = `${Math.max(16, unionRect.top - margin - measuredHeight)}px`;
          tooltipEl.style.left = `${clampLeft(centerX)}px`;
        } else {
          tooltipEl.style.top = `${clampTop(windowHeight - measuredHeight - 16)}px`;
          tooltipEl.style.left = `${clampLeft(windowWidth - tooltipWidth - 24)}px`;
        }
        break;
      }
      case "top": {
        const spaceAbove = unionRect.top - margin;
        const spaceBelow = windowHeight - unionRect.bottom - margin;
        const centerX = unionRect.left + unionRect.width / 2 - tooltipWidth / 2;
        if (spaceAbove >= measuredHeight + 12) {
          tooltipEl.style.top = `${Math.max(12, unionRect.top - margin - measuredHeight)}px`;
          tooltipEl.style.left = `${clampLeft(centerX)}px`;
        } else if (spaceBelow >= measuredHeight + 12) {
          tooltipEl.style.top = `${unionRect.bottom + margin}px`;
          tooltipEl.style.left = `${clampLeft(centerX)}px`;
        } else {
          tooltipEl.style.top = `${Math.max(12, unionRect.top - measuredHeight - 8)}px`;
          tooltipEl.style.left = `${clampLeft(centerX)}px`;
        }
        break;
      }
      default:
        tooltipEl.style.top = "50%";
        tooltipEl.style.left = "50%";
        tooltipEl.style.transform = "translate(-50%, -50%)";
        tooltipEl.style.width = "min(440px, calc(100vw - 24px))";
    }
  }

  function updateSpotlight(shouldScroll) {
    if (!isTourOpen || !rootEl) return;
    const step = activeSteps[currentStepIndex];
    if (!step) return;

    const { rects, unionRect, firstEl } = measureSelectorRects(step.targetSelector);

    if (shouldScroll && firstEl) {
      const scrollBlock = step.placement === "top" ? "end" : "nearest";
      try {
        firstEl.scrollIntoView({ behavior: "smooth", block: scrollBlock, inline: "nearest" });
      } catch {
        // Ignore
      }
    }

    // Update SVG mask cutouts
    if (maskEl) {
      const cutouts = rects
        .map(
          (r) =>
            `<rect x="${r.left - 6}" y="${r.top - 6}" width="${r.width + 12}" height="${
              r.height + 12
            }" rx="12" fill="black" />`
        )
        .join("");
      maskEl.innerHTML = `<rect width="100%" height="100%" fill="white" />${cutouts}`;
    }

    // Update pulse rings
    if (ringsContainerEl) {
      ringsContainerEl.innerHTML = rects
        .map(
          (r) =>
            `<div class="tour-highlight-ring" style="top:${r.top - 6}px;left:${
              r.left - 6
            }px;width:${r.width + 12}px;height:${r.height + 12}px;"></div>`
        )
        .join("");
    }

    applyTooltipPosition(step, rects, unionRect);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderStep() {
    if (!isTourOpen || !rootEl) return;
    const step = activeSteps[currentStepIndex];
    if (!step) return;

    if (step.dockPosition === "side-right") {
      document.body.setAttribute("data-tour-modal-shift", "true");
    } else {
      document.body.removeAttribute("data-tour-modal-shift");
    }

    if (typeof step.onEnter === "function") {
      try {
        step.onEnter();
      } catch (err) {
        console.warn("[FACT GuidedTour] onEnter error:", err);
      }
    }

    const isLast = currentStepIndex === activeSteps.length - 1;
    const progressPct = ((currentStepIndex + 1) / activeSteps.length) * 100;

    tooltipEl.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
        <div class="tour-eyebrow" style="display:flex;align-items:center;gap:6px;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.1em;">
          <span>✨</span>
          <span>F.A.C.T. Guided Tour · Step ${currentStepIndex + 1} of ${activeSteps.length}</span>
        </div>
        <button type="button" data-tour-action="close" aria-label="Close tour" style="background:none;border:none;color:#94a3b8;cursor:pointer;padding:2px;font-size:16px;line-height:1;">✕</button>
      </div>
      <h3 style="font-size:17px;font-weight:800;line-height:1.25;margin:0 0 8px 0;">${escapeHtml(step.title)}</h3>
      <p style="font-size:13px;line-height:1.55;margin:0 0 16px 0;opacity:0.85;">${escapeHtml(step.description)}</p>
      <div style="width:100%;height:4px;background:rgba(148,163,184,0.25);border-radius:999px;overflow:hidden;margin-bottom:14px;">
        <div class="tour-progress-fill" style="height:100%;width:${progressPct}%;"></div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;">
        <button type="button" data-tour-action="close" style="background:none;border:none;color:#94a3b8;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;cursor:pointer;padding:4px 0;">Skip Tour</button>
        <div style="display:flex;align-items:center;gap:8px;">
          ${
            currentStepIndex > 0
              ? `<button type="button" data-tour-action="back" aria-label="Previous step" style="padding:7px 11px;border-radius:10px;border:1px solid rgba(148,163,184,0.35);background:transparent;color:inherit;font-size:12px;font-weight:700;cursor:pointer;">← Back</button>`
              : ""
          }
          <button type="button" data-tour-action="next" class="tour-next-btn" style="padding:8px 16px;border-radius:10px;border:none;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.05em;cursor:pointer;">
            ${isLast ? "Finish ✓" : "Next →"}
          </button>
        </div>
      </div>
    `;

    const shouldScroll = lastScrolledStep !== currentStepIndex;
    lastScrolledStep = currentStepIndex;

    // Immediate paint + delayed re-measure after DOM/modal transitions settle
    updateSpotlight(false);
    setTimeout(() => updateSpotlight(shouldScroll), 160);
  }

  function handleResizeOrScroll() {
    if (!isTourOpen) return;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => updateSpotlight(false));
  }

  function handleKeyDown(e) {
    if (!isTourOpen) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeFactGuidedTour();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      nextStep();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      prevStep();
    }
  }

  function nextStep() {
    if (currentStepIndex < activeSteps.length - 1) {
      currentStepIndex += 1;
      renderStep();
    } else {
      closeFactGuidedTour();
    }
  }

  function prevStep() {
    if (currentStepIndex > 0) {
      currentStepIndex -= 1;
      renderStep();
    }
  }

  function startFactGuidedTour() {
    if (isTourOpen) return;

    savedState = {
      masterMode:
        (window.ResearchAppState && window.ResearchAppState.currentMasterMode) || "appraisal",
    };

    activeSteps = buildFactTourSteps();
    currentStepIndex = 0;
    lastScrolledStep = -1;
    isTourOpen = true;

    rootEl = document.createElement("div");
    rootEl.id = "app-guided-tour-root";
    rootEl.setAttribute("role", "dialog");
    rootEl.setAttribute("aria-modal", "true");
    rootEl.setAttribute("aria-label", "F.A.C.T. Guided Tour");
    rootEl.innerHTML = `
      <svg class="tour-backdrop-svg">
        <defs>
          <mask id="fact-guided-tour-mask">
            <rect width="100%" height="100%" fill="white" />
          </mask>
        </defs>
        <rect class="tour-backdrop-rect" width="100%" height="100%" fill="rgba(0, 0, 0, 0.65)" mask="url(#fact-guided-tour-mask)" />
      </svg>
      <div class="tour-rings-container"></div>
      <div class="tour-tooltip-card"></div>
    `;

    document.body.appendChild(rootEl);
    maskEl = rootEl.querySelector("#fact-guided-tour-mask");
    ringsContainerEl = rootEl.querySelector(".tour-rings-container");
    tooltipEl = rootEl.querySelector(".tour-tooltip-card");

    tooltipEl.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-tour-action]");
      if (!btn) return;
      const action = btn.getAttribute("data-tour-action");
      if (action === "close") closeFactGuidedTour();
      else if (action === "next") nextStep();
      else if (action === "back") prevStep();
    });

    window.addEventListener("resize", handleResizeOrScroll);
    window.addEventListener("scroll", handleResizeOrScroll, true);
    window.addEventListener("keydown", handleKeyDown, true);
    pollInterval = setInterval(() => updateSpotlight(false), 250);

    renderStep();
  }

  function closeFactGuidedTour() {
    if (!isTourOpen) return;
    isTourOpen = false;

    document.body.removeAttribute("data-tour-modal-shift");

    if (typeof closeSettingsModal === "function") {
      closeSettingsModal();
    }
    if (savedState && savedState.masterMode && typeof switchMasterMode === "function") {
      switchMasterMode(savedState.masterMode);
    }

    if (pollInterval) {
      clearInterval(pollInterval);
      pollInterval = null;
    }
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    window.removeEventListener("resize", handleResizeOrScroll);
    window.removeEventListener("scroll", handleResizeOrScroll, true);
    window.removeEventListener("keydown", handleKeyDown, true);

    if (rootEl && rootEl.parentNode) {
      rootEl.parentNode.removeChild(rootEl);
    }
    rootEl = null;
    tooltipEl = null;
    maskEl = null;
    ringsContainerEl = null;

    try {
      localStorage.setItem(TOUR_STORAGE_KEY, "true");
    } catch {
      // Ignore storage errors
    }
  }

  window.startFactGuidedTour = startFactGuidedTour;
  window.closeFactGuidedTour = closeFactGuidedTour;
})();
