"use client";

import "./enquiry.css";
import Link from "next/link";
import RollingText from "@/components/RollingText";
import {
  ENQUIRY_HREF,
  ENQUIRY_SECTION_ID,
  requestEnquiry,
  scrollToEnquiry,
  selectEnquiryService,
} from "@/lib/enquiry";

// A CTA that takes the visitor to the home page's Service Enquiry section
// (lib/enquiry.js). A real link to /#service-enquiry, so it works from any
// page (through the page transition) and without JavaScript; on the home
// page itself it smooth-scrolls instead. Styled by the className it is
// given (each placement reuses that area's own button look); `service`
// pre-selects a service in the form.
export default function EnquiryButton({ children, service, className = "", arrow = true, ...rest }) {
  function handleClick(event) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    // Enter on a focused link fires a click with detail 0: only then does
    // focus follow into the form (a mouse/touch click leaves it alone)
    const focus = event.detail === 0;
    if (document.getElementById(ENQUIRY_SECTION_ID)) {
      // already on the page with the form
      event.preventDefault();
      selectEnquiryService(service);
      scrollToEnquiry({ focus });
    } else {
      // let the link navigate home; the section finishes the job on mount
      requestEnquiry({ service, focus });
    }
  }

  return (
    <Link href={ENQUIRY_HREF} className={className} onClick={handleClick} scroll={false} {...rest}>
      <RollingText>{children}</RollingText>
      {arrow && (
        <>
          {" "}
          <span aria-hidden="true">&rarr;</span>
        </>
      )}
    </Link>
  );
}
