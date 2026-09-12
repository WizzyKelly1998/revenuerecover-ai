/**
 * Next.js instrumentation hook. Node-only logic lives in src/worker/embedded.ts so this file stays
 * runtime-neutral (Next also evaluates it for the edge runtime).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startEmbeddedWorker } = await import("@/worker/embedded");
  await startEmbeddedWorker();
}
