"use client";
import { useState } from "react";
import type { UiStrings } from "@/lib/ui-strings";
import { uiStringsFor } from "@/lib/ui-strings";

type Props = { language?: string };

export function ContactForm({ language = "en" }: Props) {
  const t = uiStringsFor(language);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    if (!String(data.get("message") || "").trim() || !String(data.get("email") || "").trim()) {
      setStatus(t.contactInvalid);
      return;
    }
    setBusy(true);
    setStatus(t.contactSending);
    try {
      const res = await fetch("/api/_site/contact", { method: "POST", body: data });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok !== false) {
        setStatus(t.contactSent);
        form.reset();
      } else {
        setStatus(t.contactFailed);
      }
    } catch {
      setStatus(t.contactFailed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="ae-form" data-shipsite-contact onSubmit={onSubmit}>
      <label className="ae-field">
        {t.contactMessage}
        <textarea name="message" rows={6} required />
      </label>
      <label className="ae-field">
        {t.contactEmail}
        <input type="email" name="email" autoComplete="email" required />
      </label>
      <button className="ss-primary ae-form-send" type="submit" aria-busy={busy} disabled={busy}>
        {busy ? t.contactSending : t.contactSend}
      </button>
      <p className="ae-status" data-shipsite-status role="status" aria-live="polite">{status}</p>
    </form>
  );
}
