// The agency's services: the home page's Services section (components/Services.jsx)
// and the choices in the project enquiry (components/ProjectEnquiry.jsx), which the
// server checks against too (lib/contactForm.js).
export const SERVICES = [
  {
    title: "Digital Marketing",
    statement:
      "Strategic campaigns designed to build awareness, reach the right audience, and drive growth.",
    capabilities: [
      "Meta, Google & Snapchat Ads",
      "Brand Awareness Campaigns",
      "Campaign Insights & Performance Analytics",
      "Ad Campaign Setup & Management",
      "Retargeting Campaigns",
      "Static Creative Design",
    ],
    delivery: "15–20 Days",
  },
  {
    title: "Web Development",
    statement: "Creative digital experiences built from concept to launch.",
    capabilities: [
      "Creative Direction & Visual Concept",
      "UX/UI Design",
      "Custom Website Development",
      "Responsive Design",
      "Interactive Animations & Micro-interactions",
      "Product / Service Presentation",
      "Social Media & Third-party Integration",
      "Testing, Optimization & Deployment",
    ],
    delivery: "3–4 Weeks",
  },
  {
    title: "Video Creation",
    statement:
      "Visual storytelling created to communicate your brand with impact.",
    capabilities: [
      "Creative Concept & Direction",
      "Storyboard & Visual Planning",
      "Product-focused Videos",
      "Social Media Content",
      "Motion Graphics & Transitions",
      "Video Editing",
    ],
    delivery: "15–20 Days",
  },
  {
    title: "Logo Design",
    statement: "Distinctive identities designed around your brand's character.",
    capabilities: [
      "Brand & Business Research",
      "2–4 Initial Logo Concepts",
      "Creative Direction",
      "Logo Refinement",
      "Brand Identity Creation",
      "High-resolution Final Files",
    ],
    delivery: "2–4 Days",
  },
  {
    title: "Label Design",
    statement: "Packaging visuals designed to make your product stand out.",
    capabilities: [
      "Product & Market Research",
      "Creative Label Direction",
      "2 Premium Design Concepts",
      "Typography & Visual Hierarchy",
      "Product Mockup Presentation",
      "Design Refinement",
      "Print-ready Files",
    ],
    delivery: "3–5 Days",
  },
];

// every service that can be asked for: those, and the one with its own packages
// on the pricing page (data/pricing.js)
export const SERVICE_NAMES = [...SERVICES.map((service) => service.title), "Social Media Management"];
