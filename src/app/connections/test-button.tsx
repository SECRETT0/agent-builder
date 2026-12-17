"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { testConnectionAction } from "@/app/actions";

export function TestButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const router = useRouter();
  return (
    <span className="flex items-center gap-2">
      <button
        type="button"
        className="btn btn-primary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setMsg(null);
            const res = await testConnectionAction(id);
            setMsg(res.ok ? `${res.data!.tools.length} tools found` : "Failed, see below");
            router.refresh();
          })
        }
      >
        {pending ? "Testing…" : "Test"}
      </button>
      <span role="status" className="text-[13px] text-muted">{msg}</span>
    </span>
  );
}
