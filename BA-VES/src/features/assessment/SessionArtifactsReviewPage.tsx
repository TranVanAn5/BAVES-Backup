import { useEffect } from "react";
import { useApp } from "../../contexts/AppContext";
import type { RouteKey } from "../../types/models";

/**
 * Deep-link cũ #/session-artifacts-review → chuyển vào simulation-review tab Artifacts
 * (cùng phạm vi trang xem mô phỏng từ lịch sử).
 */
export function SessionArtifactsReviewPage({ navigate }: { navigate: (route: RouteKey) => void }) {
  const { setHistoryReviewPanel, setWorkspaceReturnRoute } = useApp();

  useEffect(() => {
    setWorkspaceReturnRoute("simulation-history");
    setHistoryReviewPanel("artifacts");
    navigate("simulation-review");
  }, [navigate, setHistoryReviewPanel, setWorkspaceReturnRoute]);

  return null;
}
