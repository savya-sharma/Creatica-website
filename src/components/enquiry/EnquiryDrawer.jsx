"use client";

import "./enquiry.css";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import RollingText from "@/components/RollingText";
import { lenisStore } from "@/lib/lenis";
import { ENQUIRY_OPEN_EVENT } from "@/lib/enquiry";
import {
  ENQUIRY_SERVICES,
  EMPTY_ENQUIRY,
  ENQUIRY_FIELD_ORDER,
  ENQUIRY_MAX_LENGTH,
  toEnquiryPayload,
  validateEnquiry,
  describeEnquiryErrors,
} from "@/lib/enquiryForm";

// The site-wide service enquiry form: a drawer from the right, mounted once
// in the root layout and opened by every enquiry CTA (lib/enquiry.js
// openEnquiry, components/enquiry/EnquiryButton.jsx). It stays mounted while
// closed, so whatever the visitor typed is still there when they reopen it;
// it clears only after a successful send. Submits to POST /api/enquiry,
// which mails the company inbox the same way the contact form does.

const STATUS = { IDLE: "idle", SUBMITTING: "submitting", SUCCESS: "success", ERROR: "error" };
const STATUS_ID = "enquiry-form-status";
// a hung request must end in a visible error, never an endless "Submitting..."
const REQUEST_TIMEOUT_MS = 15000;
const GENERIC_ERROR = "Something went wrong. Please try again.";
const SUCCESS_MESSAGE = "Thank you for your enquiry! Our team will get back to you shortly.";
const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]):not([tabindex="-1"]), select:not([disabled]), textarea:not([disabled])';

export default function EnquiryDrawer() {
  const pathname = usePathname();
  const panelRef = useRef(null);
  const formRef = useRef(null);
  const honeypotRef = useRef(null);
  const openerRef = useRef(null);
  // synchronous guard: state lands a render later, so two fast clicks (or
  // Enter + click) could both get past a `status` check
  const submittingRef = useRef(false);
  const abortRef = useRef(null);

  // the page it was opened on (null: closed) - navigating away (browser
  // back, a link elsewhere) leaves it closed without an extra effect
  const [openOn, setOpenOn] = useState(null);
  const open = openOn !== null && openOn === pathname;
  const [values, setValues] = useState(EMPTY_ENQUIRY);
  const [status, setStatus] = useState(STATUS.IDLE);
  const [errorMessage, setErrorMessage] = useState("");
  // validation feedback appears after a submit attempt, then follows the
  // fields live so the message shrinks as each one is fixed
  const [showErrors, setShowErrors] = useState(false);

  const errors = showErrors ? validateEnquiry(toEnquiryPayload(values)) : {};
  const validationMessage = describeEnquiryErrors(errors);
  const submitting = status === STATUS.SUBMITTING;

  // latest values for the long-lived open listener below
  const latest = useRef({ pathname, status });
  useEffect(() => {
    latest.current = { pathname, status };
  });

  // -- opening -----------------------------------------------------------
  useEffect(() => {
    function onOpen(event) {
      const { service, opener } = event.detail ?? {};
      openerRef.current = opener ?? document.activeElement;
      // a finished enquiry starts over as a fresh form; a failed one keeps
      // its message so the visitor can retry
      if (latest.current.status === STATUS.SUCCESS) {
        setStatus(STATUS.IDLE);
        setShowErrors(false);
      }
      if (service && ENQUIRY_SERVICES.includes(service)) {
        setValues((prev) => (prev.service === service ? prev : { ...prev, service }));
      }
      setOpenOn(latest.current.pathname);
    }
    window.addEventListener(ENQUIRY_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(ENQUIRY_OPEN_EVENT, onOpen);
  }, []);

  function close() {
    setOpenOn(null);
  }

  // leaving mid-request: drop the result rather than updating an unmounted form
  useEffect(() => () => abortRef.current?.abort(), []);

  // -- while open: scroll lock, focus, keys ---------------------------------
  useEffect(() => {
    if (!open) return undefined;

    // restores exactly what it found - the intro loader or the work
    // carousel may hold their own Lenis stop / overflow lock across this
    const html = document.documentElement;
    const lenis = lenisStore.instance;
    const saved = {
      lenisStopped: !!lenis?.isStopped,
      overflow: html.style.overflow,
      gutter: html.style.scrollbarGutter,
    };
    lenis?.stop();
    html.style.scrollbarGutter = "stable";
    html.style.overflow = "hidden";

    // first field once the panel is visible (visibility flips this frame)
    const focusFrame = requestAnimationFrame(() => {
      const panel = panelRef.current;
      const first = panel?.querySelector("select, input:not([tabindex='-1']), textarea") ?? panel;
      first?.focus({ preventScroll: true });
    });

    function onKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpenOn(null);
        return;
      }
      // keep Tab inside the drawer
      if (event.key === "Tab") {
        const panel = panelRef.current;
        if (!panel) return;
        const focusable = [...panel.querySelectorAll(FOCUSABLE)];
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!panel.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        } else if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);

    return () => {
      cancelAnimationFrame(focusFrame);
      window.removeEventListener("keydown", onKeyDown);
      html.style.overflow = saved.overflow;
      html.style.scrollbarGutter = saved.gutter;
      if (!saved.lenisStopped) lenis?.start();
      // hand focus back to the CTA that opened it, if it's still on the page
      const opener = openerRef.current;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
      openerRef.current = null;
    };
  }, [open]);

  // the form (and its focused submit button) is replaced by the thank-you
  // message: keep focus inside the drawer, on its Close button
  const successCloseRef = useRef(null);
  useEffect(() => {
    if (status === STATUS.SUCCESS) successCloseRef.current?.focus({ preventScroll: true });
  }, [status]);

  // -- form ------------------------------------------------------------------
  function handleChange(event) {
    const { name, value } = event.target;
    setValues((prev) => (prev[name] === value ? prev : { ...prev, [name]: value }));
    // editing after a failed send clears the old error
    if (status === STATUS.ERROR) {
      setStatus(STATUS.IDLE);
      setErrorMessage("");
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submittingRef.current) return;

    const payload = toEnquiryPayload(values);
    const found = validateEnquiry(payload);
    const firstInvalid = ENQUIRY_FIELD_ORDER.find((field) => found[field]);
    if (firstInvalid) {
      setShowErrors(true);
      setErrorMessage("");
      setStatus(STATUS.ERROR);
      formRef.current?.elements.namedItem(firstInvalid)?.focus();
      return;
    }

    submittingRef.current = true;
    setShowErrors(false);
    setErrorMessage("");
    setStatus(STATUS.SUBMITTING);

    const controller = new AbortController();
    abortRef.current = controller;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch("/api/enquiry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, website: honeypotRef.current?.value ?? "" }),
        signal: controller.signal,
      });
      const result = await response.json().catch(() => ({}));

      if (!response.ok || !result.success) {
        throw new Error(result.error || GENERIC_ERROR);
      }

      // reset only once the enquiry has actually been accepted
      setValues(EMPTY_ENQUIRY);
      setStatus(STATUS.SUCCESS);
    } catch (error) {
      if (controller.signal.aborted && !timedOut) return; // unmounted
      setErrorMessage(
        timedOut
          ? "The request timed out. Please try again."
          : error.name === "TypeError"
            ? "Couldn't reach the server. Check your connection and try again."
            : error.message || GENERIC_ERROR
      );
      setStatus(STATUS.ERROR);
    } finally {
      clearTimeout(timeout);
      submittingRef.current = false;
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  const fieldProps = (name) => ({
    id: `enquiry-${name}`,
    name,
    value: values[name],
    onChange: handleChange,
    // read-only rather than disabled while sending, so focus isn't thrown
    // out of the drawer (a <select> has no read-only, it just stays live)
    readOnly: submitting && name !== "service" ? true : undefined,
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? STATUS_ID : undefined,
  });

  return (
    <div className={open ? "enquiry is-open" : "enquiry"} inert={!open}>
      <div className="enquiry-backdrop" onClick={close} aria-hidden="true" />

      <div
        className="enquiry-panel"
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="enquiry-title"
        tabIndex={-1}
        // the panel scrolls itself on short screens; Lenis must leave it be
        data-lenis-prevent
      >
        <div className="enquiry-head">
          <p className="enquiry-eyebrow no-select">
            <span className="enquiry-eyebrow-dot" aria-hidden="true" />
            Service enquiry
          </p>
          <button type="button" className="enquiry-close" onClick={close} aria-label="Close enquiry form">
            <span aria-hidden="true" />
          </button>
        </div>

        <h2 className="enquiry-title no-select" id="enquiry-title">
          <em>Let&apos;s</em> Talk
        </h2>
        <p className="enquiry-subtitle">
          Tell us what you need - we respond within 24 hours.
        </p>

        {status === STATUS.SUCCESS ? (
          <div className="enquiry-success">
            <span className="enquiry-success-mark" aria-hidden="true" />
            <p className="enquiry-success-text" role="status">
              {SUCCESS_MESSAGE}
            </p>
            <button
              type="button"
              ref={successCloseRef}
              className="site-footer-button btn-glass enquiry-submit no-select"
              onClick={close}
            >
              <RollingText>Close</RollingText>
            </button>
          </div>
        ) : (
          // noValidate: validation runs in handleSubmit and is reported in
          // the status line below, not in browser bubbles
          <form className="enquiry-form" onSubmit={handleSubmit} ref={formRef} noValidate>
            <div className="enquiry-field">
              <label className="enquiry-label" htmlFor="enquiry-service">
                Select service*
              </label>
              <div className="enquiry-select-wrap">
                <select className="enquiry-input enquiry-select" required {...fieldProps("service")}>
                  <option value="" disabled>
                    Choose a service
                  </option>
                  {ENQUIRY_SERVICES.map((service) => (
                    <option key={service} value={service}>
                      {service}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="enquiry-field">
              <label className="enquiry-label" htmlFor="enquiry-name">
                Full name*
              </label>
              <input
                className="enquiry-input"
                type="text"
                placeholder="Your name"
                autoComplete="name"
                maxLength={ENQUIRY_MAX_LENGTH.name}
                required
                {...fieldProps("name")}
              />
            </div>

            <div className="enquiry-row">
              <div className="enquiry-field">
                <label className="enquiry-label" htmlFor="enquiry-email">
                  Email address*
                </label>
                <input
                  className="enquiry-input"
                  type="email"
                  placeholder="example@email.com"
                  autoComplete="email"
                  inputMode="email"
                  maxLength={ENQUIRY_MAX_LENGTH.email}
                  required
                  {...fieldProps("email")}
                />
              </div>

              <div className="enquiry-field">
                <label className="enquiry-label" htmlFor="enquiry-phone">
                  Mobile number*
                </label>
                <input
                  className="enquiry-input"
                  type="tel"
                  placeholder="+91 98765 43210"
                  autoComplete="tel"
                  inputMode="tel"
                  maxLength={ENQUIRY_MAX_LENGTH.phone}
                  required
                  {...fieldProps("phone")}
                />
              </div>
            </div>

            <div className="enquiry-field">
              <label className="enquiry-label" htmlFor="enquiry-message">
                Short message*
              </label>
              <textarea
                className="enquiry-input enquiry-textarea"
                placeholder="A line or two about your project or question."
                rows={3}
                maxLength={ENQUIRY_MAX_LENGTH.message}
                required
                {...fieldProps("message")}
              />
            </div>

            {/* spam trap: hidden from people and assistive tech; a bot that
                fills it is quietly dropped by the API */}
            <div className="enquiry-trap" aria-hidden="true">
              <label>
                Website
                <input ref={honeypotRef} type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
              </label>
            </div>

            <button
              className="site-footer-button btn-glass enquiry-submit no-select"
              type="submit"
              disabled={submitting}
              aria-busy={submitting || undefined}
            >
              <RollingText>{submitting ? "Submitting..." : "Submit Enquiry"}</RollingText>{" "}
              <span aria-hidden="true">&rarr;</span>
            </button>

            {/* always mounted so assistive tech is already watching it when
                the result lands */}
            <div className="enquiry-live" role="status" aria-live="polite">
              {(validationMessage || (status === STATUS.ERROR && errorMessage)) && (
                <p className="enquiry-status enquiry-status--error" id={STATUS_ID}>
                  {validationMessage || errorMessage}
                </p>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
