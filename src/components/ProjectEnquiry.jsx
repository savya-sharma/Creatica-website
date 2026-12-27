"use client";

import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SERVICE_NAMES } from "@/data/services";
import { EMPTY_ENQUIRY, ENQUIRY_FIELDS, enquiryErrors, phoneInput, toEnquiry } from "@/lib/contactForm";
import { ENQUIRY_ID, onEnquiryPick } from "@/lib/enquiryPick";
import { lenisStore } from "@/lib/lenis";
import { pacedReveal } from "@/lib/revealPacing";
import RollingText from "./RollingText";
import CornerDownRightIcon from "./icons/CornerDownRightIcon";
import "./project-enquiry.css";

gsap.registerPlugin(ScrollTrigger);

// The project enquiry under the packaging showcase: services on the left, the
// visitor's details on the right, one form. It goes through the Contact page's own
// route (app/api/contact) to the same inbox; its rules are in lib/contactForm.js,
// shared with the server.

const REQUEST_TIMEOUT_MS = 15000;
const TYPING_PAUSE_MS = 600; // a field is checked this long after the last key
const LEAVE_MS = 200; // or after leaving it (not at once: a press on the button must not see it move)
const GENERIC_ERROR = "Something went wrong. Please try again.";

const FIELDS = [
  { name: "name", label: "Full name", type: "text", autoComplete: "name" },
  { name: "email", label: "Email address", type: "email", autoComplete: "email", inputMode: "email" },
  { name: "phone", label: "Phone number", type: "tel", autoComplete: "tel", inputMode: "tel" },
  { name: "message", label: "Short message", rows: 3 },
];

export default function ProjectEnquiry() {
  const sectionRef = useRef(null);
  const formRef = useRef(null);
  const doneRef = useRef(null);
  const abortRef = useRef(null);
  // set at once (state lands a render later): a second click or Enter can't pass
  const sendingRef = useRef(false);

  const [values, setValues] = useState(EMPTY_ENQUIRY);
  const [status, setStatus] = useState("idle"); // idle | sending | sent | failed
  const [failure, setFailure] = useState("");
  // each field's error shows once it has been filled in (or sending was tried), then
  // follows it as it is fixed
  const [checked, setChecked] = useState({});
  const [refused, setRefused] = useState(false); // something but a number typed as the phone
  const timers = useRef({});
  const [sentBy, setSentBy] = useState(null); // what the confirmation repeats

  const sending = status === "sending";
  const found = enquiryErrors(toEnquiry(values));
  const errors = Object.fromEntries(ENQUIRY_FIELDS.filter((name) => checked[name]).map((name) => [name, found[name]]));
  if (refused) errors.phone = "Numbers only, please.";

  useEffect(() => {
    const pending = timers.current;
    return () => {
      abortRef.current?.abort();
      Object.values(pending).forEach(clearTimeout);
    };
  }, []);

  // a service's own "Start a project" (Services.jsx) comes here with it chosen
  useEffect(
    () =>
      onEnquiryPick((service) => {
        if (sendingRef.current) return;
        setStatus((now) => (now === "sent" ? "idle" : now));
        setValues((prev) => (prev.services.includes(service) ? prev : { ...prev, services: [...prev.services, service] }));
      }),
    [],
  );

  useEffect(() => {
    const done = doneRef.current;
    if (status !== "sent" || !done) return;
    done.focus({ preventScroll: true });
    // the form was left at its foot: bring the confirmation clear of the navbar
    const { top, bottom } = done.getBoundingClientRect();
    if (top > 110 && bottom < window.innerHeight) return;
    const lenis = lenisStore.instance;
    if (lenis) lenis.scrollTo(done, { offset: -window.innerHeight * 0.3 });
    else done.scrollIntoView({ block: "center" });
  }, [status]);

  function change(name, value) {
    setValues((prev) => ({ ...prev, [name]: value }));
    if (status === "failed") setStatus("idle");
  }

  function checkSoon(name, delay) {
    clearTimeout(timers.current[name]);
    timers.current[name] = setTimeout(() => setChecked((prev) => ({ ...prev, [name]: true })), delay);
  }

  function type(event) {
    const { name, value, selectionStart } = event.target;
    if (name === "phone") {
      const kept = phoneInput(value);
      setRefused(/[^\d\s().+-]/.test(value));
      if (kept !== value) {
        // the caret stays where it was typed
        const input = event.target;
        const caret = phoneInput(value.slice(0, selectionStart)).length;
        requestAnimationFrame(() => input.setSelectionRange(caret, caret));
      }
      change(name, kept);
    } else change(name, value);
    checkSoon(name, TYPING_PAUSE_MS);
  }

  function leave(event) {
    const { name, value } = event.target;
    if (name === "phone") setRefused(false);
    if (value) checkSoon(name, LEAVE_MS);
  }

  function toggleService(service) {
    if (sending) return;
    const chosen = values.services;
    change("services", chosen.includes(service) ? chosen.filter((s) => s !== service) : [...chosen, service]);
  }

  async function submit(event) {
    event.preventDefault();
    if (sendingRef.current) return;

    const enquiry = toEnquiry(values);
    const wrong = enquiryErrors(enquiry);
    const first = ENQUIRY_FIELDS.find((field) => wrong[field]);
    Object.values(timers.current).forEach(clearTimeout);
    setRefused(false);
    if (first) {
      setChecked(Object.fromEntries(ENQUIRY_FIELDS.map((field) => [field, true])));
      setStatus("idle");
      formRef.current?.elements.namedItem(first)?.focus();
      return;
    }

    sendingRef.current = true;
    setChecked({});
    setStatus("sending");
    const controller = new AbortController();
    abortRef.current = controller;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(enquiry),
        signal: controller.signal,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.error || GENERIC_ERROR);
      setSentBy({ name: enquiry.name.split(/\s+/)[0], email: enquiry.email });
      setValues(EMPTY_ENQUIRY);
      setStatus("sent");
    } catch (error) {
      if (controller.signal.aborted && !timedOut) return; // left the page
      setFailure(
        timedOut
          ? "The request timed out. Please try again."
          : error.name === "TypeError"
            ? "Couldn't reach the server. Check your connection and try again."
            : error.message || GENERIC_ERROR,
      );
      setStatus("failed");
    } finally {
      clearTimeout(timeout);
      sendingRef.current = false;
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  // the heading rises from its masks, the rest fades up; everything can be used
  // from the start (it is only see-through for a moment)
  useEffect(() => {
    const section = sectionRef.current;
    if (!section || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const ctx = gsap.context(() => {
      for (const side of section.querySelectorAll(".enquiry-side")) {
        const start = "top 80%";
        const lines = side.querySelectorAll(".enquiry-line > span");
        if (lines.length) {
          gsap.from(lines, {
            yPercent: 112,
            duration: 1.1,
            ease: "power3.out",
            stagger: 0.09,
            scrollTrigger: pacedReveal({ trigger: side, start }),
          });
        }
        gsap.from(side.querySelectorAll("[data-rise]"), {
          opacity: 0,
          y: 16,
          duration: 0.7,
          ease: "power3.out",
          stagger: 0.05,
          clearProps: "transform,opacity",
          scrollTrigger: pacedReveal({ trigger: side, start }),
        });
      }
    }, section);
    return () => ctx.revert();
  }, []);

  return (
    <section className="enquiry" id={ENQUIRY_ID} ref={sectionRef} aria-labelledby="enquiry-title">
      <form className="enquiry-form" ref={formRef} onSubmit={submit} noValidate aria-busy={sending || undefined}>
        <div className="enquiry-side enquiry-side--services">
          <p className="section-mark enquiry-section-mark no-select" data-rise>
            Enquiry
          </p>
          <h2 className="enquiry-title no-select" id="enquiry-title">
            <span className="enquiry-line">
              <span>What shall</span>
            </span>{" "}
            <span className="enquiry-line">
              <span>
                we <em>make</em>
              </span>
            </span>{" "}
            <span className="enquiry-line">
              <span>
                <em>together?</em>
              </span>
            </span>
          </h2>

          <div role="group" aria-labelledby="enquiry-services">
            <p className="enquiry-hint" id="enquiry-services" data-rise>
              Pick one service, or several
            </p>
            <ul className="enquiry-services">
              {SERVICE_NAMES.map((service) => (
                <li key={service} data-rise>
                  <button
                    type="button"
                    className="enquiry-service btn-glass no-select"
                    aria-pressed={values.services.includes(service)}
                    onClick={() => toggleService(service)}
                  >
                    <span>{service}</span>
                    <span className="enquiry-mark" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="enquiry-side enquiry-side--details">
          {status === "sent" ? (
            <div className="enquiry-done" ref={doneRef} tabIndex={-1} role="status">
              <p className="enquiry-done-title">
                Thank you, <em>{sentBy?.name}.</em>
              </p>
              <p className="enquiry-done-text">
                Your enquiry has been sent. We&apos;ll reply to {sentBy?.email} within 24 hours.
              </p>
              <button type="button" className="btn-glass no-select" onClick={() => setStatus("idle")}>
                <RollingText>Send another</RollingText>
              </button>
            </div>
          ) : (
            <>
              {FIELDS.map(({ name, label, rows, ...input }) => {
                const id = `enquiry-${name}`;
                const error = errors[name];
                const Control = rows ? "textarea" : "input";
                return (
                  <div className="enquiry-field" key={name} data-rise>
                    <label htmlFor={id}>{label}</label>
                    <Control
                      {...input}
                      rows={rows}
                      id={id}
                      name={name}
                      value={values[name]}
                      onChange={type}
                      onBlur={leave}
                      readOnly={sending}
                      required
                      aria-invalid={Boolean(error) || undefined}
                      aria-describedby={error ? `${id}-error` : undefined}
                    />
                    {error && (
                      <p className="enquiry-error" id={`${id}-error`}>
                        {error}
                      </p>
                    )}
                  </div>
                );
              })}

              <div className="enquiry-send" data-rise>
                {/* (aria-disabled, not disabled: keyboard focus stays on it) */}
                <button type="submit" className="enquiry-submit btn-glass no-select" aria-disabled={sending || undefined}>
                  <RollingText>{sending ? "Sending..." : "Send enquiry"}</RollingText>
                  <CornerDownRightIcon className="btn-arrow" />
                </button>
                <p className="enquiry-status" role="status" aria-live="polite">
                  {status === "failed" ? failure : ""}
                </p>
              </div>
            </>
          )}
        </div>
      </form>
    </section>
  );
}
