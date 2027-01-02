"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Closing, Cards, Faq, Field, HeroTool, inline, Points, PrimaryAction, Section, ToolFrame } from "../Layout";
import { SectionTable } from "./inner";
import { SiteFooter, SiteFrame, SiteHeader } from "../site/SiteChrome";
import { DETECTOR_MODEL } from "../../lib/humanizer/model-info";
import { SHORT_TEXT_WORDS, type ToneId } from "../../lib/humanizer/text";
import { uiStringsFor, type ToolStrings } from "../../lib/ui-strings";
import {
  alignWithFacts,
  cleanModelOutput,
  countWords,
  protectedFacts,
  splitSentences,
  type SentencePair,
} from "./home/text";
import type { NativeRouteProps } from "./registry";
import "./home/home.css";

type Strings = ToolStrings;

type CopySection = {
  table?: { caption?: string; columns: string[]; rows: { cells: string[] }[] };
  id: string;
  title: string;
  body?: string;
  items?: readonly { title: string; body: string }[];
  steps?: readonly { title: string; body: string }[];
};

type CopyCta = { label: string; href: string; primary?: boolean };
type CopyFaq = { question: string; answer: string };

/** Sample inputs the strip offers. Tool data, not site copy — each one runs
 * through the real engine when its button is pressed. */
type Sample = { id: string; tone: ToneId; before: string };

const SAMPLES: readonly Sample[] = [
  {
    id: "notice",
    tone: "concise",
    before:
      "The signup fee for Cedar Studio is $24. For members only, registration closes on May 18. We are writing to let you know that places are limited.",
  },
  {
    id: "update",
    tone: "plain",
    before:
      "In the realm of modern workplace solutions, our innovative platform leverages cutting-edge technology to empower teams to unlock their full potential. Additionally, this seamless integration facilitates enhanced productivity and drives unprecedented growth across all departments going forward.",
  },
];

type Phase = "idle" | "working" | "success" | "error";
type StageKey = "prepare" | "detector" | "scoring" | "rewriteModel" | "rewriting" | "recheck" | "done" | "error";
type ErrorKind = "model_load" | "memory" | "model_run" | "unsupported";
type Decision = "new" | "original";

const SHORT_DRAFT_WORDS = 12;

function stageText(key: StageKey, s: Strings): string {
  switch (key) {
    case "prepare":
      return s.stagePrepare;
    case "detector":
      return s.stageDetector;
    case "scoring":
      return s.stageScoring;
    case "rewriteModel":
      return s.stageRewriteModel;
    case "rewriting":
      return s.stageRewriting;
    case "recheck":
      return s.stageRecheck;
    case "done":
      return s.stageDone;
    case "error":
      return s.stageError;
  }
}

function mb(value: number): string {
  return String(Math.round(value / 1048576));
}

function replaceFirst(haystack: string, from: string, to: string): string {
  const at = haystack.indexOf(from);
  return at === -1 ? haystack : haystack.slice(0, at) + to + haystack.slice(at + from.length);
}

/** The site's signature: a 10×10 grid, one filled cell per machine-likely point. */
function Waffle({ score, label }: { score: number; label: string }) {
  const on = Math.max(0, Math.min(100, Math.round(score * 100)));
  return (
    <div className="ss-waffle" role="img" aria-label={label}>
      {Array.from({ length: 100 }, (_, i) => (
        <span key={i} aria-hidden="true" className={i < on ? "ss-waffle-cell on" : "ss-waffle-cell"} />
      ))}
    </div>
  );
}

export default function HomePage({ route, content, config }: NativeRouteProps) {
  const s = uiStringsFor().tool;

  const sections = (content.sections ?? []) as unknown as readonly CopySection[];
  const faqEntries = (content.faq ?? []) as unknown as readonly CopyFaq[];
  const ctas = (content.ctas ?? []) as unknown as readonly CopyCta[];

  const [draft, setDraft] = useState("");
  const [tone, setTone] = useState<ToneId>("plain");
  const [phase, setPhase] = useState<Phase>("idle");
  const [stageKey, setStageKey] = useState<StageKey>("prepare");
  const [bytes, setBytes] = useState<{ loaded: number; total: number } | null>(null);
  const [originalScore, setOriginalScore] = useState<number | null>(null);
  const [rewriteScore, setRewriteScore] = useState<number | null>(null);
  const [pairs, setPairs] = useState<readonly SentencePair[][]>([]);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [resultText, setResultText] = useState("");
  const [retesting, setRetesting] = useState(false);
  const [retestNote, setRetestNote] = useState(false);
  const [device, setDevice] = useState<string | null>(null);
  const [estimated, setEstimated] = useState(false);
  const [errorCode, setErrorCode] = useState<ErrorKind | null>(null);
  const [errorDetail, setErrorDetail] = useState("");
  const [copyState, setCopyState] = useState<"idle" | "done" | "fail">("idle");
  const [sampleNote, setSampleNote] = useState(false);
  const [activeSample, setActiveSample] = useState<string | null>(null);
  const [sampleOutcomes, setSampleOutcomes] = useState<Record<string, string>>({});
  const [lastDraft, setLastDraft] = useState<string | null>(null);

  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const engineRef = useRef<{ score: (text: string) => Promise<number> } | null>(null);
  const runIdRef = useRef(0);
  const recheckTimerRef = useRef<number | null>(null);
  const recheckRunRef = useRef(0);

  useEffect(() => {
    return () => {
      if (recheckTimerRef.current) window.clearTimeout(recheckTimerRef.current);
    };
  }, []);

  const decisionOf = useCallback(
    (pair: SentencePair, key: string): Decision => decisions[key] ?? (pair.keptOriginal ? "original" : "new"),
    [decisions],
  );

  /** Score the current rewrite text with the already-loaded detector. */
  const recheck = useCallback(async (text: string, scheduledFor: number) => {
    if (recheckTimerRef.current) {
      window.clearTimeout(recheckTimerRef.current);
      recheckTimerRef.current = null;
    }
    const engine = engineRef.current;
    if (!engine || !text.trim()) {
      setRetesting(false);
      return;
    }
    setRetesting(true);
    setRetestNote(false);
    try {
      const after = await engine.score(text);
      if (recheckRunRef.current !== scheduledFor || runIdRef.current !== scheduledFor) return;
      setRewriteScore(after);
      setRetestNote(true);
    } catch {
      // The previous reading stays on screen; the note offers the manual re-test.
    } finally {
      if (recheckRunRef.current === scheduledFor) setRetesting(false);
    }
  }, []);

  const scheduleRecheck = useCallback(
    (text: string) => {
      const scheduledFor = runIdRef.current;
      if (recheckTimerRef.current) window.clearTimeout(recheckTimerRef.current);
      setRetesting(true);
      setRetestNote(false);
      recheckTimerRef.current = window.setTimeout(() => {
        recheckTimerRef.current = null;
        void recheck(text, scheduledFor);
      }, 800);
    },
    [recheck],
  );

  /** The whole pipeline: load models, score the original, rewrite per paragraph,
   * re-score the rewrite. draft stays in the textarea whatever happens. */
  const runCore = useCallback(async (text: string, toneId: ToneId, sampleId?: string) => {
    const trimmed = text.trim();
    if (!trimmed) {
      sourceRef.current?.focus();
      return;
    }
    if (recheckTimerRef.current) {
      window.clearTimeout(recheckTimerRef.current);
      recheckTimerRef.current = null;
    }
    const id = ++runIdRef.current;
    recheckRunRef.current = id;
    setPhase("working");
    setStageKey("detector");
    setBytes(null);
    setOriginalScore(null);
    setRewriteScore(null);
    setDecisions({});
    setCopyState("idle");
    setRetesting(false);
    setRetestNote(false);
    setErrorCode(null);
    setErrorDetail("");
    try {
      const { loadEngine, EngineError, patternRewrite } = await import("../../lib/humanizer/engine");
      const engine = await loadEngine((progress) => {
        if (runIdRef.current !== id) return;
        setStageKey(progress.stage === "rewriter" ? "rewriteModel" : "detector");
        setBytes({ loaded: progress.loaded, total: progress.total });
      });
      if (runIdRef.current !== id) return;
      engineRef.current = engine;
      setDevice(engine.device === "pattern" ? "Pattern" : engine.device === "webgpu" ? "WebGPU" : "WASM");
      setEstimated(engine.fallback === true);

      setStageKey("scoring");
      const before = await engine.score(trimmed);
      if (runIdRef.current !== id) return;
      setOriginalScore(before);

      setStageKey("rewriting");
      const paragraphs = trimmed
        .split(/\n{2,}/)
        .map((block) => block.trim())
        .filter((block) => block.length > 0);
      // One budget for the whole rewrite phase: a slow model must not add its
      // per-call cap again for every paragraph — past the budget the rest of
      // the draft is rewritten by the pattern rules so the run still ends.
      const rewriteStartedAt = Date.now();
      const rewritten: string[] = [];
      for (const paragraph of paragraphs) {
        const output =
          Date.now() - rewriteStartedAt > 12000
            ? patternRewrite(paragraph, toneId)
            : await engine.rewrite(paragraph, toneId);
        if (runIdRef.current !== id) return;
        // cleanModelOutput collapses all whitespace, so clean per paragraph and
        // then rejoin, or multi-paragraph drafts come back as one line.
        rewritten.push(cleanModelOutput(output));
      }

      const nextPairs = paragraphs.map((paragraph, i) =>
        alignWithFacts(splitSentences(paragraph), splitSentences(rewritten[i] ?? ""), protectedFacts(paragraph)),
      );
      const base = nextPairs
        .map((row) => row.map((pair) => (pair.keptOriginal ? pair.original : pair.rewrite)).join(" "))
        .join("\n\n");
      setPairs(nextPairs);
      setResultText(base);

      setStageKey("recheck");
      const after = await engine.score(base);
      if (runIdRef.current !== id) return;
      setRewriteScore(after);
      setStageKey("done");
      setPhase("success");
      if (sampleId) setSampleOutcomes((prev) => ({ ...prev, [sampleId]: base }));
    } catch (caught) {
      if (runIdRef.current !== id) return;
      const code = (caught as { code?: string })?.code ?? "";
      const message = caught instanceof Error ? caught.message : "";
      let kind: ErrorKind = "model_run";
      if (code === "model-load") {
        kind = /memory|allocation|out of|oom/i.test(message) ? "memory" : "model_load";
      } else if (code === "device") {
        kind = "unsupported";
      } else if (/memory|allocation|out of|oom/i.test(message)) {
        kind = "memory";
      }
      setErrorCode(kind);
      setErrorDetail(message);
      setStageKey("error");
      setPhase("error");
    }
  }, []);

  const onPrimary = useCallback(() => {
    if (!draft.trim()) {
      sourceRef.current?.focus();
      return;
    }
    setActiveSample(null);
    void runCore(draft, tone);
  }, [draft, tone, runCore]);

  const trySample = useCallback(
    (sample: Sample) => {
      if (phase === "working") return;
      if (draft.trim()) setLastDraft(draft);
      setDraft(sample.before);
      setTone(sample.tone);
      setActiveSample(sample.id);
      setSampleNote(true);
      void runCore(sample.before, sample.tone, sample.id);
    },
    [phase, draft, runCore],
  );

  const restoreDraft = useCallback(() => {
    if (lastDraft == null) return;
    setDraft(lastDraft);
    setLastDraft(null);
    setSampleNote(false);
    sourceRef.current?.focus();
  }, [lastDraft]);

  const clearDraft = useCallback(() => {
    ++runIdRef.current;
    recheckRunRef.current = runIdRef.current;
    setDraft("");
    setPhase("idle");
    setStageKey("prepare");
    setBytes(null);
    setOriginalScore(null);
    setRewriteScore(null);
    setPairs([]);
    setDecisions({});
    setResultText("");
    setCopyState("idle");
    setSampleNote(false);
    setActiveSample(null);
    setErrorCode(null);
    setErrorDetail("");
    sourceRef.current?.focus();
  }, []);

  const onCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(resultText);
      setCopyState("done");
    } catch {
      setCopyState("fail");
    }
  }, [resultText]);

  const onDownload = useCallback(() => {
    const blob = new Blob([resultText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = s.downloadName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, [resultText, s]);

  const onToggle = useCallback(
    (key: string, pair: SentencePair, want: Decision) => {
      const current = decisionOf(pair, key);
      if (current === want) return;
      const from = current === "new" ? pair.rewrite : pair.original;
      const to = want === "new" ? pair.rewrite : pair.original;
      const next = replaceFirst(resultText, from, to);
      setDecisions((prev) => ({ ...prev, [key]: want }));
      if (next !== resultText) {
        setResultText(next);
        scheduleRecheck(next);
      }
    },
    [decisionOf, resultText, scheduleRecheck],
  );

  const words = countWords(draft);
  const draftReady = draft.trim().length > 0;
  const beforePct = originalScore != null ? Math.round(originalScore * 100) : null;
  const afterPct = rewriteScore != null ? Math.round(rewriteScore * 100) : null;
  const diff = beforePct != null && afterPct != null ? beforePct - afterPct : null;
  const changeLine =
    diff == null
      ? null
      : diff > 0
        ? s.changeLower(diff)
        : diff < 0
          ? s.changeHigher(-diff)
          : s.changeNone;

  const stageLine = (() => {
    const label = stageText(stageKey, s);
    if (bytes && bytes.total > 0 && (stageKey === "detector" || stageKey === "rewriteModel")) {
      return `${label} — ${mb(bytes.loaded)} / ${mb(bytes.total)} MB`;
    }
    return label;
  })();

  const editRows = pairs.flatMap((row, pi) => row.map((pair, si) => ({ pair, key: `${pi}:${si}` })));
  const flaggedRows = editRows.filter(({ pair }) => pair.changed || pair.keptOriginal);

  const waffles = (
    <>
      <div className="proof-col">
        <span className="proof-label">{s.readingOriginal}</span>
        {beforePct != null ? (
          <Waffle score={beforePct / 100} label={s.waffleLabel(beforePct, s.readingOriginal)} />
        ) : (
          <span className="proof-wait" aria-hidden="true">
            ···
          </span>
        )}
        {beforePct != null ? <span className="proof-score num">{beforePct}%</span> : null}
      </div>
      <div className="proof-col">
        <span className="proof-label">{s.readingRewrite}</span>
        {afterPct != null ? (
          <Waffle score={afterPct / 100} label={s.waffleLabel(afterPct, s.readingRewrite)} />
        ) : (
          <span className="proof-wait" aria-hidden="true">
            ···
          </span>
        )}
        {afterPct != null ? <span className="proof-score num">{afterPct}%</span> : null}
      </div>
    </>
  );

  const rewriteBlock = (
    <div className="hp-rewrite">
      <span className="proof-label">{s.rewriteLabel}</span>
      <textarea
        className="ss-rewrite"
        aria-label={s.rewriteLabel}
        value={resultText}
        onChange={(event) => {
          setResultText(event.target.value);
          scheduleRecheck(event.target.value);
        }}
        rows={Math.min(14, Math.max(5, resultText.split("\n").length + 1))}
      />
      <p className="ss-hint">{s.rewriteHint}</p>
      <div className="hp-actions">
        <button type="button" className="ss-secondary" onClick={() => void onCopy()}>
          {copyState === "done" ? s.copyDone : copyState === "fail" ? s.copyFail : s.copy}
        </button>
        <button type="button" className="ss-secondary" onClick={onDownload} data-export="">
          {s.download}
        </button>
        <button
          type="button"
          className="ss-secondary"
          onClick={() => void recheck(resultText, runIdRef.current)}
          disabled={retesting}
        >
          {retesting ? s.retestBusy : s.retest}
        </button>
        <span className="ss-status" role="status" aria-live="polite">
          {retesting ? s.retestBusy : retestNote ? s.retestDone : ""}
        </span>
      </div>
      {countWords(resultText) > 0 && countWords(resultText) < SHORT_TEXT_WORDS ? (
        <p className="ss-warn">{s.shortText}</p>
      ) : null}
    </div>
  );

  const editsBlock =
    flaggedRows.length > 0 ? (
      <div className="ss-edits">
        <div className="ss-edits-head">{s.editsLabel}</div>
        <p className="ss-edits-intro">{s.editsIntro}</p>
        {flaggedRows.map(({ pair, key }) => {
          const decision = decisionOf(pair, key);
          const isDefault = decisions[key] === undefined;
          return (
            <div className="ss-edit" key={key}>
              <p className="ss-edit-text ss-edit-from">
                <strong>{s.sampleBefore}</strong> {pair.original}
              </p>
              {pair.changed ? (
                <p className="ss-edit-text ss-edit-current">
                  <strong>{s.sampleResult}</strong> {decision === "new" ? pair.rewrite : pair.original}
                </p>
              ) : (
                <p className="ss-edit-text ss-edit-current">{s.editUntouched}</p>
              )}
              {pair.changed ? (
                <div className="ss-edit-actions">
                  <button
                    type="button"
                    className="ss-mini"
                    aria-pressed={decision === "new"}
                    onClick={() => onToggle(key, pair, "new")}
                  >
                    {s.editKeepNew}
                  </button>
                  <button
                    type="button"
                    className="ss-mini"
                    aria-pressed={decision === "original"}
                    onClick={() => onToggle(key, pair, "original")}
                  >
                    {s.editKeepOriginal}
                  </button>
                  <span className="ss-edit-state">
                    {isDefault ? s.editUntouched : decision === "new" ? s.editKept : s.editReverted}
                  </span>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    ) : null;

  const proofBlock = (
    <div data-tool-output="" data-state={phase === "success" ? "success" : "working"}>
      <div className="proof-pair">
        {waffles}
        {changeLine != null ? (
          <p className="ss-change-line" aria-live="polite">
            {changeLine}
          </p>
        ) : phase === "success" && afterPct == null ? null : beforePct != null ? (
          <p className="ss-change-line ss-warn" aria-live="polite">
            {s.partialScore}
          </p>
        ) : null}
      </div>
      {phase === "success" ? (
        <>
          {rewriteBlock}
          {editsBlock}
        </>
      ) : null}
    </div>
  );

  const result =
    phase === "idle" ? (
      <div data-tool-output="" data-state="empty" className="ss-empty">
        {s.emptyDraft}
      </div>
    ) : phase === "working" && beforePct == null ? (
      <div data-tool-output="" data-state="empty" className="ss-empty">
        {s.workingNote}
      </div>
    ) : phase === "error" ? (
      <div data-tool-output="" data-state="error">
        {resultText ? (
          rewriteBlock
        ) : (
          <div className="ss-empty">
            {s.errorKeepDraft} {s.emptyDraft}
          </div>
        )}
      </div>
    ) : (
      proofBlock
    );

  const samplesStrip = (
    <div className="ss-samples" data-shipsite-sample="">
      <h2 className="ss-samples-title">{s.sampleStripTitle}</h2>
      {SAMPLES.map((sample) => (
        <div className="ss-sample" key={sample.id}>
          <div className="ss-sample-head">
            <span className="ss-sample-label">{s.tones[sample.tone]}</span>
            <button
              type="button"
              className="ss-secondary ss-sample-try"
              onClick={() => trySample(sample)}
              disabled={phase === "working"}
            >
              {phase === "working" && activeSample === sample.id ? s.primaryBusy : s.trySample}
            </button>
          </div>
          <p className="ss-sample-text">
            <strong>{s.sampleBefore}</strong> {sample.before}
          </p>
          {sampleOutcomes[sample.id] ? (
            <p className="ss-sample-text">
              <strong>{s.sampleResult}</strong> {sampleOutcomes[sample.id]}
            </p>
          ) : null}
        </div>
      ))}
      {lastDraft != null ? (
        <button type="button" className="ss-secondary ss-restore" onClick={restoreDraft}>
          {s.restoreDraft}
        </button>
      ) : null}
    </div>
  );

  const chromeConfig = {
    brandLogo: config.brandLogo ?? null,
    nav: config.nav ?? [],
    footerGroups: config.footerGroups ?? [],
    footerNote: config.footerNote ?? "",
  };

  const renderSection = (section: CopySection): ReactNode => {
    if (section.id === "faq") {
      return (
        <Section key={section.id} id="faq" title={section.title} lead={section.body}>
          <Faq items={faqEntries} />
        </Section>
      );
    }
    const useCards = section.id === "tool" || section.id === "local-or-cloud";
    const band = section.id === "worked-example" || section.id === "reading-scores" || section.id === "local-or-cloud";
    const stepsFirst = section.id === "worked-example";
    return (
      <Section key={section.id} id={section.id} title={section.title} lead={section.body} band={band}>
        {stepsFirst && section.steps?.length ? <Points items={section.steps} ordered /> : null}
        {section.table ? <SectionTable table={section.table} /> : null}
        {section.items?.length ? (
          useCards ? (
            <Cards>
              {section.items.map((item) => (
                <div className="ss-card" key={item.title}>
                  <h3>{item.title}</h3>
                  <p>{inline(item.body)}</p>
                </div>
              ))}
            </Cards>
          ) : (
            <Points items={section.items} />
          )
        ) : null}
        {!stepsFirst && section.steps?.length ? <Points items={section.steps} ordered /> : null}
      </Section>
    );
  };

  return (
    <SiteFrame>
      <SiteHeader config={chromeConfig} currentPath={route.path} />
      <main id="main">
        <HeroTool id="draft-tool" title={content.h1} intro={content.heroText} examples={samplesStrip}>
          <div data-capability="draft-revision" data-operation="tool-spec" data-state={phase}>
          <ToolFrame
            id="draft-tool-frame"
            label={s.proofTitle}
            state={phase}
            error={errorCode ?? undefined}
            input={
              <div className="hp-fields">
                <Field label={s.sourceLabel} htmlFor="hp-source">
                  <textarea
                    id="hp-source"
                    ref={sourceRef}
                    data-tool-input="source"
                    className="ss-source"
                    rows={7}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    placeholder={s.sourcePlaceholder}
                    aria-describedby="hp-source-hint"
                  />
                </Field>
                <p id="hp-source-hint" className="ss-hint">
                  {s.sourceHint}
                </p>
                {draftReady && words < SHORT_DRAFT_WORDS ? <p className="ss-warn">{s.draftTooShort}</p> : null}
                <div className="hp-timerow">
                  <Field label={s.toneLabel} htmlFor="hp-tone">
                    <select
                      id="hp-tone"
                      data-tool-input="tone"
                      className="ss-select"
                      value={tone}
                      onChange={(event) => setTone(event.target.value as ToneId)}
                    >
                      {(Object.keys(s.tones) as ToneId[]).map((id) => (
                        <option key={id} value={id}>
                          {s.tones[id]}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <PrimaryAction
                    data-jtbd-action="run"
                    hint={draftReady ? undefined : s.notReadyHint}
                    aria-busy={phase === "working"}
                    aria-disabled={phase === "working" || !draftReady ? true : undefined}
                    onClick={onPrimary}
                  >
                    {phase === "working" ? s.primaryBusy : s.primary}
                  </PrimaryAction>
                </div>
                {draftReady ? (
                  <button type="button" className="ss-mini" onClick={clearDraft}>
                    {s.clear}
                  </button>
                ) : null}
                {phase === "working" ? (
                  <p className="ss-status" role="status">
                    {stageLine}
                  </p>
                ) : null}
                {phase === "error" ? (
                  <div className="ss-error" role="alert">
                    <strong>{s.errorTitle}</strong> {stageText("error", s)} —{" "}
                    {errorCode === "model_load"
                      ? s.errorModelDownload
                      : errorCode === "memory"
                        ? s.errorMemory
                        : errorCode === "unsupported"
                          ? s.unsupported
                          : s.errorModelRun(errorDetail || s.stageError)}{" "}
                    {s.errorKeepDraft}
                    <button type="button" className="ss-mini" onClick={onPrimary}>
                      {s.retry}
                    </button>
                  </div>
                ) : null}
                {sampleNote ? (
                  <p className="ss-ok" role="status">
                    {s.sampleLoaded}
                    {lastDraft != null ? (
                      <button type="button" className="ss-mini" onClick={restoreDraft}>
                        {s.restoreDraft}
                      </button>
                    ) : null}
                  </p>
                ) : null}
              </div>
            }
            result={result}
          >
            <p className="ss-tool-note">
              {s.modelLine(DETECTOR_MODEL)} · {s.onDevice}
              {device != null ? ` · ${s.cachedNote}` : ""}
            </p>
            {estimated ? (
              <p className="ss-tool-note" role="status">
                {s.patternNote}
              </p>
            ) : null}
          </ToolFrame>
          </div>
        </HeroTool>
        {sections.map(renderSection)}
        <Closing
          id="closing"
          title={ctas[0]?.label ?? content.h1}
          action={
            <span className="hp-closing-actions">
              {ctas.map((cta) => (
                <a
                  key={cta.href}
                  className={cta.primary ? "ss-primary ss-action" : "ss-secondary ss-action"}
                  href={cta.href}
                >
                  {cta.label}
                </a>
              ))}
            </span>
          }
        />
      </main>
      <SiteFooter config={chromeConfig} />
    </SiteFrame>
  );
}
