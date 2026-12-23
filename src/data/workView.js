// Which experience the Work page (/work) shows:
//   "tunnel" the 3D tunnel gallery (components/WorkTunnelGallery.jsx)
//   "ring"   the earlier dark 3D ring carousel (components/WorkRingCarousel.jsx),
//            kept whole and restored by switching this back
// The navbar takes its light colours over the ring's black backdrop, and on
// the tunnel where its dark green ceiling is behind the navbar: the top of a
// portrait screen (on a landscape one the navbar sits over the light walls).
export const WORK_VIEW = "tunnel";

/** A media query for when /work wants the light navbar, or null for never. */
export const WORK_PAGE_DARK_QUERY = WORK_VIEW === "ring" ? "all" : "(orientation: portrait)";
