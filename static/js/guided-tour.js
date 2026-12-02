/**
 * F.A.C.T. In-App Guided Tour Engine & Visual Demo Sandbox
 * Zero-dependency SVG multi-element spotlight + smart viewport positioning + modal-shift docking.
 * Injects rich, read-only visual examples for every phase (Find, Analyze, Ask, Audit, Challenge,
 * Commentary & QC, Export, Contextualize, Library, Settings) and 100% restores prior UI state on close.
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
  let snapshot = null;

  // ---------------------------------------------------------------------------
  // Rich Read-Only Visual Demo Fixtures (KiSel-10 CoQ10 + Selenium RCT Example)
  // ---------------------------------------------------------------------------
  const DEMO_FINDER_QUERY =
    "CoQ10 reduced cardiovascular mortality in elderly Swedish cohort, 5 year follow up";

  const DEMO_FINDER_PAPERS = [
    {
      title:
        "Cardiovascular mortality and N-terminal-proBNP reduced after combined selenium and coenzyme Q10 supplementation: a 5-year prospective randomized double-blind placebo-controlled trial among elderly Swedish citizens",
      authors: ["Alehagen U", "Johansson P", "Björnstedt M", "Rosén A", "Dahlström U"],
      journal: "International Journal of Cardiology",
      year: 2013,
      pmid: "22626835",
      pmcid: "PMC3645120",
      has_full_text: true,
      source: "Europe PMC",
      match_score: 97,
      url: "https://pubmed.ncbi.nlm.nih.gov/22626835/",
      pmc_url: "https://europepmc.org/articles/PMC3645120",
      grounded_summary:
        "In 443 community-dwelling elderly Swedish citizens randomized to 200 mg/day CoQ10 + 200 mcg/day selenium vs. placebo over 48 months (5.2-year median follow-up), cardiovascular mortality was significantly lower in the active group (5.9% vs. 12.6%; HR 0.46, 95% CI 0.25–0.85, p = 0.015), accompanied by lower NT-proBNP and improved cardiac function on echocardiography.",
    },
    {
      title:
        "Still reduced cardiovascular mortality 12 years after supplementation with selenium and coenzyme Q10 for four years: A validation of previous 10-year follow-up results of a prospective randomized double-blind placebo-controlled trial in elderly",
      authors: ["Alehagen U", "Aaseth J", "Alexander J", "Johansson P"],
      journal: "PLoS ONE",
      year: 2018,
      pmid: "29641571",
      pmcid: "PMC5894963",
      has_full_text: true,
      source: "PubMed + Europe PMC",
      match_score: 92,
      url: "https://pubmed.ncbi.nlm.nih.gov/29641571/",
      pmc_url: "https://europepmc.org/articles/PMC5894963",
      grounded_summary:
        "Extended 12-year follow-up of the Swedish KiSel-10 cohort confirmed persistent protection against cardiovascular mortality (HR 0.59, 95% CI 0.42–0.81, p = 0.001) even 8 years after stopping the 4-year CoQ10 + selenium intervention.",
    },
    {
      title:
        "The effect of coenzyme Q10 on morbidity and mortality in chronic heart failure: results from Q-SYMBIO: a randomized double-blind trial",
      authors: ["Mortensen SA", "Rosenfeldt F", "Kumar A", "Dolliner P"],
      journal: "JACC: Heart Failure",
      year: 2014,
      pmid: "25282031",
      has_full_text: false,
      source: "PubMed",
      match_score: 84,
      url: "https://pubmed.ncbi.nlm.nih.gov/25282031/",
      grounded_summary:
        "Multicenter RCT (n = 420) in moderate-to-severe heart failure showing 300 mg/day CoQ10 significantly reduced major adverse cardiovascular events (15% vs. 26%, HR 0.50, p = 0.003) and cardiovascular mortality at 2 years.",
    },
  ];

  const DEMO_ANALYSIS_HTML = `
    <div class="space-y-4 text-xs sm:text-sm">
      <div class="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 flex flex-wrap items-center justify-between gap-2">
        <div>
          <span class="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">Interactive Tour Example · Grounded Critical Appraisal</span>
          <h2 class="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5 leading-snug">
            KiSel-10 RCT: Selenium + CoQ10 &amp; 5-Year Cardiovascular Mortality in Elderly Swedish Citizens
          </h2>
        </div>
        <span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
          Evidence Grade: Moderate-High (RCT)
        </span>
      </div>

      <div>
        <h3 class="text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400 mb-1.5">1. Clinical Bottom Line &amp; Primary Endpoint</h3>
        <p class="leading-relaxed text-slate-700 dark:text-slate-300">
          In this 5-year double-blind RCT of 443 healthy elderly Swedish participants (mean age 78), daily supplementation with 200 mg CoQ10 + 200 mcg organic selenium reduced cardiovascular mortality by more than half (<strong>5.9% vs. 12.6%</strong>; adjusted HR <strong>0.46</strong>, 95% CI 0.25–0.85, <em>p</em> = 0.015)
          <button type="button" data-tour-demo-pill="primary" class="anchor-pill active inline-flex items-center px-2 py-0.5 mx-0.5 text-[11px] font-semibold rounded border cursor-pointer">📍 Page 5 · Results · Table 2</button>
          alongside significant reductions in NT-proBNP levels and preserved left ventricular ejection fraction.
          <button type="button" class="anchor-pill inline-flex items-center px-2 py-0.5 mx-0.5 text-[11px] font-semibold rounded border cursor-pointer">📍 Page 6 · Echo Substudy</button>
        </p>
      </div>

      <div>
        <h3 class="text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400 mb-1.5">2. Methodological Rigor &amp; Bias Check</h3>
        <ul class="list-disc list-inside space-y-1.5 text-slate-700 dark:text-slate-300">
          <li><strong>Randomization &amp; Blinding:</strong> Computer-generated block randomization with identical placebo capsules; outcome adjudicators blinded to allocation. <button type="button" class="anchor-pill inline-flex items-center px-2 py-0.5 mx-0.5 text-[11px] font-semibold rounded border cursor-pointer">📍 Page 3 · Methods</button></li>
          <li><strong>Baseline Deficiency Context:</strong> Mean baseline serum selenium was low (67.1 mcg/L), typical of Northern Europe—limiting direct extrapolation to selenium-replete U.S. populations. <button type="button" class="anchor-pill inline-flex items-center px-2 py-0.5 mx-0.5 text-[11px] font-semibold rounded border cursor-pointer">📍 Page 7 · Discussion</button></li>
          <li><strong>Attrition &amp; Sample Size:</strong> 443 enrolled with modest event count (41 CV deaths total), resulting in wide confidence intervals (0.25–0.85). <button type="button" class="anchor-pill inline-flex items-center px-2 py-0.5 mx-0.5 text-[11px] font-semibold rounded border cursor-pointer">📍 Page 5 · CONSORT Flow</button></li>
        </ul>
      </div>
    </div>
  `;

  const DEMO_PDF_PAGE_HTML = `
    <div class="w-full max-w-xl bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700 shadow-sm p-6 text-left space-y-3 text-slate-700 dark:text-slate-300">
      <div class="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-2 text-[10px] font-mono text-slate-400">
        <span>Int J Cardiol. 2013;167(5):1860–1866</span>
        <span>Page 5 of 9</span>
      </div>
      <div class="text-xs font-bold uppercase tracking-wide text-slate-800 dark:text-slate-100">3.2. Cardiovascular Mortality (Primary Outcome)</div>
      <p class="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
        During the median follow-up period of 5.2 years (1,900 days), all participants were tracked through the Swedish National Cause of Death Register with zero loss to mortality follow-up.
      </p>
      <div data-tour-demo-highlight="true" class="p-3 rounded-md border-2 transition-all text-[12px] leading-relaxed font-medium text-slate-900 dark:text-slate-100" style="background-color: var(--highlight-soft-bg, rgba(245, 158, 11, 0.18)); border-color: var(--highlight-hex, #d97706); box-shadow: 0 0 0 3px var(--highlight-ring-glow, rgba(251, 191, 36, 0.35));">
        "Cardiovascular mortality occurred in 13 of 221 participants (5.9%) in the active selenium + CoQ10 group compared with 28 of 222 participants (12.6%) in the placebo group (multivariable adjusted HR 0.46; 95% CI 0.25–0.85; p = 0.015)."
      </div>
      <p class="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
        Kaplan–Meier survival curves diverged after approximately 24 months of supplementation and remained separated through study completion (log-rank test p = 0.015).
      </p>
    </div>
  `;

  const DEMO_ASK_HTML = `
    <div class="space-y-3 text-xs">
      <div class="flex justify-end">
        <div class="max-w-[85%] rounded-2xl rounded-tr-xs bg-sky-600 text-white px-3.5 py-2.5 shadow-2xs">
          Were the cardiovascular mortality benefits still statistically significant after adjusting for baseline age, hypertension, and NYHA class?
        </div>
      </div>
      <div class="flex justify-start">
        <div class="max-w-[92%] rounded-2xl rounded-tl-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-4 py-3 shadow-2xs space-y-2 text-slate-700 dark:text-slate-200">
          <div class="text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-400">Source-Grounded Answer</div>
          <p class="leading-relaxed">
            <strong>Yes.</strong> In the multivariable Cox proportional hazards regression adjusting for age, gender, smoking, hypertension, diabetes, ischemic heart disease, and NYHA class III, active supplementation remained independently protective (<strong>HR 0.46, 95% CI 0.25–0.85, p = 0.015</strong>)
            <button type="button" class="anchor-pill inline-flex items-center px-2 py-0.5 mx-0.5 text-[10px] font-semibold rounded border">📍 Page 5 · Table 3</button>.
          </p>
          <p class="text-[11px] text-slate-500 dark:text-slate-400 italic">
            Caveat: Because the trial combined selenium + CoQ10 in a selenium-deficient Swedish cohort, individual nutrient attribution cannot be separated from this dataset alone.
          </p>
        </div>
      </div>
    </div>
  `;

  const DEMO_THINKING_HTML = `
    <div class="space-y-3 text-xs">
      <div class="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5">
        <div class="flex items-center justify-between">
          <span class="font-bold text-slate-800 dark:text-slate-100">🎯 Framework Triage Decision: FW_A (Randomized Controlled Trial)</span>
          <span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-mono text-[10px] font-bold">14 Rules Applied</span>
        </div>
        <p class="text-slate-600 dark:text-slate-300 leading-relaxed">
          Detected prospective double-blind parallel-group RCT with hard clinical mortality endpoint and 5-year registry follow-up. Selected <strong>FW_A</strong> methodological rubric.
        </p>
      </div>
      <div class="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2">
        <div class="font-bold text-slate-800 dark:text-slate-100">📋 Grounded Methodological Audit Trace</div>
        <div class="space-y-1.5">
          <div class="flex items-start gap-2"><span class="text-emerald-600 font-bold">✓</span><span><strong>R-RCT-01 (Allocation &amp; Blinding):</strong> Verified computer-generated randomization &amp; blinded endpoint committee (Page 3).</span></div>
          <div class="flex items-start gap-2"><span class="text-emerald-600 font-bold">✓</span><span><strong>R-RCT-04 (Hard vs. Surrogate Endpoints):</strong> Primary outcome is hard CV mortality backed by national death registry, plus NT-proBNP biomarker concordance (Page 5).</span></div>
          <div class="flex items-start gap-2"><span class="text-amber-600 font-bold">⚠</span><span><strong>R-RCT-09 (External Validity / Baseline Status):</strong> Flagged low baseline Swedish selenium (67.1 mcg/L) as a key generalizability boundary for U.S. patients (Page 7).</span></div>
          <div class="flex items-start gap-2"><span class="text-amber-600 font-bold">⚠</span><span><strong>R-RCT-11 (Co-Intervention Confounding):</strong> Combined selenium + CoQ10 arm prevents isolating monotherapy effect size.</span></div>
        </div>
      </div>
    </div>
  `;

  const DEMO_CHALLENGE_FEED_HTML = `
    <div class="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs space-y-1.5">
      <div class="flex items-center justify-between">
        <span class="font-bold text-slate-800 dark:text-slate-100">⚖️ Verification Against Manuscript</span>
        <span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-bold text-[10px]">CONFIRMED · READY TO APPLY</span>
      </div>
      <p class="text-slate-600 dark:text-slate-300 leading-relaxed">
        <strong>Critique Checked:</strong> "Highlight that all-cause mortality did not reach statistical significance at 5 years."<br/>
        <strong>Manuscript Evidence:</strong> Confirmed on Page 5 — cardiovascular mortality was significantly reduced (5.9% vs. 12.6%, <em>p</em> = 0.015), whereas all-cause mortality difference did not reach significance at 5 years. You can apply this refinement or Undo anytime.
      </p>
    </div>
  `;

  const DEMO_COMMENTARY_TEXT =
    "A landmark 5-year Swedish RCT (KiSel-10, n=443) found that combining 200 mg CoQ10 + 200 mcg selenium cut cardiovascular mortality in half among elderly adults (5.9% vs. 12.6%, HR 0.46, p=0.015) and lowered NT-proBNP.\n\nImportant clinical nuance: participants started with low European baseline selenium (67 mcg/L) and both nutrients were given together—so test baseline status rather than assuming identical magnitude in selenium-replete patients.";

  const DEMO_QC_FEED_HTML = `
    <div class="p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs space-y-1">
      <div class="font-bold text-emerald-800 dark:text-emerald-300">✓ All Numerical Claims Verified Against Source PDF</div>
      <div class="text-slate-600 dark:text-slate-300">• Sample size (n=443), dosing (200 mg CoQ10 + 200 mcg Se), mortality rates (5.9% vs. 12.6%), HR 0.46, p=0.015, and baseline selenium (67 mcg/L) match manuscript verbatim.</div>
      <div class="text-slate-600 dark:text-slate-300">• Generalizability caveat properly stated; zero causal overclaim detected.</div>
    </div>
  `;

  const DEMO_SUMMARIZER_URLS =
    "https://pubmed.ncbi.nlm.nih.gov/22626835/\nhttps://pubmed.ncbi.nlm.nih.gov/29641571/\nhttps://pubmed.ncbi.nlm.nih.gov/25282031/";

  const DEMO_SUMMARIZER_HTML = `
    <div class="space-y-3 text-xs sm:text-sm">
      <h3 class="text-base font-bold text-slate-900 dark:text-slate-100">Clinical Science Briefing: CoQ10 &amp; Selenium in Cardiovascular Mortality</h3>
      <p class="text-slate-700 dark:text-slate-300 leading-relaxed">
        Across three randomized controlled trials (<strong>KiSel-10 5-yr</strong>, <strong>KiSel-10 12-yr validation</strong>, and <strong>Q-SYMBIO</strong>; combined <em>N</em> = 863), CoQ10-based supplementation consistently reduced cardiovascular mortality (HR 0.46–0.59) and major adverse cardiac events in elderly and heart-failure populations.
      </p>
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse text-xs">
          <thead>
            <tr class="border-b border-slate-200 dark:border-slate-700 text-slate-500">
              <th class="py-1.5 pr-3">Study</th>
              <th class="py-1.5 pr-3">Population</th>
              <th class="py-1.5 pr-3">Intervention</th>
              <th class="py-1.5">Key CV Outcome</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
            <tr><td class="py-1.5 pr-3 font-semibold">KiSel-10 (2013)</td><td class="py-1.5 pr-3">443 elderly Swedish</td><td class="py-1.5 pr-3">CoQ10 200mg + Se 200mcg</td><td class="py-1.5">CV Mortality HR 0.46 (p=0.015)</td></tr>
            <tr><td class="py-1.5 pr-3 font-semibold">KiSel-10 12-yr (2018)</td><td class="py-1.5 pr-3">443 cohort follow-up</td><td class="py-1.5 pr-3">4-yr tx, 12-yr f/u</td><td class="py-1.5">Persistent HR 0.59 (p=0.001)</td></tr>
            <tr><td class="py-1.5 pr-3 font-semibold">Q-SYMBIO (2014)</td><td class="py-1.5 pr-3">420 chronic HF</td><td class="py-1.5 pr-3">CoQ10 300mg/day</td><td class="py-1.5">MACE HR 0.50 (p=0.003)</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  `;

  const DEMO_LIBRARY_HTML = `
    <div class="bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 p-4 flex flex-wrap items-center justify-between gap-3">
      <div class="space-y-1">
        <div class="flex items-center gap-2">
          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300 border border-sky-200 dark:border-sky-800">Randomized Controlled Trial (RCT)</span>
          <span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">📁 Cardiology</span>
          <span class="text-[10px] text-slate-400 font-mono">Saved today · Commentary attached</span>
        </div>
        <div class="text-sm font-bold text-slate-900 dark:text-slate-100">KiSel-10: Selenium + CoQ10 &amp; 5-Year Cardiovascular Mortality (Alehagen et al., 2013)</div>
      </div>
      <span class="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold">Open Appraisal →</span>
    </div>
    <div class="bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 p-4 flex flex-wrap items-center justify-between gap-3 opacity-85">
      <div class="space-y-1">
        <div class="flex items-center gap-2">
          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300 border border-purple-200 dark:border-purple-800">Systematic Review &amp; Meta-Analysis</span>
          <span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">📁 Oncology</span>
        </div>
        <div class="text-sm font-bold text-slate-900 dark:text-slate-100">Optimal Mind-Body Therapies for Cancer-Related Pain: Network Meta-Analysis</div>
      </div>
      <span class="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold">Open Appraisal →</span>
    </div>
  `;

  // ---------------------------------------------------------------------------
  // State Snapshot & Full Restore (100% Non-Destructive Tour Sandbox)
  // ---------------------------------------------------------------------------
  const SNAPSHOT_ELEMENT_IDS = [
    "finderSearchInput",
    "finderStatusBanner",
    "finderSortBar",
    "finderResultsList",
    "resultBox",
    "studyBadgeWrapper",
    "studyBadgeText",
    "studyFrameworkMenu",
    "outputMarkdown",
    "appraisalDiscussPanel",
    "appraisalDiscussFeed",
    "exportMenuDropdown",
    "askChatFeed",
    "thinkingContainer",
    "commentaryTextarea",
    "commentaryCharCount",
    "qcAuditSection",
    "qcIntegrityBadge",
    "qcModelBadge",
    "qcSummaryVerdict",
    "qcDiscrepanciesFeed",
    "pageBadge",
    "snippetBox",
    "snippetText",
    "viewerPlaceholder",
    "pagesStack",
    "summarizerUrlsInput",
    "summarizerCustomPrompt",
    "summarizerStatusBanner",
    "summarizerOutputContainer",
    "summarizerMetaBadge",
    "summarizerRenderedContent",
    "libraryListFeed",
  ];

  function captureSnapshot() {
    const elements = {};
    SNAPSHOT_ELEMENT_IDS.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      elements[id] = {
        className: el.className,
        innerHTML: el.tagName === "INPUT" || el.tagName === "TEXTAREA" ? null : el.innerHTML,
        value: el.tagName === "INPUT" || el.tagName === "TEXTAREA" ? el.value : null,
      };
    });
    return {
      elements,
      masterMode:
        (window.ResearchAppState && window.ResearchAppState.currentMasterMode) || "appraisal",
      finderResults:
        window.ResearchAppState && Array.isArray(window.ResearchAppState.finderResults)
          ? [...window.ResearchAppState.finderResults]
          : [],
      finderSortBy: (window.ResearchAppState && window.ResearchAppState.finderSortBy) || "match",
      finderSortDir: (window.ResearchAppState && window.ResearchAppState.finderSortDir) || "desc",
    };
  }

  function restoreSnapshot() {
    if (!snapshot) return;

    if (typeof closeSettingsModal === "function") closeSettingsModal();

    if (window.ResearchAppState) {
      window.ResearchAppState.finderResults = snapshot.finderResults;
      window.ResearchAppState.finderSortBy = snapshot.finderSortBy;
      window.ResearchAppState.finderSortDir = snapshot.finderSortDir;
    }

    if (typeof switchMasterMode === "function") {
      switchMasterMode(snapshot.masterMode);
    }

    Object.entries(snapshot.elements).forEach(([id, state]) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.className = state.className;
      if (state.value !== null) {
        el.value = state.value;
      } else if (state.innerHTML !== null) {
        el.innerHTML = state.innerHTML;
      }
    });

    snapshot = null;
  }

  // ---------------------------------------------------------------------------
  // Demo Phase Injection Helpers
  // ---------------------------------------------------------------------------
  function showDemoFinderResults() {
    const input = document.getElementById("finderSearchInput");
    if (input) input.value = DEMO_FINDER_QUERY;

    const banner = document.getElementById("finderStatusBanner");
    if (banner) {
      banner.className =
        "rounded-lg p-3 text-xs flex items-center justify-between border bg-emerald-50 text-emerald-900 border-emerald-200";
      banner.innerHTML = `
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-bold">3 Verified Studies Found (Tour Example)</span>
          <span class="text-slate-400">•</span>
          <span>Source: PubMed / Europe PMC</span>
          <span class="px-2 py-0.5 rounded bg-sky-100 text-sky-800 font-bold text-[10px] border border-sky-300">⚡ DEMO</span>
        </div>
        <span class="font-mono text-[11px] text-slate-500">Evaluated 84 candidates</span>
      `;
    }

    if (window.ResearchAppState) {
      window.ResearchAppState.finderResults = DEMO_FINDER_PAPERS;
    }
    if (typeof renderFinderResults === "function") {
      renderFinderResults(DEMO_FINDER_PAPERS);
    }
  }

  function ensureDemoAppraisalWorkspace(activeLeftTab) {
    if (typeof closeSettingsModal === "function") closeSettingsModal();
    if (typeof switchMasterMode === "function") switchMasterMode("appraisal");

    const resultBox = document.getElementById("resultBox");
    if (resultBox) resultBox.classList.remove("hidden");

    const badgeWrapper = document.getElementById("studyBadgeWrapper");
    if (badgeWrapper) badgeWrapper.classList.remove("hidden");
    const badgeText = document.getElementById("studyBadgeText");
    if (badgeText) badgeText.textContent = "Randomized Controlled Trial (RCT)";

    const outputMarkdown = document.getElementById("outputMarkdown");
    if (outputMarkdown) outputMarkdown.innerHTML = DEMO_ANALYSIS_HTML;

    const askFeed = document.getElementById("askChatFeed");
    if (askFeed) askFeed.innerHTML = DEMO_ASK_HTML;

    const thinking = document.getElementById("thinkingContainer");
    if (thinking) thinking.innerHTML = DEMO_THINKING_HTML;

    const commentaryTa = document.getElementById("commentaryTextarea");
    if (commentaryTa) commentaryTa.value = DEMO_COMMENTARY_TEXT;
    const charCount = document.getElementById("commentaryCharCount");
    if (charCount) charCount.textContent = `${DEMO_COMMENTARY_TEXT.length} chars`;

    const qcSec = document.getElementById("qcAuditSection");
    if (qcSec) qcSec.classList.remove("hidden");
    const qcBadge = document.getElementById("qcIntegrityBadge");
    if (qcBadge) {
      qcBadge.textContent = "PASS · HIGH INTEGRITY";
      qcBadge.className =
        "px-2.5 py-0.5 rounded text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800";
    }
    const qcModel = document.getElementById("qcModelBadge");
    if (qcModel) qcModel.textContent = "Adversarial QC Verified";
    const qcVerdict = document.getElementById("qcSummaryVerdict");
    if (qcVerdict) {
      qcVerdict.textContent =
        "Commentary accurately reflects primary endpoint magnitude, p-value, and baseline selenium generalizability limits.";
    }
    const qcFeed = document.getElementById("qcDiscrepanciesFeed");
    if (qcFeed) qcFeed.innerHTML = DEMO_QC_FEED_HTML;

    // Right Pane: Source Inspector + Highlighted Manuscript Page
    const pageBadge = document.getElementById("pageBadge");
    if (pageBadge) {
      pageBadge.classList.remove("hidden");
      pageBadge.textContent = "Page 5 of 9";
    }
    const snippetBox = document.getElementById("snippetBox");
    if (snippetBox) snippetBox.classList.remove("hidden");
    const snippetText = document.getElementById("snippetText");
    if (snippetText) {
      snippetText.textContent =
        "\"Cardiovascular mortality occurred in 13 of 221 participants (5.9%) in the active selenium + CoQ10 group compared with 28 of 222 participants (12.6%) in the placebo group (HR 0.46; 95% CI 0.25–0.85; p = 0.015).\"";
    }
    const placeholder = document.getElementById("viewerPlaceholder");
    if (placeholder) placeholder.classList.add("hidden");
    const pagesStack = document.getElementById("pagesStack");
    if (pagesStack) {
      pagesStack.classList.remove("hidden");
      pagesStack.innerHTML = DEMO_PDF_PAGE_HTML;
    }

    // Close transient popovers by default (individual steps open the one they showcase)
    const fwMenu = document.getElementById("studyFrameworkMenu");
    if (fwMenu) fwMenu.classList.add("hidden");
    const discussPanel = document.getElementById("appraisalDiscussPanel");
    if (discussPanel) discussPanel.classList.add("hidden");
    const exportMenu = document.getElementById("exportMenuDropdown");
    if (exportMenu) {
      exportMenu.classList.add("hidden");
      exportMenu.style.display = "";
    }

    if (activeLeftTab && typeof switchLeftTab === "function") {
      switchLeftTab(activeLeftTab);
    }
  }

  function showDemoSummarizer(withOutput) {
    if (typeof closeSettingsModal === "function") closeSettingsModal();
    if (typeof switchMasterMode === "function") switchMasterMode("summarizer");

    const urls = document.getElementById("summarizerUrlsInput");
    if (urls) urls.value = DEMO_SUMMARIZER_URLS;
    const customPrompt = document.getElementById("summarizerCustomPrompt");
    if (customPrompt) {
      customPrompt.value =
        "Focus on clinical applicability, dosing ranges, and baseline nutrient status caveats.";
    }

    const status = document.getElementById("summarizerStatusBanner");
    const out = document.getElementById("summarizerOutputContainer");
    if (withOutput) {
      if (status) {
        status.className =
          "rounded-lg p-3 text-xs flex items-center justify-between border bg-emerald-50 text-emerald-900 border-emerald-200";
        status.innerHTML =
          "<span>✅ Synthesized 3 verified studies into a Clinical Science Briefing (Tour Example)</span>";
      }
      if (out) out.classList.remove("hidden");
      const meta = document.getElementById("summarizerMetaBadge");
      if (meta) meta.textContent = "3 Studies Synthesized · Tour Example";
      const content = document.getElementById("summarizerRenderedContent");
      if (content) content.innerHTML = DEMO_SUMMARIZER_HTML;
    } else {
      if (status) status.classList.add("hidden");
      if (out) out.classList.add("hidden");
    }
  }

  function showDemoLibrary() {
    if (typeof closeSettingsModal === "function") closeSettingsModal();
    if (typeof switchMasterMode === "function") switchMasterMode("library");

    const feed = document.getElementById("libraryListFeed");
    if (feed) {
      feed.innerHTML = DEMO_LIBRARY_HTML;
    }
  }

  // ---------------------------------------------------------------------------
  // Tour Step Definitions (18 Visual Steps Covering Every Phase of F.A.C.T.)
  // ---------------------------------------------------------------------------
  function buildFactTourSteps() {
    return [
      {
        id: "welcome",
        title: "Welcome to F.A.C.T.!",
        description:
          "Find · Analyze · Contextualize · Talk — your evidence-grounded medical literature engine. This interactive tour walks through live visual examples of every phase (using a sample CoQ10 + Selenium RCT) without modifying any of your real data.",
        targetSelector: "",
        placement: "center",
      },
      {
        id: "master-nav",
        title: "The F.A.C.T. 3-Mode Workflow",
        description:
          "Move seamlessly across the three core workspaces:\n• Find — search verified PubMed & Europe PMC studies\n• Analyze — deep single-paper critical appraisal\n• Contextualize — multi-paper synthesis briefings",
        targetSelector: "#masterTabFinder & #masterTabAppraisal & #masterTabSummarizer",
        placement: "bottom",
        onEnter: () => {
          if (typeof closeSettingsModal === "function") closeSettingsModal();
        },
      },
      {
        id: "finder-search",
        title: "Phase 1 — Find: Natural-Language Search",
        description:
          "Describe a clinical question or study recollection in plain English. F.A.C.T. searches PubMed and Europe PMC and verifies every candidate against its published abstract—zero hallucinated citations.",
        targetSelector: "#finderSearchInput & #finderSubmitBtn",
        placement: "bottom",
        onEnter: () => {
          if (typeof closeSettingsModal === "function") closeSettingsModal();
          if (typeof switchMasterMode === "function") switchMasterMode("finder");
          const input = document.getElementById("finderSearchInput");
          if (input) input.value = DEMO_FINDER_QUERY;
        },
      },
      {
        id: "finder-results",
        title: "Phase 1 — Verified Results, Badges & Sorting",
        description:
          "Each verified study displays its Match %, Year, Open Access / Paywall status, and Grounded Clinical Findings. Sort results by Match, Year, or Alphabetical, queue papers into Contextualizer, or click Analyze Full Text.",
        targetSelector: "#finderSortBar & #finderResultsList > div:first-child, #finderResultsList",
        placement: "top",
        dockPosition: "bottom-right",
        onEnter: () => {
          if (typeof switchMasterMode === "function") switchMasterMode("finder");
          showDemoFinderResults();
        },
      },
      {
        id: "analyze-intro",
        title: "Phase 2 — Analyze: Critical Appraisal Workspace",
        description:
          "Analyze is your split-pane critical appraisal workbench: structured clinical evaluation, Q&A, audit trail, and commentary on the left, paired with the live highlighted source manuscript on the right.",
        targetSelector: "#masterTabAppraisal & #leftPane & #rightPane, #masterTabAppraisal",
        placement: "bottom",
        dockPosition: "bottom-right",
        onEnter: () => {
          ensureDemoAppraisalWorkspace("appraisal");
        },
      },
      {
        id: "unified-input",
        title: "Phase 2 — Direct Paper Input: PDF or Link / PMID",
        description:
          "To start an analysis, upload a PDF directly or switch to Link / PMID to paste a PubMed URL, PMID, PMC ID, or DOI. F.A.C.T. automatically fetches full text when available and runs the appraisal.",
        targetSelector: "#tabPdfBtn & #tabUrlBtn & #tabPdf, #tabPdfBtn & #tabUrlBtn & #tabUrl",
        placement: "bottom",
        onEnter: () => {
          ensureDemoAppraisalWorkspace("appraisal");
        },
      },
      {
        id: "analyze-framework",
        title: "Phase 2 — Study Design Triage & Frameworks",
        description:
          "Once loaded, F.A.C.T. automatically detects the study design (here: Randomized Controlled Trial) and applies specialized methodological rules. Click the badge anytime to switch frameworks and re-analyze.",
        targetSelector: "#studyBadgeBtn & #studyFrameworkMenu, #studyBadgeBtn",
        placement: "left",
        onEnter: () => {
          ensureDemoAppraisalWorkspace("appraisal");
          const fwMenu = document.getElementById("studyFrameworkMenu");
          if (fwMenu) fwMenu.classList.remove("hidden");
        },
      },
      {
        id: "analyze-pills",
        title: "Phase 2 — Clinical Analysis & Source Hyperlinks",
        description:
          "Every key finding includes clickable coordinate pills (like 📍 Page 5 · Results · Table 2). Clicking any pill jumps directly to and highlights the exact passage in the source manuscript on the right.",
        targetSelector: "#outputMarkdown [data-tour-demo-pill='primary'] & #rightPane [data-tour-demo-highlight='true'], #outputMarkdown",
        placement: "bottom",
        dockPosition: "bottom-right",
        onEnter: () => {
          ensureDemoAppraisalWorkspace("appraisal");
        },
      },
      {
        id: "analyze-source-inspector",
        title: "Phase 2 — Interactive PDF Source Inspector",
        description:
          "The right pane displays the exact quoted snippet and highlights the verified sentence directly on the manuscript page—keeping every clinical takeaway 100% auditable.",
        targetSelector: "#snippetBox & #rightPane [data-tour-demo-highlight='true'], #rightPane",
        placement: "left",
        onEnter: () => {
          ensureDemoAppraisalWorkspace("appraisal");
        },
      },
      {
        id: "analyze-ask",
        title: "Phase 2 — Talk: Grounded \"Ask\" Q&A",
        description:
          "Switch to the Ask tab to interrogate the paper directly—such as checking multivariable adjustments, subgroup analyses, or dosing details. Answers stay strictly grounded in the PDF with clickable citations.",
        targetSelector: "#leftTabAskBtn & #askChatFeed",
        placement: "right",
        onEnter: () => {
          ensureDemoAppraisalWorkspace("ask");
        },
      },
      {
        id: "analyze-thinking",
        title: "Phase 2 — Show Thinking & Methodological Audit",
        description:
          "Inspect the transparent audit trail: why F.A.C.T. chose the study framework, which methodological rules passed (✓) or flagged caveats (⚠), and the exact evidence behind every rating.",
        targetSelector: "#leftTabThinkingBtn & #thinkingContainer",
        placement: "right",
        onEnter: () => {
          ensureDemoAppraisalWorkspace("thinking");
        },
      },
      {
        id: "analyze-challenge",
        title: "Phase 2 — Challenge / Update Verification",
        description:
          "Paste an external critique or peer-review question into Challenge / Update. F.A.C.T. verifies the claim against the manuscript first and lets you refine the appraisal (with one-click Undo).",
        targetSelector: "#appraisalDiscussToggleBtn & #appraisalDiscussPanel",
        placement: "right",
        onEnter: () => {
          ensureDemoAppraisalWorkspace("appraisal");
          const panel = document.getElementById("appraisalDiscussPanel");
          if (panel) panel.classList.remove("hidden");
          const feed = document.getElementById("appraisalDiscussFeed");
          if (feed) {
            feed.classList.remove("hidden");
            feed.innerHTML = DEMO_CHALLENGE_FEED_HTML;
          }
        },
      },
      {
        id: "analyze-commentary-qc",
        title: "Phase 2 — Commentary & Adversarial QC Audit",
        description:
          "Generate clinician-voiced commentary from the appraisal, then run Adversarial QC Audit—a separate, independent model that cross-checks every number, p-value, and caveat against the source PDF so it doesn't just parrot its own output.",
        targetSelector: "#leftTabCommentaryBtn & #commentaryTextarea & #qcAuditSection",
        placement: "right",
        onEnter: () => {
          ensureDemoAppraisalWorkspace("commentary");
        },
      },
      {
        id: "analyze-export",
        title: "Phase 2 — One-Click Export & WordPress Copy",
        description:
          "Open Export / Copy to copy Gutenberg-ready WordPress Visual formatting (preserving headers & coordinate pills), raw HTML, Markdown, or printable PDF reports.",
        targetSelector: "#exportMenuBtn & #exportMenuDropdown, #exportMenuBtn",
        placement: "left",
        onEnter: () => {
          ensureDemoAppraisalWorkspace("appraisal");
          const menu = document.getElementById("exportMenuDropdown");
          if (menu) {
            menu.classList.remove("hidden");
            menu.style.display = "block";
          }
        },
      },
      {
        id: "contextualize-input",
        title: "Phase 3 — Contextualize: Multi-Paper Queue",
        description:
          "Batch multiple URLs, PMIDs, or papers sent from Find, pick your Clinician Voice preset, and add optional steering instructions to synthesize across an entire body of evidence.",
        targetSelector: "#summarizerUrlsInput & #summarizerVoicePresetSelect & #summarizerCustomPrompt",
        placement: "bottom",
        onEnter: () => {
          showDemoSummarizer(false);
        },
      },
      {
        id: "contextualize-output",
        title: "Phase 3 — Science Briefing & Verify / Discuss",
        description:
          "Review the synthesized multi-paper briefing and comparison table, export in one click, or use the built-in Verify & Discuss panel below to fact-check any nuance against the source papers.",
        targetSelector: "#summarizerOutputContainer & #summarizerDiscussPanel, #summarizerOutputContainer",
        placement: "top",
        dockPosition: "bottom-right",
        onEnter: () => {
          showDemoSummarizer(true);
        },
      },
      {
        id: "library",
        title: "Library: Saved Appraisals, Folders & Sorting",
        description:
          "Revisit all saved appraisals in one place—search by title or framework, sort by date or title, organize into clinical folders, and reopen any appraisal with its commentary intact.",
        targetSelector: "#libraryFilterInput & #librarySortSelect & #libraryListFeed > div:first-child, #libraryContainer",
        placement: "bottom",
        onEnter: () => {
          showDemoLibrary();
        },
      },
      {
        id: "settings-appearance",
        title: "Settings (1/2): Theme & Highlight Palette",
        description:
          "Switch between Light and Dark mode and pick your Highlight Color. Your chosen accent tints buttons, tabs, and PDF evidence highlight boxes across F.A.C.T.",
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
        title: "Settings (2/2): Defaults & Clinician Voice Profile",
        description:
          "Set your default startup view, therapeutic lens, preferred/prohibited terms, and writing exemplars so Commentary and Contextualize match your authentic clinical voice.",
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
          "Closing the tour restores your workspace cleanly. Click the Tour button next to Settings anytime for a refresher, and use ← / → arrow keys or Esc to navigate.",
        targetSelector: "#guidedTourBtn & #settingsBtn",
        placement: "bottom",
        onEnter: () => {
          if (typeof closeSettingsModal === "function") closeSettingsModal();
        },
      },
    ];
  }

  // ---------------------------------------------------------------------------
  // Spotlight Measurement & Positioning Engine
  // ---------------------------------------------------------------------------
  function isElementVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 4 && r.height >= 12;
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
      tooltipEl.style.width = "min(450px, calc(100vw - 24px))";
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
      if (placeAbove) tooltipEl.style.top = "16px";
      else tooltipEl.style.bottom = "16px";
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
        tooltipEl.style.width = "min(450px, calc(100vw - 24px))";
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
          <span>F.A.C.T. Master Tour · Step ${currentStepIndex + 1} of ${activeSteps.length}</span>
        </div>
        <button type="button" data-tour-action="close" aria-label="Close tour" style="background:none;border:none;color:#94a3b8;cursor:pointer;padding:2px;font-size:16px;line-height:1;">✕</button>
      </div>
      <h3 style="font-size:17px;font-weight:800;line-height:1.25;margin:0 0 8px 0;">${escapeHtml(step.title)}</h3>
      <p style="font-size:13px;line-height:1.55;margin:0 0 16px 0;opacity:0.85;white-space:pre-line;">${escapeHtml(step.description)}</p>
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

    snapshot = captureSnapshot();
    activeSteps = buildFactTourSteps();
    currentStepIndex = 0;
    lastScrolledStep = -1;
    isTourOpen = true;

    rootEl = document.createElement("div");
    rootEl.id = "app-guided-tour-root";
    rootEl.setAttribute("role", "dialog");
    rootEl.setAttribute("aria-modal", "true");
    rootEl.setAttribute("aria-label", "F.A.C.T. Master Guided Tour");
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

    restoreSnapshot();

    try {
      localStorage.setItem(TOUR_STORAGE_KEY, "true");
    } catch {
      // Ignore storage errors
    }
  }

  window.startFactGuidedTour = startFactGuidedTour;
  window.closeFactGuidedTour = closeFactGuidedTour;
})();
