"use client";

import RollingText from "@/components/RollingText";
import { openEnquiry } from "@/lib/enquiry";

// A CTA that opens the site-wide service enquiry drawer. Styled by the
// className it is given (each placement reuses that area's own button
// look, e.g. "site-footer-button btn-glass"); `service` pre-selects a
// service in the form.
export default function EnquiryButton({ children, service, className = "", arrow = true, ...rest }) {
  return (
    <button
      type="button"
      className={className}
      aria-haspopup="dialog"
      onClick={(event) => openEnquiry({ service, opener: event.currentTarget })}
      {...rest}
    >
      <RollingText>{children}</RollingText>
      {arrow && (
        <>
          {" "}
          <span aria-hidden="true">&rarr;</span>
        </>
      )}
    </button>
  );
}
