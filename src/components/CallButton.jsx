import { PHONE_DISPLAY, PHONE_TEL } from "@/data/phone";
import "./call-button.css";

// The studio's number, set vertically in a capsule at the right edge of every
// page (layout.js). A plain link: it calls on a phone.
export default function CallButton() {
  return (
    <a className="call-button btn-glass" href={`tel:${PHONE_TEL}`} aria-label={`Call us on ${PHONE_DISPLAY}`}>
      <span>{PHONE_DISPLAY}</span>
    </a>
  );
}
