/**
 * Catch "hallucinated success": the model says it saved, wrote, deleted or sent something,
 * but no action tool succeeded in that turn. A heuristic on English completion phrases;
 * it can miss claims and, rarely, flag a sentence that only reports a fact.
 */
export interface ToolOutcome { toolName: string; outcome: "success" | "error" | "denied" }

const VERBS = "built|made|generated|added|fixed|replaced|saved|wrote|written|created|deleted|removed|updated|sent|moved|renamed|edited|appended|uploaded|posted|committed|overwrote|overwritten";
const CLAIM = new RegExp(
  [
    `\\bI(?:'ve| have|'ll have)?\\s+(?:now\\s+|successfully\\s+|already\\s+)?(${VERBS})\\b`, // I saved / I've written
    `\\b(?:has|have)\\s+been\\s+(?:successfully\\s+)?(${VERBS})\\b`, //                         has been saved
    `^(?:done[.!]?\\s*)?(?:successfully\\s+)?(${VERBS})\\b`, //                                    "Saved to a.md."
    `\\b(?:is|are)\\s+now\\s+(${VERBS})\\b`,
  ].join("|"),
  "im",
);

export function findUnbackedClaim(text: string, outcomes: ToolOutcome[], isAction: (toolName: string) => boolean): string | null {
  const m = CLAIM.exec(text);
  if (!m) return null;
  const actions = outcomes.filter((o) => isAction(o.toolName));
  if (actions.some((o) => o.outcome === "success")) return null;
  const verb = (m.slice(1).find(Boolean) ?? "done").toLowerCase();
  const failed = actions.find((o) => o.outcome !== "success");
  if (failed) {
    return `The agent says it ${verb} something, but ${failed.toolName} ${failed.outcome === "denied" ? "was denied" : "failed"} in this turn.`;
  }
  return `The agent says it ${verb} something, but no tool that changes anything ran successfully in this turn.`;
}
