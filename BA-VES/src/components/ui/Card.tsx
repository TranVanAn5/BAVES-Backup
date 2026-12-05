import type { CSSProperties, ReactNode } from "react";
import { classNames } from "../../utils/format";

export function Card({
  children,
  className,
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <section
      style={style}
      className={classNames(
        "app-card learner-surface rounded-xl border border-slate/12 bg-white/92 shadow-[0_10px_32px_rgba(25,58,86,.06),0_1px_2px_rgba(25,58,86,.05)] backdrop-blur-sm sm:rounded-2xl",
        className
      )}
    >
      {children}
    </section>
  );
}
