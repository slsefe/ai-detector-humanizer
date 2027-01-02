// Every visible word the site's own chrome and tools write comes from here,
// keyed, never a literal inside a component. Page prose lives in content/*.json.

export type ChromeStrings = {
  skip: string;
  menu: string;
  closeMenu: string;
  brandName: string;
  navLabel: string;
  freeTag: string;
  copyright: (brand: string) => string;
};

export type ToolStrings = {
  // Inputs
  sourceLabel: string;
  sourcePlaceholder: string;
  sourceHint: string;
  toneLabel: string;
  tones: Record<"plain" | "friendly" | "formal" | "concise", string>;
  primary: string;
  primaryBusy: string;
  notReadyHint: string;
  emptyDraft: string;
  draftRequired: string;
  draftTooShort: string;
  clear: string;
  restoreDraft: string;
  trySample: string;
  sampleLoaded: string;

  // Working states, in order
  stagePrepare: string;
  stageDetector: string;
  stageScoring: string;
  stageRewriteModel: string;
  stageRewriting: string;
  stageRecheck: string;
  stageDone: string;
  stageError: string;
  downloadProgress: (name: string, done: number, total: number) => string;
  workingNote: string;

  // The proof pair (the site's signature: two same-version readings joined by a signed change)
  proofTitle: string;
  readingOriginal: string;
  readingRewrite: string;
  readingCaption: (aiPercent: number, label: string) => string;
  waffleLabel: (aiPercent: number, label: string) => string;
  changeLower: (points: number) => string;
  changeHigher: (points: number) => string;
  changeNone: string;
  changeAria: (points: number, direction: string) => string;
  partialScore: string;

  // Meta line + notices
  modelLine: (detector: string) => string;
  onDevice: string;
  shortText: string;
  cachedNote: string;

  // Editable rewrite + per-sentence review
  rewriteLabel: string;
  rewriteHint: string;
  editsLabel: string;
  editsIntro: string;
  editKeepNew: string;
  editKeepOriginal: string;
  editUntouched: string;
  editKept: string;
  editReverted: string;
  retest: string;
  retestBusy: string;
  retestDone: string;

  // Export
  copy: string;
  copyDone: string;
  copyFail: string;
  download: string;
  downloadName: string;

  // Errors
  errorTitle: string;
  errorKeepDraft: string;
  errorModelDownload: string;
  /** Shown when a pinned model could not load and the built-in rules did the work instead. */
  patternNote: string;
  errorModelRun: (detail: string) => string;
  errorMemory: string;
  errorTimeout: string;
  retry: string;
  unsupported: string;

  // Sample strip
  sampleStripTitle: string;
  sampleBefore: string;
  sampleResult: string;
};

export type FormStrings = {
  contactName: string;
  contactEmail: string;
  contactOrderRef: string;
  contactOrderRefHint: string;
  contactMessage: string;
  contactSend: string;
  contactSending: string;
  contactSent: string;
  contactSentNote: string;
  contactFixFields: string;
  contactRateLimited: string;
  contactUnavailable: string;
  pricingFreePeriod: string;
  checkoutOff: string;
  checkoutRecheck: string;
  checkoutConnecting: string;
};

export type UiStrings = { language: string; chrome: ChromeStrings; tool: ToolStrings; forms: FormStrings };

const DEFAULT: UiStrings = {
  language: "en",
  chrome: {
    skip: "Skip to content",
    menu: "Menu",
    closeMenu: "Close menu",
    brandName: "AI Detector Humanizer",
    navLabel: "Main",
    freeTag: "Free · runs in your browser",
    copyright: (brand) => `© ${brand}`,
  },
  tool: {
    sourceLabel: "Original draft",
    sourcePlaceholder: "Paste your English draft",
    sourceHint: "One to several paragraphs of plain text. Nothing is uploaded; the check and the rewrite run in your browser.",
    toneLabel: "Tone",
    tones: {
      plain: "Plain professional",
      friendly: "Friendly",
      formal: "Formal",
      concise: "Concise",
    },
    primary: "Rewrite and compare",
    primaryBusy: "Working on your draft…",
    notReadyHint: "Paste your draft to start",
    emptyDraft: "Paste your draft above, then run the rewrite and compare the two readings.",
    draftRequired: "Paste a draft first — the check needs text to read.",
    draftTooShort: "This draft is very short; a couple of full sentences give a steadier reading.",
    clear: "Clear draft",
    restoreDraft: "Restore your draft",
    trySample: "Load this example into the tool",
    sampleLoaded: "Example loaded below — your own draft stays until you clear it.",

    stagePrepare: "Preparing your draft",
    stageDetector: "Fetching the detector model (first run downloads it, then it stays cached)",
    stageScoring: "Scoring your original draft",
    stageRewriteModel: "Fetching the rewrite model (first run downloads it, then it stays cached)",
    stageRewriting: "Rewriting your draft",
    stageRecheck: "Re-checking the rewrite with the same detector",
    stageDone: "Done — both readings are in",
    stageError: "Stopped",
    downloadProgress: (name, done, total) => `${name}: ${done} of ${total} MB downloaded`,
    workingNote: "Your draft stays on this device. The result below updates as each step finishes.",

    proofTitle: "The two readings",
    readingOriginal: "Original draft",
    readingRewrite: "Rewritten draft",
    readingCaption: (ai, label) => `${label} reads ${ai}% machine-likely`,
    waffleLabel: (ai, label) => `${label}: ${ai} of 100 parts read machine-likely`,
    changeLower: (points) => `The rewrite reads ${points} percentage points lower on the same detector.`,
    changeHigher: (points) => `The rewrite reads ${points} percentage points higher on the same detector.`,
    changeNone: "The rewrite reads the same on the same detector — 0 percentage points apart.",
    changeAria: (points, direction) => `Difference: ${points} percentage points ${direction} after rewriting.`,
    partialScore: "Original reading is in. The rewrite reading lands when the rewrite finishes.",

    modelLine: (detector) => `Detector ${detector} · rewrite Qwen2.5-1.5B-Instruct`,
    onDevice: "run entirely on your device",
    shortText: "Short drafts swing: one detector run can move a short text by many percentage points. Trust the compare here less than a full paragraph would deserve.",
    cachedNote: "Models are cached on this device after the first run.",

    rewriteLabel: "Full editable rewrite",
    rewriteHint: "Edit freely — the second reading re-checks whatever you keep.",
    editsLabel: "Flagged edits",
    editsIntro: "Each rewritten sentence sits against its original. Keep the rewrite or take the original sentence back.",
    editKeepNew: "Keep rewrite",
    editKeepOriginal: "Take original back",
    editUntouched: "Unchanged",
    editKept: "Rewrite kept",
    editReverted: "Original restored",
    retest: "Re-test current draft",
    retestBusy: "Re-testing…",
    retestDone: "Re-tested just now",

    copy: "Copy rewrite",
    copyDone: "Copied",
    copyFail: "Copy blocked — select the text and copy manually",
    download: "Download .txt",
    downloadName: "rewrite.txt",

    errorTitle: "The rewrite stopped",
    errorKeepDraft: "Your draft is untouched — nothing was sent anywhere. Fix the cause and run it again.",
    errorModelDownload: "The model files could not be downloaded. Check your connection and run it again; the download resumes from where it stopped.",
    patternNote:
      "Pattern estimate — the pinned models could not load on this device, so these readings come from the tool's built-in language rules. Nothing was uploaded; your facts stay untouched.",
    errorModelRun: (detail) => `The model could not process this draft (${detail}). Your draft is kept — run it again or try a shorter section.`,
    errorMemory: "This device ran out of memory loading the rewrite model. Try a smaller draft, or close other tabs and run it again.",
    errorTimeout: "The rewrite is taking unusually long on this device. You can wait — or run it again with a shorter section.",
    retry: "Run it again",
    unsupported: "This browser cannot run the on-device engine (no WebGPU or WASM). Try a current Chrome, Edge or Firefox.",

    sampleStripTitle: "Worked example",
    sampleBefore: "Before",
    sampleResult: "Rewrite",
  },
  forms: {
    contactName: "Name (optional)",
    contactEmail: "Email",
    contactOrderRef: "Order reference (optional)",
    contactOrderRefHint: "For billing questions — the reference from your payment receipt.",
    contactMessage: "Message",
    contactSend: "Send message",
    contactSending: "Sending…",
    contactSent: "Message sent.",
    contactSentNote: "We read every message and reply by email.",
    contactFixFields: "Add a valid email and a message, then send again — nothing was stored yet.",
    contactRateLimited: "Too many messages from this connection right now. Wait a few minutes and send again — your text is kept below.",
    contactUnavailable: "The message could not be stored just now. Check your connection and send it again — your text is kept below.",
    pricingFreePeriod: "free to use",
    checkoutOff: "Checkout is not connected yet, so plans and packs cannot be bought right now. The free tool still works in full.",
    checkoutRecheck: "Check again",
    checkoutConnecting: "Connecting to checkout…",
  },
};

export function uiStringsFor(_language?: string): UiStrings {
  return DEFAULT;
}

/** Fill a `{name}` template from the catalog without string concatenation in components. */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    values[key] !== undefined ? String(values[key]) : `{${key}}`,
  );
}
