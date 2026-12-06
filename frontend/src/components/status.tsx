/** Loading, error and empty states shared by every page. */

import type { ReactNode } from "react";
import { describeError } from "../lib/describeError.ts";

export function Loading({ what }: { what: string }) {
  return (
    <p className="state" role="status">
      Loading {what}…
    </p>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="state state-empty">
      <p className="state-title">{title}</p>
      {children}
    </div>
  );
}

export function ErrorPanel({
  what,
  error,
  onRetry,
}: {
  what: string;
  error: unknown;
  onRetry?: () => void;
}) {
  const { title, detail } = describeError(error);
  return (
    <div className="state state-error" role="alert">
      <p className="state-title">
        Could not load {what}. {title}
      </p>
      {detail && <p>{detail}</p>}
      {onRetry && (
        <button type="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}
