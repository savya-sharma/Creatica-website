import NotesHero from "@/components/NotesHero";
import Manifesto from "@/components/Manifesto";
import Brands from "@/components/Brands";
import PackagingWave from "@/components/PackagingWave";
import ProjectEnquiry from "@/components/ProjectEnquiry";
import Services from "@/components/Services";
import Work from "@/components/Work";
import Testimonial from "@/components/Testimonial";

export default function Home() {
  return (
    <>
      {/* The hero (its notes and headline), Services, then the brands on
          their monitor, the packaging, an enquiry, and the footer. The
          sections share the site's one mouse fluid (SiteFluid, layout.js);
          the hero's own canvas still warps its headline and notes. */}
      <div className="home-fluid-zone">
        <NotesHero fluidInk={false} />
        <Services />
        <Manifesto />
        <PackagingWave />
        <ProjectEnquiry />
      </div>
    </>
  );
}
