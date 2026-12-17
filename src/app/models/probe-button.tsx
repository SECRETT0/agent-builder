"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { runProbeAction } from "@/app/actions";

export function ProbeButton({ provider, modelId, disabled }: { provider: string; modelId: string; disabled?: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  return (
    <div className="flex flex-col items-start gap-1 lg:items-end">
      <button
        type="button"
        className="btn"
        disabled={pending || disabled}
        onClick={() => start(async () => {
          setError(null);
          const r = await runProbeAction(provider, modelId);
          if (!r.ok) setError(r.error);
          router.refresh();
        })}
      >
        {pending ? "Probing…" : "Run probe"}
      </button>
      {error && <p role="alert" className="max-w-xs text-[12px] text-danger">{error}</p>}
    </div>
  );
}
