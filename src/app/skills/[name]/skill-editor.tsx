"use client";
import { useActionState } from "react";
import { updateSkillAction, type ActionResult } from "@/app/actions";

export function SkillEditor({ folder, initial }: { folder: string; initial: string }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(updateSkillAction, null);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="folder" value={folder} />
      <label className="block">
        <span className="label">SKILL.md</span>
        <textarea name="raw" defaultValue={initial} className="field mt-1 min-h-[60vh]" spellCheck={false} />
      </label>
      <div className="flex items-center gap-3">
        <button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save SKILL.md"}</button>
        {state?.ok && <span role="status" className="text-ok">Saved.</span>}
        {state && !state.ok && <span role="alert" className="text-danger">{state.error}</span>}
      </div>
    </form>
  );
}
