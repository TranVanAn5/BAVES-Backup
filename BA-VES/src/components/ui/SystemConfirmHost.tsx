import { useEffect, useState } from "react";
import { NoticeDialog } from "./NoticeDialog";
import {
  resolveSystemConfirm,
  subscribeSystemConfirm,
  type SystemConfirmPayload,
} from "../../utils/systemConfirm";

/** Mount một lần ở App — nhận confirm từ `systemConfirm(...)`. */
export function SystemConfirmHost() {
  const [current, setCurrent] = useState<SystemConfirmPayload | null>(null);

  useEffect(() => subscribeSystemConfirm(setCurrent), []);

  if (!current) return null;

  return (
    <NoticeDialog
      key={current.id}
      title={current.title}
      description={current.description}
      tone={current.tone}
      primaryLabel={current.confirmLabel}
      secondaryLabel={current.cancelLabel}
      onPrimary={() => resolveSystemConfirm(true)}
      onSecondary={() => resolveSystemConfirm(false)}
      onClose={() => resolveSystemConfirm(false)}
    />
  );
}
