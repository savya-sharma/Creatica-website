// Single source of truth for the service enquiry form (the home page Service Enquiry
// section, components/enquiry/ServiceEnquiry.jsx): the services it offers, the payload
// sent to POST /api/enquiry, and how a submission is validated. Imported by
// both the form and the API route (app/api/enquiry/route.js), so client
// and server always agree - the same pattern as lib/contactForm.js.

// The services the site offers: the home page's services section
// (components/Services.jsx) plus the pricing pages' service
// (data/pricing.js). Keep in step when a service is added or retired - a
// CTA passing a name that is not listed here simply leaves the choice open.
export const ENQUIRY_SERVICES = [
  "Digital Marketing",
  "Web Development",
  "Social Media Management",
  "Video Creation",
  "Logo Design",
  "Label Design",
  "Not sure yet / something else",
];

export const EMPTY_ENQUIRY = {
  service: "",
  name: "",
  email: "",
  phone: "",
  message: "",
};

// in the order the fields appear on the form
export const ENQUIRY_FIELD_ORDER = Object.keys(EMPTY_ENQUIRY);

const FIELD_LABELS = {
  service: "a service",
  name: "your name",
  email: "your email",
  phone: "your mobile number",
  message: "a short message",
};

// generous caps - only there to reject junk/abuse, never a real enquiry
export const ENQUIRY_MAX_LENGTH = { name: 120, email: 254, phone: 24, message: 1500 };

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// digits with the usual separators, an optional leading +; 7-15 digits
// (E.164's maximum), so local and international numbers both pass
const PHONE_CHARS = /^\+?[\d\s\-().]+$/;
export function isValidPhone(value) {
  if (!PHONE_CHARS.test(value)) return false;
  const digits = value.replace(/\D/g, "").length;
  return digits >= 7 && digits <= 15;
}

const asTrimmedString = (value) => (typeof value === "string" ? value.trim() : "");

// The clean submission payload: only the known keys, all trimmed strings.
export function toEnquiryPayload(raw = {}) {
  return {
    service: asTrimmedString(raw.service),
    name: asTrimmedString(raw.name),
    email: asTrimmedString(raw.email),
    phone: asTrimmedString(raw.phone),
    message: asTrimmedString(raw.message),
  };
}

// { field: "required" | "invalid" | "too long" } for every invalid field;
// an empty object means the payload is valid.
export function validateEnquiry(payload) {
  const errors = {};

  if (!ENQUIRY_SERVICES.includes(payload.service)) errors.service = "required";

  if (!payload.name) errors.name = "required";
  else if (payload.name.length > ENQUIRY_MAX_LENGTH.name) errors.name = "too long";

  if (!payload.email) errors.email = "required";
  else if (payload.email.length > ENQUIRY_MAX_LENGTH.email || !EMAIL_PATTERN.test(payload.email)) {
    errors.email = "invalid";
  }

  if (!payload.phone) errors.phone = "required";
  else if (payload.phone.length > ENQUIRY_MAX_LENGTH.phone || !isValidPhone(payload.phone)) {
    errors.phone = "invalid";
  }

  if (!payload.message) errors.message = "required";
  else if (payload.message.length > ENQUIRY_MAX_LENGTH.message) errors.message = "too long";

  return errors;
}

// One sentence for the form's error line, in field order, e.g.
// "Please add a service and a valid mobile number."
export function describeEnquiryErrors(errors) {
  const parts = ENQUIRY_FIELD_ORDER.filter((field) => errors[field]).map((field) => {
    if (errors[field] === "invalid") return field === "phone" ? "a valid mobile number" : "a valid email";
    if (errors[field] === "too long") return field === "name" ? "a shorter name" : "a shorter message";
    return FIELD_LABELS[field];
  });
  if (!parts.length) return "";
  const list =
    parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  return `Please add ${list}.`;
}
