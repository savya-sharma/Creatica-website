import {
  toEnquiryPayload,
  validateEnquiry,
  describeEnquiryErrors,
} from "@/lib/enquiryForm";
import { escapeHtml, getMailConfig, sendMail } from "@/lib/mail";

// Service enquiry drawer -> POST /api/enquiry -> Resend -> CONTACT_TO_EMAIL
//
// The same delivery as the contact form (app/api/contact/route.js): the
// same Resend account, sender and company inbox, from the same server-only
// environment variables (see lib/mail.js). Nothing secret reaches the
// browser.

const SENDER_NAME = "Creatica Crown Enquiries";
const LOG_TAG = "service enquiry";
const TIME_ZONE = "Asia/Kolkata";
const isDev = process.env.NODE_ENV !== "production";

// e.g. "20 Dec 2026, 4:05 pm IST"
function formatSubmittedAt(date) {
  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
  return `${formatted} IST`;
}

function buildEmail({ service, name, email, phone, message }, submittedAt) {
  const rows = [
    ["Service", service],
    ["Full name", name],
    ["Email", email],
    ["Mobile", phone],
    ["Submitted", submittedAt],
  ];

  const text = [
    "New service enquiry - creaticacrown.com",
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    "Message:",
    message,
    "",
    "Reply to this email to answer the sender directly.",
  ].join("\n");

  const valueHtml = (label, value) => {
    const safe = escapeHtml(value);
    if (label === "Email") return `<a href="mailto:${safe}" style="color:#072f33;">${safe}</a>`;
    if (label === "Mobile") {
      const dial = value.replace(/[^\d+]/g, "");
      return `<a href="tel:${escapeHtml(dial)}" style="color:#072f33;">${safe}</a>`;
    }
    return safe;
  };

  const rowHtml = rows
    .map(
      ([label, value]) => `
        <tr>
          <td style="padding:10px 16px 10px 0;color:#586a6b;font-size:13px;text-transform:uppercase;letter-spacing:0.04em;white-space:nowrap;vertical-align:top;">${label}</td>
          <td style="padding:10px 0;color:#072f33;font-size:15px;">${valueHtml(label, value)}</td>
        </tr>`
    )
    .join("");

  // same layout and palette as the contact form's email, so the two read
  // as one family in the inbox
  const html = `
    <div style="background:#cecfc9;padding:32px 16px;font-family:Arial,Helvetica,sans-serif;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:6px;">
        <tr>
          <td style="padding:28px 32px 8px;">
            <p style="margin:0;color:#586a6b;font-size:12px;text-transform:uppercase;letter-spacing:0.08em;">creaticacrown.com</p>
            <h1 style="margin:8px 0 0;color:#072f33;font-size:22px;font-weight:600;">New service enquiry</h1>
            <p style="margin:10px 0 0;"><span style="display:inline-block;padding:4px 12px;border-radius:999px;background:#99a395;color:#ffffff;font-size:13px;">${escapeHtml(service)}</span></p>
          </td>
        </tr>
        <tr>
          <td style="padding:16px 32px;">
            <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-top:1px solid #e3e4df;">${rowHtml}
            </table>
          </td>
        </tr>
        <tr>
          <td style="padding:0 32px 28px;">
            <p style="margin:0 0 8px;color:#586a6b;font-size:13px;text-transform:uppercase;letter-spacing:0.04em;">Message</p>
            <p style="margin:0;color:#072f33;font-size:15px;line-height:1.6;">${escapeHtml(message).replace(/\n/g, "<br />")}</p>
          </td>
        </tr>
        <tr>
          <td style="padding:16px 32px;border-top:1px solid #e3e4df;color:#586a6b;font-size:12px;">
            Reply to this email to answer ${escapeHtml(name)} directly.
          </td>
        </tr>
      </table>
    </div>`;

  return { text, html };
}

// collapsed so a value can't carry line breaks into the subject
const oneLine = (value) => value.replace(/\s+/g, " ");

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }
  const raw = body && typeof body === "object" ? body : {};

  // spam trap: a field people never see (hidden in the drawer) - a bot
  // that fills it is told "sent" and nothing is mailed
  if (typeof raw.website === "string" && raw.website.trim()) {
    console.warn(`[${LOG_TAG}] honeypot filled - dropped`);
    return Response.json({ success: true });
  }

  // same rules as the drawer (lib/enquiryForm.js) - the client check is for
  // the visitor's benefit, this is the one that can be trusted
  const payload = toEnquiryPayload(raw);
  const errors = validateEnquiry(payload);
  const invalidFields = Object.keys(errors);
  if (invalidFields.length) {
    return Response.json(
      { error: describeEnquiryErrors(errors), fields: invalidFields },
      { status: 400 }
    );
  }

  const config = getMailConfig(SENDER_NAME, LOG_TAG);
  if (!config) {
    return Response.json(
      { error: "Enquiries are temporarily unavailable. Please email us directly." },
      { status: 500 }
    );
  }

  const { text, html } = buildEmail(payload, formatSubmittedAt(new Date()));
  const { id, error } = await sendMail(config, {
    // replying in the inbox goes straight to the person who wrote in
    replyTo: payload.email,
    // service and name in the subject, so separate enquiries don't thread
    // together in the inbox
    subject: `New Service Enquiry — Creatica Crown · ${oneLine(payload.service)} · ${oneLine(payload.name)}`,
    text,
    html,
  });

  if (error) {
    // full detail always goes to the server log; only surfaced to the
    // client in development so the real cause is visible while building
    console.error(`[${LOG_TAG}] send failed:`, JSON.stringify(error, null, 2));
    return Response.json(
      {
        error: isDev
          ? `Something went wrong while sending your enquiry. (${error.name}: ${error.message})`
          : "Something went wrong while sending your enquiry. Please try again.",
      },
      { status: 502 }
    );
  }

  console.log(`[${LOG_TAG}] sent, Resend id:`, id);
  return Response.json({ success: true });
}
