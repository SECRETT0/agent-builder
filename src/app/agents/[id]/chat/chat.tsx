"use client";

import { useEffect, useRef, useState } from "react";
import { findUnbackedClaim, type ToolOutcome } from "@/lib/claims";
import { useChat } from "@ai-sdk/react";
import {
  DefaultChatTransport, getToolOrDynamicToolName, isToolUIPart,
  lastAssistantMessageIsCompleteWithApprovalResponses, type UIMessage,
} from "ai";

type ToolPart = Extract<UIMessage["parts"][number], { toolCallId: string }>;

function pretty(v: unknown) {
  if (typeof v === "string") return v;
  // MCP text content arrays read better as plain text.
  if (Array.isArray(v) && v.every((c) => c && typeof c === "object" && "text" in c)) return v.map((c) => c.text).join("\n");
  return JSON.stringify(v, null, 2);
}

const STATE_LABEL: Record<string, { text: string; tone: string }> = {
  "input-streaming": { text: "preparing", tone: "text-muted" },
  "input-available": { text: "running", tone: "text-muted" },
  "approval-requested": { text: "needs approval", tone: "text-caution" },
  "approval-responded": { text: "approved, running", tone: "text-muted" },
  "output-available": { text: "done", tone: "text-ok" },
  "output-error": { text: "error", tone: "text-danger" },
  "output-denied": { text: "denied", tone: "text-danger" },
};

function ToolBlock({ part, onDecide }: { part: ToolPart; onDecide: (id: string, approved: boolean) => void }) {
  const p = part as ToolPart & { state: string; input?: unknown; output?: unknown; errorText?: string; approval?: { id: string; isAutomatic?: boolean } };
  const name = getToolOrDynamicToolName(part as never);
  const needsDecision = p.state === "approval-requested" && p.approval && !p.approval.isAutomatic;
  const label = STATE_LABEL[p.state] ?? { text: p.state, tone: "text-muted" };

  return (
    <details open={needsDecision || undefined} className={`my-2 rounded-md border bg-surface ${needsDecision ? "border-caution" : "border-line"}`}>
      <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 font-mono text-[12px]">
        <span className="text-muted">tool</span>
        <span className="font-semibold">{name}</span>
        <span className={`ml-auto ${label.tone}`}>{label.text}</span>
      </summary>
      <div className="space-y-2 border-t border-line px-3 py-2 font-mono text-[12px]">
        <div>
          <p className="label">Input</p>
          <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap break-words">{pretty(p.input ?? {})}</pre>
        </div>
        {p.state === "output-available" && (
          <div>
            <p className="label">Result</p>
            <pre className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap break-words">{pretty(p.output)}</pre>
          </div>
        )}
        {p.state === "output-error" && <p className="text-danger whitespace-pre-wrap">{p.errorText}</p>}
        {p.state === "output-denied" && <p className="text-danger">You denied this call. The agent was told it did not run.</p>}
      </div>
      {needsDecision && (
        <div className="flex flex-wrap items-center gap-2 border-t border-caution bg-caution-soft px-3 py-2">
          <p className="mr-auto text-caution">This tool can change things. Run it with the input above?</p>
          <button type="button" className="btn btn-danger" onClick={() => onDecide(p.approval!.id, false)}>Deny</button>
          <button type="button" className="btn btn-primary" onClick={() => onDecide(p.approval!.id, true)}>Approve and run</button>
        </div>
      )}
    </details>
  );
}

const OUTCOME: Record<string, ToolOutcome["outcome"]> = { "output-available": "success", "output-error": "error", "output-denied": "denied" };

/** Same check the server logs: does the reply claim an action that no tool result backs up? */
function claimWarning(m: UIMessage, actionTools: Set<string>): string | null {
  const text = m.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");
  const outcomes = m.parts.flatMap((p) => {
    if (!isToolUIPart(p)) return [];
    const o = OUTCOME[(p as { state: string }).state];
    return o ? [{ toolName: getToolOrDynamicToolName(p as never), outcome: o }] : [];
  });
  return findUnbackedClaim(text, outcomes, (n) => actionTools.has(n));
}

export function Chat({ agentId, conversationId, initialMessages, actionTools }: {
  agentId: string; conversationId: string; initialMessages: UIMessage[]; actionTools: string[];
}) {
  const actionSet = new Set(actionTools);
  const [input, setInput] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const { messages, sendMessage, status, error, stop, addToolApprovalResponse } = useChat({
    id: conversationId,
    messages: initialMessages,
    transport: new DefaultChatTransport({ api: `/api/agents/${agentId}/chat`, body: { conversationId } }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
  });

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  const busy = status === "submitted" || status === "streaming";

  return (
    <>
      <div className="flex-1 overflow-y-auto py-6" aria-live="polite">
        {messages.length === 0 && (
          <p className="mt-12 text-center text-muted">Send a message to start. Tool calls appear inline; tools that write ask before they run.</p>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`mb-5 ${m.role === "user" ? "ml-auto max-w-[85%]" : ""}`}>
            <p className="label mb-1">{m.role === "user" ? "You" : "Agent"}</p>
            <div className={m.role === "user" ? "rounded-md bg-accent-soft px-3 py-2" : ""}>
              {m.parts.map((part, i) => {
                if (part.type === "text") return <p key={i} className="whitespace-pre-wrap break-words">{part.text}</p>;
                if (isToolUIPart(part)) {
                  return <ToolBlock key={i} part={part as ToolPart} onDecide={(id, approved) => addToolApprovalResponse({ id, approved })} />;
                }
                return null;
              })}
            </div>
            {m.role === "assistant" && !(busy && m.id === messages.at(-1)?.id) && (() => {
              const warning = claimWarning(m, actionSet);
              return warning ? (
                <p role="note" className="mt-2 rounded border border-caution bg-caution-soft px-3 py-2 text-[13px] text-caution">
                  <span aria-hidden>⚠ </span>Unverified: {warning}
                </p>
              ) : null;
            })()}
          </div>
        ))}
        {status === "submitted" && <p className="font-mono text-[12px] text-muted">thinking…</p>}
        {error && (
          <div role="alert" className="rounded border border-danger bg-danger-soft p-3 text-danger">
            <p className="font-semibold">The run failed</p>
            <p className="whitespace-pre-wrap break-words">{readableError(error.message)}</p>
            <p className="mt-1 text-[13px]">The Runs page has the full log.</p>
          </div>
        )}
        <div ref={bottom} />
      </div>
      <form
        className="flex gap-2 border-t border-line pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!input.trim() || busy) return;
          void sendMessage({ text: input });
          setInput("");
        }}
      >
        <label htmlFor="chat-input" className="sr-only">Message</label>
        <textarea
          id="chat-input"
          className="field min-h-11 flex-1 resize-none font-sans text-[14px]"
          rows={1}
          value={input}
          placeholder="Message the agent"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        {busy ? (
          <button type="button" className="btn" onClick={() => stop()}>Stop</button>
        ) : (
          <button className="btn btn-primary" disabled={!input.trim()}>Send</button>
        )}
      </form>
    </>
  );
}

/** The chat route answers errors as JSON ({ error }); show just the sentence. */
function readableError(message: string): string {
  try {
    const parsed = JSON.parse(message) as { error?: unknown };
    return typeof parsed.error === "string" ? parsed.error : message;
  } catch {
    return message;
  }
}
