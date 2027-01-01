"use client";

// The contact form both /contact/ and /refund/ point at. Posts JSON to the
// Worker's /api/_site/contact, keeps the visitor's text on every error path,
// and reports each state in the same [data-shipsite-status] line.
import { useRef, useState, type FormEvent } from "react";
import { uiStringsFor } from "../../lib/ui-strings";

type FormState =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "sent"; id: string }
  | { kind: "error"; message: string; invalid: "email" | "message" | null };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ContactForm({ path, withOrderReference = true }: { path: string; withOrderReference?: boolean }) {
  const t = uiStringsFor();
  const [state, setState] = useState<FormState>({ kind: "idle" });
  const formRef = useRef<HTMLFormElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.kind === "busy") return;
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const email = String(data.get("email") ?? "").trim();
    const orderReference = String(data.get("orderReference") ?? "").trim();
    const message = String(data.get("message") ?? "").trim();
    const invalid = EMAIL_RE.test(email) ? (message.length > 0 ? null : "message") : "email";
    if (invalid) {
      setState({ kind: "error", message: t.forms.contactFixFields, invalid });
      (invalid === "email" ? emailRef : messageRef).current?.focus();
      return;
    }
    setState({ kind: "busy" });
    try {
      const res = await fetch("/api/_site/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          message,
          ...(orderReference ? { orderReference } : {}),
          path,
        }),
      });
      const payload = (await res.json().catch(() => null)) as { ok?: boolean; id?: string; error?: string } | null;
      if (res.ok && payload && payload.ok) {
        formRef.current?.reset();
        setState({ kind: "sent", id: typeof payload.id === "string" ? payload.id : "" });
        return;
      }
      const code = payload && payload.error;
      setState({
        kind: "error",
        message:
          code === "rate_limited"
            ? t.forms.contactRateLimited
            : code === "invalid_fields"
              ? t.forms.contactFixFields
              : t.forms.contactUnavailable,
        invalid: code === "invalid_fields" ? "email" : null,
      });
    } catch {
      setState({ kind: "error", message: t.forms.contactUnavailable, invalid: null });
    }
  }

  const invalidEmail = state.kind === "error" && state.invalid === "email";
  const invalidMessage = state.kind === "error" && state.invalid === "message";

  return (
    <form ref={formRef} className="pg-form" data-shipsite-contact onSubmit={onSubmit} noValidate>
      <div className="pg-field">
        <label className="pg-label" htmlFor="pg-contact-name">
          {t.forms.contactName}
        </label>
        <input className="pg-input" id="pg-contact-name" name="name" type="text" autoComplete="name" maxLength={120} />
      </div>
      <div className="pg-field">
        <label className="pg-label" htmlFor="pg-contact-email">
          {t.forms.contactEmail}
        </label>
        <input
          className="pg-input"
          id="pg-contact-email"
          name="email"
          type="email"
          autoComplete="email"
          maxLength={254}
          required
          ref={emailRef}
          aria-invalid={invalidEmail || undefined}
          aria-describedby={invalidEmail ? "pg-contact-status" : undefined}
        />
      </div>
      {withOrderReference ? (
        <div className="pg-field">
          <label className="pg-label" htmlFor="pg-contact-order">
            {t.forms.contactOrderRef}
          </label>
          <input className="pg-input" id="pg-contact-order" name="orderReference" type="text" maxLength={160} aria-describedby="pg-contact-order-hint" />
          <p className="pg-hint" id="pg-contact-order-hint">
            {t.forms.contactOrderRefHint}
          </p>
        </div>
      ) : null}
      <div className="pg-field">
        <label className="pg-label" htmlFor="pg-contact-message">
          {t.forms.contactMessage}
        </label>
        <textarea
          className="pg-textarea"
          id="pg-contact-message"
          name="message"
          rows={6}
          maxLength={4000}
          required
          ref={messageRef}
          aria-invalid={invalidMessage || undefined}
          aria-describedby={invalidMessage ? "pg-contact-status" : undefined}
        />
      </div>
      <button className="pg-btn pg-btn-primary" type="submit" disabled={state.kind === "busy"} aria-busy={state.kind === "busy" || undefined}>
        {state.kind === "busy" ? t.forms.contactSending : t.forms.contactSend}
      </button>
      <p className="pg-status" id="pg-contact-status" data-shipsite-status data-ok={state.kind === "sent" ? "true" : state.kind === "error" ? "false" : undefined} role="status">
        {state.kind === "sent" ? (
          <>
            {t.forms.contactSent} {t.forms.contactSentNote}
          </>
        ) : state.kind === "error" ? (
          state.message
        ) : null}
      </p>
    </form>
  );
}
