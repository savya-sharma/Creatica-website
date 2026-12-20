// Server-only: the site's email delivery, for the service enquiry route
// (app/api/enquiry/route.js). It is the SAME delivery the contact form uses
// (app/api/contact/route.js) - one Resend account, one sender, one inbox -
// read from the same environment variables with the same checks; nothing
// here is a second mail setup. Never import this from a client component:
// the API key must stay on the server.
//
//   RESEND_API_KEY      Resend API key
//   CONTACT_FROM_EMAIL  sender, an address on the domain verified in Resend
//   CONTACT_TO_EMAIL    where enquiries are delivered (the company inbox)

import { Resend } from "resend";
import { EMAIL_PATTERN } from "@/lib/contactForm";

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Reads and checks the mail configuration per request; returns null (and
// logs which variable is wrong, tagged with `logTag`) instead of sending
// with a broken setup.
export function getMailConfig(senderName, logTag) {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.CONTACT_FROM_EMAIL?.trim();
  const to = process.env.CONTACT_TO_EMAIL?.trim();

  const problems = [];
  if (!apiKey) problems.push("RESEND_API_KEY is not set");
  if (!from || !EMAIL_PATTERN.test(from)) problems.push("CONTACT_FROM_EMAIL is missing or invalid");
  if (!to || !EMAIL_PATTERN.test(to)) problems.push("CONTACT_TO_EMAIL is missing or invalid");
  if (problems.length) {
    console.error(`[${logTag}] mail is not configured: ${problems.join("; ")}`);
    return null;
  }
  return { apiKey, from: `${senderName} <${from}>`, to };
}

// Sends one message; resolves to { id } or { error } (an Error-like object
// with name and message), never throws.
export async function sendMail(config, { replyTo, subject, text, html }) {
  try {
    const resend = new Resend(config.apiKey);
    const { data, error } = await resend.emails.send({
      from: config.from,
      to: config.to,
      replyTo,
      subject,
      text,
      html,
    });
    if (error) return { error };
    return { id: data?.id };
  } catch (err) {
    return { error: { name: err?.name ?? "Error", message: err?.message ?? String(err) } };
  }
}
