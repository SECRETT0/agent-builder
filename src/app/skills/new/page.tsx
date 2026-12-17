"use client";
import { useActionState } from "react";
import { createSkillAction, type ActionResult } from "@/app/actions";
import { PageHeader } from "@/components/page-header";

export default function NewSkillPage() {
  const [state, action, pending] = useActionState<ActionResult, FormData>(createSkillAction, { ok: true });
  return (
    <>
      <PageHeader title="New skill" intro="Creates skills/<name>/SKILL.md. Add extra files (templates, references) to that folder on disk." />
      <form action={action} className="max-w-3xl space-y-4">
        <label className="block">
          <span className="label">Name</span>
          <input name="name" className="field mt-1 font-mono" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={64} placeholder="triage-bug-report" aria-describedby="name-hint" />
          <span id="name-hint" className="mt-1 block text-[13px] text-muted">Lowercase letters, digits and hyphens. Also the folder name.</span>
        </label>
        <label className="block">
          <span className="label">Description</span>
          <input name="description" className="field mt-1" required placeholder="When to use this skill. This line is all the agent sees until it loads the skill." />
        </label>
        <label className="block">
          <span className="label">Instructions (markdown)</span>
          <textarea name="instructions" className="field mt-1 min-h-72" placeholder={"# Steps\n1. …"} />
        </label>
        {!state.ok && <p role="alert" className="rounded border border-danger bg-danger-soft p-2 text-danger">{state.error}</p>}
        <button className="btn btn-primary" disabled={pending}>{pending ? "Creating…" : "Create skill"}</button>
      </form>
    </>
  );
}
