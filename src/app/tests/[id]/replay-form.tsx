"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { replayTestCaseAction } from "@/app/actions";

export function ReplayForm({ testCaseId, choices, defaultModel }: {
  testCaseId: string;
  choices: { provider: string; label: string; modelId: string; ready: boolean }[];
  defaultModel: string;
}) {
  const [model, setModel] = useState(defaultModel);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const groups = Array.from(new Set(choices.map((c) => c.label)));
  const known = choices.some((c) => `${c.provider}:${c.modelId}` === model);
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await replayTestCaseAction(testCaseId, model);
          if (!r.ok) setError(r.error);
          router.refresh();
        });
      }}
    >
      <label className="text-[13px]">
        <span className="label block mb-1">Model</span>
        <select className="field font-mono" value={model} onChange={(e) => setModel(e.target.value)}>
          {!known && <option value={model}>{model}</option>}
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {choices.filter((c) => c.label === g).map((c) => (
                <option key={`${c.provider}:${c.modelId}`} value={`${c.provider}:${c.modelId}`} disabled={!c.ready}>
                  {c.modelId}{c.ready ? "" : " (no key)"}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <button className="btn btn-primary" disabled={pending}>{pending ? "Replaying…" : "Replay"}</button>
      {pending && <span className="text-[13px] text-muted">Running every turn again. Writes are not executed.</span>}
      {error && <p role="alert" className="w-full text-[13px] text-danger">{error}</p>}
    </form>
  );
}
