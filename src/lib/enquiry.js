// Opens the site-wide service enquiry drawer (components/enquiry/
// EnquiryDrawer.jsx, mounted once in the root layout) from anywhere on the
// client - every CTA opens that one form, never a copy of it.
//
//   openEnquiry()                                  - no service chosen
//   openEnquiry({ service: "Web Development" })    - that service pre-selected
//   openEnquiry({ opener: buttonElement })         - focus returns there on close

export const ENQUIRY_OPEN_EVENT = "enquiry:open";

export function openEnquiry({ service, opener } = {}) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(ENQUIRY_OPEN_EVENT, { detail: { service, opener } }));
}
