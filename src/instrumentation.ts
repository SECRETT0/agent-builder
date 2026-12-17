/** Runs once when the server starts: route all server-side fetches through the egress guard. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { installEgressGuard } = await import("./lib/egress-install");
  installEgressGuard();
}
