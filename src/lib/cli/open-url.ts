/**
 * How to open a sign-in link in the default browser. On Windows this avoids `cmd /c start`,
 * because cmd treats & in a URL as a command separator and would cut the link short;
 * rundll32's URL handler takes the link as one argument and runs no shell.
 */
export function browserCommand(platform: NodeJS.Platform, url: string): { command: string; args: string[] } {
  const u = new URL(url);
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error(`Not opening "${u.protocol}" links.`);
  if (platform === "win32") return { command: "rundll32.exe", args: ["url.dll,FileProtocolHandler", u.href] };
  if (platform === "darwin") return { command: "open", args: [u.href] };
  return { command: "xdg-open", args: [u.href] };
}
