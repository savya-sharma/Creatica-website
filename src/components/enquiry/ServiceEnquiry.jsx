"use client";

import "./enquiry.css";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import RollingText from "@/components/RollingText";
import { onPreloaderDone } from "@/lib/preloader";
import {
  ENQUIRY_SECTION_ID,
  ENQUIRY_SELECT_EVENT,
  scrollToEnquiry,
  selectEnquiryService,
  takePendingEnquiry,
} from "@/lib/enquiry";
import {
  ENQUIRY_SERVICES,
  EMPTY_ENQUIRY,
  ENQUIRY_FIELD_ORDER,
  ENQUIRY_MAX_LENGTH,
  toEnquiryPayload,
  validateEnquiry,
  describeEnquiryErrors,
} from "@/lib/enquiryForm";

gsap.registerPlugin(ScrollTrigger, SplitText);

// The Service Enquiry section: the site's one short enquiry form, directly
// below Services on the home page (page.js). Every enquiry CTA leads here
// (lib/enquiry.js, EnquiryButton.jsx). Submits to POST /api/enquiry, which
// mails the company inbox through the same delivery as the contact form.

const STATUS = { IDLE: "idle", SUBMITTING: "submitting", SUCCESS: "success", ERROR: "error" };
const STATUS_ID = "enquiry-form-status";
// a hung request must end in a visible error, never an endless "Submitting..."
const REQUEST_TIMEOUT_MS = 15000;
const GENERIC_ERROR = "Something went wrong. Please try again.";
const SUCCESS_MESSAGE = "Thank you for your enquiry! Our team will get back to you shortly.";
const REVEAL_START = "top 80%";

export default function ServiceEnquiry() {
  const sectionRef = useRef(null);
  const formRef = useRef(null);
  const honeypotRef = useRef(null);
  const successRef = useRef(null);
  // synchronous guard: state lands a render later, so two fast clicks (or
  // Enter + click) could both get past a `status` check
  const submittingRef = useRef(false);
  const abortRef = useRef(null);

  const [values, setValues] = useState(EMPTY_ENQUIRY);
  const [status, setStatus] = useState(STATUS.IDLE);
  const [errorMessage, setErrorMessage] = useState("");
  // validation feedback appears after a submit attempt, then follows the
  // fields live so the message shrinks as each one is fixed
  const [showErrors, setShowErrors] = useState(false);

  const errors = showErrors ? validateEnquiry(toEnquiryPayload(values)) : {};
  const validationMessage = describeEnquiryErrors(errors);
  const shownError = validationMessage || (status === STATUS.ERROR ? errorMessage : "");
  const submitting = status === STATUS.SUBMITTING;

  const statusRef = useRef(status);
  useEffect(() => {
    statusRef.current = status;
  });

  // a CTA's service: pre-select it (and bring back a fresh form after a
  // finished enquiry)
  useEffect(() => {
    function onSelect(event) {
      const service = event.detail?.service;
      if (!ENQUIRY_SERVICES.includes(service)) return;
      if (statusRef.current === STATUS.SUCCESS) {
        setStatus(STATUS.IDLE);
        setShowErrors(false);
      }
      setValues((prev) => (prev.service === service ? prev : { ...prev, service }));
    }
    window.addEventListener(ENQUIRY_SELECT_EVENT, onSelect);
    return () => window.removeEventListener(ENQUIRY_SELECT_EVENT, onSelect);
  }, []);

  // arriving from a CTA on another page, or straight at /#service-enquiry:
  // land on the section once the page has settled - after the entry loader
  // (on a fresh load), and a frame after the home page's own reset to the
  // top (Hero.jsx, SmoothScroll.jsx), which would otherwise undo it
  useEffect(() => {
    const request = takePendingEnquiry();
    if (!request && window.location.hash !== `#${ENQUIRY_SECTION_ID}`) return undefined;

    let frame = 0;
    const stop = onPreloaderDone(() => {
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          selectEnquiryService(request?.service);
          scrollToEnquiry({ immediate: true, focus: request?.focus });
        });
      });
    });
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, []);

  // leaving the page mid-request: drop the result rather than updating an
  // unmounted form
  useEffect(() => () => abortRef.current?.abort(), []);

  // the form (and its focused submit button) gives way to the thank-you
  // message: move focus to it so it's announced and Tab carries on from here
  useEffect(() => {
    if (status === STATUS.SUCCESS) successRef.current?.focus({ preventScroll: true });
  }, [status]);

  // entrance, in the Services section's language: the heading rises line by
  // line out of a mask and the intro copy fades up after it. The form panel
  // itself never animates - arriving from a CTA, it is simply there, ready.
  // (Labels and inputs are never split either: that rebuilds their DOM and
  // drops event handlers.)
  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return undefined;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return undefined;

    const ctx = gsap.context(() => {
      let hasPlayed = false;
      const split = SplitText.create(section.querySelectorAll("[data-split]"), {
        type: "lines",
        mask: "lines",
        autoSplit: true,
        onSplit(self) {
          if (hasPlayed) {
            gsap.set(self.lines, { yPercent: 0 });
            return undefined;
          }
          gsap.set(self.lines, { yPercent: 110 });
          return gsap.to(self.lines, {
            yPercent: 0,
            duration: 0.8,
            ease: "power3.out",
            stagger: 0.06,
            scrollTrigger: {
              trigger: section,
              start: REVEAL_START,
              once: true,
              onEnter: () => {
                hasPlayed = true;
              },
            },
          });
        },
      });

      gsap.from(section.querySelectorAll("[data-fade]"), {
        autoAlpha: 0,
        y: 16,
        duration: 0.9,
        delay: 0.15,
        ease: "power3.out",
        stagger: 0.07,
        scrollTrigger: { trigger: section, start: REVEAL_START, once: true },
      });

      return () => split.revert();
    }, section);

    return () => ctx.revert();
  }, []);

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

  function startOver() {
    setStatus(STATUS.IDLE);
    setShowErrors(false);
    // the form is back on the next render - put the visitor in its first field
    requestAnimationFrame(() => formRef.current?.elements.namedItem("service")?.focus());
  }

  const fieldProps = (name) => ({
    id: `enquiry-${name}`,
    name,
    value: values[name],
    onChange: handleChange,
    // read-only rather than disabled while sending, so focus isn't thrown
    // out of the form (a <select> has no read-only state)
    readOnly: submitting && name !== "service" ? true : undefined,
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? STATUS_ID : undefined,
  });

  // one numbered row of the form: number, label, control - the same
  // numbered rhythm as the Services list directly above
  const row = (number, name, label, control) => (
    <div className="enquiry-row" data-invalid={errors[name] ? "" : undefined}>
      <span className="enquiry-row-number" aria-hidden="true">
        {number}
      </span>
      <label className="enquiry-label" htmlFor={`enquiry-${name}`}>
        {label}
      </label>
      <div className="enquiry-control">{control}</div>
    </div>
  );

  return (
    <section
      className="enquiry-section"
      id={ENQUIRY_SECTION_ID}
      ref={sectionRef}
      aria-labelledby="enquiry-heading"
    >
      {/* the same slim left column as Services, so the two read as one run */}
      <aside className="enquiry-aside">
        <p className="services-eyebrow no-select" data-fade>
          <span>Enquiry</span>
          <span className="services-eyebrow-slash" aria-hidden="true">/</span>
          <span>Start a project</span>
        </p>
      </aside>

      <div className="enquiry-main">
        <header className="enquiry-intro">
          <h2 className="enquiry-heading no-select" id="enquiry-heading" data-split>
            Have a project <em>in mind?</em>
          </h2>
          <div className="enquiry-intro-side" data-fade>
            <p className="enquiry-text">
              Tell us what you&apos;re looking for, and let&apos;s explore how we can bring your
              ideas to life.
            </p>
            <p className="enquiry-alt">
              Prefer to share a full brief?{" "}
              <Link href="/contact" className="enquiry-alt-link">
                Use our contact page
              </Link>
            </p>
          </div>
        </header>

        <div className="enquiry-panel">
          <div className="enquiry-panel-head no-select" aria-hidden="true">
            <span>Service enquiry</span>
            <span>All fields required</span>
          </div>

          {status === STATUS.SUCCESS ? (
            <div className="enquiry-success" ref={successRef} tabIndex={-1} role="status">
              <span className="enquiry-success-mark" aria-hidden="true" />
              <p className="enquiry-success-text">{SUCCESS_MESSAGE}</p>
              <button type="button" className="enquiry-text-button no-select" onClick={startOver}>
                Send another enquiry
              </button>
            </div>
          ) : (
            // noValidate: validation runs in handleSubmit and is reported in
            // the status line below, not in browser bubbles
            <form className="enquiry-form" onSubmit={handleSubmit} ref={formRef} noValidate>
              {row(
                "01",
                "service",
                "Service",
                <div className="enquiry-select-wrap">
                  <select className="enquiry-input enquiry-select" required {...fieldProps("service")}>
                    <option value="" disabled>
                      Select a service
                    </option>
                    {ENQUIRY_SERVICES.map((service) => (
                      <option key={service} value={service}>
                        {service}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {row(
                "02",
                "name",
                "Full name",
                <input
                  className="enquiry-input"
                  type="text"
                  placeholder="Your name"
                  autoComplete="name"
                  maxLength={ENQUIRY_MAX_LENGTH.name}
                  required
                  {...fieldProps("name")}
                />
              )}

              {row(
                "03",
                "email",
                "Email address",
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
              )}

              {row(
                "04",
                "phone",
                "Mobile number",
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
              )}

              {row(
                "05",
                "message",
                "Short message",
                <textarea
                  className="enquiry-input enquiry-textarea"
                  placeholder="A line or two about your project or question."
                  rows={3}
                  maxLength={ENQUIRY_MAX_LENGTH.message}
                  required
                  {...fieldProps("message")}
                />
              )}

              {/* spam trap: hidden from people and assistive tech; a bot that
                  fills it is quietly dropped by the API */}
              <div className="enquiry-trap" aria-hidden="true">
                <label>
                  Website
                  <input ref={honeypotRef} type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
                </label>
              </div>

              <div className="enquiry-actions">
                <div className="enquiry-note">
                  {/* the error takes the note's place; the live region is
                      always mounted so assistive tech is already watching
                      it when the result lands */}
                  {!shownError && (
                    <p className="enquiry-status">
                      <span className="enquiry-meta-dot" aria-hidden="true" />
                      We respond within 24 hours
                    </p>
                  )}
                  <div className="enquiry-live" role="status" aria-live="polite">
                    {shownError && (
                      <p className="enquiry-status enquiry-status--error" id={STATUS_ID}>
                        {shownError}
                      </p>
                    )}
                  </div>
                </div>

                <button
                  className="site-footer-button btn-glass enquiry-submit no-select"
                  type="submit"
                  disabled={submitting}
                  aria-busy={submitting || undefined}
                >
                  <RollingText>{submitting ? "Submitting..." : "Submit Enquiry"}</RollingText>{" "}
                  <span aria-hidden="true">&#8599;</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
