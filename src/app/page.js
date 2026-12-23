import Hero from "@/components/Hero";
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
      {/* The intro's flash (Hero.jsx) opens straight onto Services; then the
          brands on their monitor, the packaging, an enquiry, and the footer. */}
      <div className="home-fluid-zone">
        <Hero>
          <Services />
        </Hero>
        <Manifesto />
        <PackagingWave />
        <ProjectEnquiry />
      </div>
    </>
  );
}
