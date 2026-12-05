import type { SprintBoardDto } from "../services/simulationService";

export type AiGradeReadiness = {
  ready: boolean;
  allSprintsFinalized: boolean;
  allRequiredDocsSubmitted: boolean;
  finalizedSprints: number;
  totalSprints: number;
  missingDocCodes: string[];
  /** Human-readable block reason, or null when ready. */
  reason: string | null;
};

function normalizeStatus(status: string | null | undefined) {
  return (status || "").trim().toLowerCase();
}

/** AI BABOK grading is allowed only when every sprint is finalized and no required docs are missing. */
export function getAiGradeReadiness(board: SprintBoardDto | null | undefined): AiGradeReadiness {
  if (!board) {
    return {
      ready: false,
      allSprintsFinalized: false,
      allRequiredDocsSubmitted: false,
      finalizedSprints: 0,
      totalSprints: 0,
      missingDocCodes: [],
      reason: "Chưa tải được tiến độ sprint / hồ sơ. Mở lại phiên rồi thử lại.",
    };
  }

  const sprints = board.sprints ?? [];
  const totalSprints = board.totalSprints || sprints.length;
  const finalizedSprints = sprints.filter((s) => normalizeStatus(s.status) === "finalized").length;
  const allSprintsFinalized =
    board.projectFinalized === true || (totalSprints > 0 && finalizedSprints >= totalSprints);

  const missingDocCodes = [
    ...new Set(
      sprints.flatMap((s) =>
        (s.missingTemplateCodes ?? [])
          .map((code) => code.trim().toUpperCase())
          .filter(Boolean)
      )
    ),
  ].sort();
  const allRequiredDocsSubmitted = missingDocCodes.length === 0;

  if (!allSprintsFinalized) {
    return {
      ready: false,
      allSprintsFinalized,
      allRequiredDocsSubmitted,
      finalizedSprints,
      totalSprints,
      missingDocCodes,
      reason: `Cần hoàn thành tất cả sprint trước khi AI chấm điểm (${finalizedSprints}/${totalSprints || "?"} đã chốt Review Sprint).`,
    };
  }

  if (!allRequiredDocsSubmitted) {
    return {
      ready: false,
      allSprintsFinalized,
      allRequiredDocsSubmitted,
      finalizedSprints,
      totalSprints,
      missingDocCodes,
      reason: `Cần nộp đủ docs bắt buộc trước khi AI chấm điểm (thiếu: ${missingDocCodes.join(", ")}).`,
    };
  }

  return {
    ready: true,
    allSprintsFinalized: true,
    allRequiredDocsSubmitted: true,
    finalizedSprints,
    totalSprints,
    missingDocCodes: [],
    reason: null,
  };
}
