"use client";

import { useEffect, useRef, useState } from "react";
import { createFluidSphere } from "./fluidSphere";
import "./chat-panel.css";

// The content of the open chat layer (ChatbotOrb.jsx mounts it ahead of time,
// hidden, so opening never waits for it): the large liquid-glass sphere on the
// right, and on the left a short intro above the
// "Ask anything..." bar (attach, text, microphone, send).
//
// Interface only for now: the field takes text and the buttons are real
// buttons, but nothing is sent anywhere yet, no file is attached and the
// microphone does not record - the conversation itself comes in a later
// phase.
//
// It is visible from the moment the orb is clicked: ChatbotOrb reveals it with
// the layer's growing disc, so it appears with the layer and goes back into
// the orb with it. `sphereRef` is the main sphere's box, which the
// environment reads to light the space behind it. `apiRef` receives the
// sphere itself (createFluidSphere), which ChatbotOrb warms, starts and stops.

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function AskBar({ inputRef }) {
  const [question, setQuestion] = useState("");
  const canSend = question.trim().length > 0;

  return (
    <form
      className="chat-panel__ask"
      data-reveal
      onSubmit={(e) => {
        // nothing to send to yet
        e.preventDefault();
      }}
    >
      <button type="button" className="chat-panel__tool" aria-label="Attach a file">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
          <path
            d="M20 11.5l-7.8 7.8a5 5 0 0 1-7.1-7.1l8.1-8.1a3.4 3.4 0 0 1 4.8 4.8l-8.1 8.1a1.7 1.7 0 0 1-2.4-2.4l7.4-7.4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <input
        ref={inputRef}
        className="chat-panel__input"
        type="text"
        name="question"
        placeholder="Ask anything..."
        aria-label="Ask anything"
        autoComplete="off"
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
      />
      <button type="button" className="chat-panel__tool" aria-label="Ask with your voice">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
          <rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path
            d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      </button>
      <button type="submit" className="chat-panel__send" aria-label="Send" disabled={!canSend}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
          <path
            d="M5 12h14M13 6l6 6-6 6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </form>
  );
}

export default function ChatPanel({ inputRef, sphereRef, apiRef, session }) {
  // the sphere, and the pointer it leans towards
  useEffect(() => {
    const host = sphereRef.current;
    if (!host) return undefined;
    const sphere = createFluidSphere(host, { preset: "MAIN", reducedMotion: prefersReducedMotion() });
    if (!sphere) return undefined;
    apiRef.current = sphere;
    const onPointerMove = (e) => {
      sphere.setPointer((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2);
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      apiRef.current = null;
      sphere.dispose();
    };
  }, [sphereRef, apiRef]);

  return (
    <div className="chat-panel">
      <div ref={sphereRef} className="chat-panel__sphere chat-panel__sphere--main" aria-hidden="true" />

      <div className="chat-panel__left">
        <div className="chat-panel__intro" data-reveal>
          <p className="chat-panel__eyebrow">Creatica AI</p>
          <h2 className="chat-panel__title">
            What shall we <em>create</em> together?
          </h2>
        </div>

        {/* a new session (each open) starts with an empty field */}
        <AskBar key={session} inputRef={inputRef} />
      </div>
    </div>
  );
}
