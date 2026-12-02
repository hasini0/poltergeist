import { useEffect } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import { Atmosphere } from "./design/Atmosphere.tsx";
import { SiteHeader } from "./design/SiteHeader.tsx";
import { WakeBanner } from "./design/WakeBanner.tsx";
import { Architect } from "./pages/Architect.tsx";
import { Control } from "./pages/Control.tsx";
import { Join } from "./pages/Join.tsx";
import { Lab } from "./pages/Lab.tsx";
import { Landing } from "./pages/Landing.tsx";
import { NotFound } from "./pages/NotFound.tsx";

export function App() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Atmosphere />
      <SiteHeader />
      <WakeBanner />
      <main id="main">
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/architect" element={<Architect />} />
          <Route path="/control" element={<Control />} />
          <Route path="/lab" element={<Lab />} />
          <Route path="/join" element={<Join />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
    </>
  );
}
