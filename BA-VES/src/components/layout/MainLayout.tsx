import { useState, type ReactNode } from "react";
import type { RouteKey } from "../../types/models";
import { Header } from "./Header";
import { Sidebar } from "./Sidebar";
import { ScenarioWorkflowBar } from "./ScenarioWorkflowBar";
import { ExpertChatFab } from "./ExpertChatFab";
import { InstructorChatFab } from "./InstructorChatFab";
import { useApp } from "../../contexts/AppContext";

export function MainLayout({
  route,
  navigate,
  children,
}: {
  route: RouteKey;
  navigate: (route: RouteKey) => void;
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { role } = useApp();

  const isScenarioRoute =
    role === "learner" &&
    [
      "scenario-detail",
      "planning",
      "simulation",
      "simulation-review",
      "session-artifacts-review",
      "analysis",
      "artifacts",
      "docs",
      "assessment",
    ].includes(route);

  const fillViewport = route === "expert";
  const isLearnerShell = role === "learner";

  return (
    <div
      className={`h-[100dvh] overflow-hidden ${
        isLearnerShell ? "learner-shell-bg" : "bg-[#f2f6fa]"
      } text-navy font-sans selection:bg-brass/25 selection:text-navy`}
    >
      <Sidebar
        active={route}
        navigate={navigate}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
      />
      <div className="flex h-full min-h-0 flex-col overflow-hidden lg:pl-64">
        <Header
          onMenu={() => setMenuOpen(true)}
          navigate={navigate}
          hidePracticeTitle={route === "simulation-review"}
        />
        {isScenarioRoute && route !== "simulation-review" && (
          <ScenarioWorkflowBar currentRoute={route} navigate={navigate} />
        )}
        <main
          id="app-main-scroll"
          className={`flex w-full min-h-0 flex-1 flex-col px-[1cm] ${
            fillViewport ? "overflow-hidden pt-2 pb-[1cm]" : "overflow-y-auto overscroll-contain py-2 sm:py-3"
          }`}
        >
          {children}
        </main>
      </div>
      <ExpertChatFab navigate={navigate} />
      <InstructorChatFab />
    </div>
  );
}
