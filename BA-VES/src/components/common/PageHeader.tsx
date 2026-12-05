import type { ReactNode } from "react";
import { Badge as AstryxBadge } from "@astryxdesign/core/Badge";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="reveal-up mb-1 flex flex-col justify-between gap-3 md:flex-row md:items-end">
      <div className="min-w-0">
        {eyebrow ? (
          <div className="mb-1.5">
            <AstryxBadge variant="neutral" label={eyebrow} />
          </div>
        ) : null}
        <h1 className="font-display text-lg font-extrabold tracking-tight text-navy sm:text-xl leading-tight">
          {title}
        </h1>
        {description ? (
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
