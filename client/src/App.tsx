import { useEffect } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import { Atmosphere } from "./design/Atmosphere.tsx";
import { SiteHeader } from "./design/SiteHeader.tsx";
import { WakeBanner } from "./design/WakeBanner.tsx";
import { HorrorProvider } from "./horror/HorrorProvider.tsx";
import { Architect } from "./pages/Architect.tsx";
import { Control } from "./pages/Control.tsx";
import { Lab } from "./pages/Lab.tsx";
import { Landing } from "./pages/Landing.tsx";
import { NotFound } from "./pages/NotFound.tsx";
import { StateScreen } from "./design/StateScreen.tsx";
import { LiveControlRoom } from "./live/LiveControlRoom.tsx";
import { VesselScreen } from "./live/VesselScreen.tsx";
import { VirtualDemo } from "./live/VirtualDemo.tsx";

export function App() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <HorrorProvider>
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
          <Route path="/join/:sessionId" element={<VesselScreen />} />
          <Route path="/join" element={<StateScreen kind="denied" title="This invitation is incomplete" text="Scan the QR code on the host's screen, or open the full invitation link." />} />
          <Route path="/host/:sessionId" element={<LiveControlRoom />} />
          <Route path="/demo" element={<VirtualDemo />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
    </HorrorProvider>
  );
}
