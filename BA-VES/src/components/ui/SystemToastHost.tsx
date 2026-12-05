import { useEffect, useState } from "react";
import { AppToast } from "./AppToast";
import {
  dismissSystemToast,
  subscribeSystemToast,
  type SystemToastPayload,
} from "../../utils/systemToast";

/** Mount một lần ở App — nhận toast từ `toast.*` / `systemAlert`. */
export function SystemToastHost() {
  const [current, setCurrent] = useState<SystemToastPayload | null>(null);

  useEffect(() => subscribeSystemToast(setCurrent), []);

  if (!current) return null;

  return (
    <AppToast
      key={current.id}
      message={current.message}
      tone={current.tone}
      actionLabel={current.actionLabel}
      onAction={
        current.onAction
          ? () => {
              current.onAction?.();
              dismissSystemToast();
            }
          : undefined
      }
      onClose={dismissSystemToast}
    />
  );
}
