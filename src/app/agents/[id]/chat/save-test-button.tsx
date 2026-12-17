"use client";
import { useActionState } from "react";
import { saveTestCaseAction } from "@/app/actions";

/** Saves the current conversation as a replayable test, then opens it. */
export function SaveTestButton({ conversationId }: { conversationId: string }) {
  const [state, action, pending] = useActionState(saveTestCaseAction.bind(null, conversationId), null);
  return (
    <form action={action} className="flex items-center gap-2">
      <button className="btn" disabled={pending} title="Keep this chat as a test you can replay on another model or skill version">
        {pending ? "Saving…" : "Save as test"}
      </button>
      {state && !state.ok && <span role="alert" className="text-[12px] text-danger">{state.error}</span>}
    </form>
  );
}
