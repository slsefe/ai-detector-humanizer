"use client";

// The one purchase control: an anchor to the Worker's checkout route for one
// tier. When the site's payment keys or products are missing (checked once
// against /api/pay/status after hydration), the anchor is replaced by a note
// — no dead checkout control is left on the page. When it is connected, a
// press marks the waiting state honestly while the browser follows the link.
import { useEffect, useState } from "react";
import { uiStringsFor } from "../../lib/ui-strings";

type Status = "unknown" | "ready" | "off";

export function CheckoutLink({
  tier,
  label,
  primary = false,
  className = "",
}: {
  tier: string;
  label: string;
  primary?: boolean;
  className?: string;
}) {
  const t = uiStringsFor();
  const [status, setStatus] = useState<Status>("unknown");
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/pay/status")
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { keysBound?: boolean; products?: string[] } | null) => {
        if (!alive || !payload) return;
        const ready = Boolean(payload.keysBound) && Array.isArray(payload.products) && payload.products.length > 0;
        setStatus(ready ? "ready" : "off");
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (status === "off") {
    return (
      <p className={`pg-checkout-note ${className}`.trim()}>
        {t.forms.checkoutOff}
      </p>
    );
  }

  const classes = ["pg-btn", primary ? "pg-btn-primary" : "pg-btn-ghost", className].filter(Boolean).join(" ");
  return (
    <a
      href={`/api/pay/checkout?plan=${encodeURIComponent(tier)}`}
      className={classes}
      data-shipsite-checkout={tier}
      aria-busy={waiting || undefined}
      onClick={() => {
        if (status === "ready") setWaiting(true);
      }}
    >
      {waiting ? t.forms.checkoutConnecting : label}
    </a>
  );
}
