import "./ring-carousel.css";
import WorkRingCarousel from "@/components/WorkRingCarousel";
import WorkTunnelGallery from "@/components/WorkTunnelGallery";
import { WORK_VIEW } from "@/data/workView";

// The tunnel gallery, or the earlier ring carousel (kept whole) - chosen in
// data/workView.js. Only the one rendered is sent to the browser.
export default function WorkPage() {
  return WORK_VIEW === "ring" ? <WorkRingCarousel /> : <WorkTunnelGallery />;
}
