import { describe, it, expect } from "vitest";
import { parseTextToolCalls } from "@/lib/text-tool-calls";

const tools = ["read_file", "count"];

describe("parseTextToolCalls", () => {
  it.each([
    ["hermes/qwen tags", '<tool_call>\n{"name": "read_file", "arguments": {"path": "a.txt"}}\n</tool_call>'],
    ["bare json", '{"name":"read_file","arguments":{"path":"a.txt"}}'],
    ["json fence", '```json\n{"name": "read_file", "parameters": {"path": "a.txt"}}\n```'],
    ["openai-style function wrapper with string arguments", '{"function":{"name":"read_file","arguments":"{\\"path\\":\\"a.txt\\"}"}}'],
    ["mistral TOOL_CALLS", '[TOOL_CALLS] [{"name": "read_file", "arguments": {"path": "a.txt"}}]'],
    ["after a think block", '<think>The user wants a file. I will call read_file.</think>\n{"name": "read_file", "arguments": {"path": "a.txt"}}'],
  ])("recovers_%s", (_label, text) => {
    expect(parseTextToolCalls(text, tools)).toEqual([{ toolName: "read_file", input: { path: "a.txt" } }]);
  });

  it("recovers_several_tagged_calls", () => {
    const text = '<tool_call>{"name":"count","arguments":{"n":1}}</tool_call><tool_call>{"name":"count","arguments":{"n":2}}</tool_call>';
    expect(parseTextToolCalls(text, tools).map((c) => c.input)).toEqual([{ n: 1 }, { n: 2 }]);
  });

  it.each([
    ["unknown tool name", '{"name":"rm_rf","arguments":{}}'],
    ["prose that mentions json", 'You could call it like {"name":"read_file","arguments":{"path":"a.txt"}} if you want.'],
    ["ordinary answer", "The file says hello."],
    ["broken json", '{"name":"read_file","arguments":{"path":'],
  ])("leaves_%s_alone", (_label, text) => {
    expect(parseTextToolCalls(text, tools)).toEqual([]);
  });
});
