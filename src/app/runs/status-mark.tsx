import type { RunStatus } from "@/lib/types";

const STYLE: Record<RunStatus, { mark: string; cls: string; text: string }> = {
  running: { mark: "◌", cls: "text-muted", text: "running" },
  completed: { mark: "●", cls: "text-ok", text: "completed" },
  "awaiting-approval": { mark: "◐", cls: "text-caution", text: "awaiting approval" },
  error: { mark: "■", cls: "text-danger", text: "error" },
};

export function StatusMark({ status }: { status: RunStatus }) {
  const s = STYLE[status];
  return <span className={`whitespace-nowrap ${s.cls}`}><span aria-hidden>{s.mark}</span> {s.text}</span>;
}
