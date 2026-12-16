import { run, AppError } from "./media.mjs";

// Only fixed arguments reach the local Cloud CLI, including on Windows.
async function cli(args, signal) {
  const windows = process.platform === "win32";
  const bin = windows ? "cmd.exe" : "gcloud";
  const argv = windows ? ["/d", "/c", "gcloud.cmd " + args.join(" ")] : args;
  try {
    return (await run(bin, argv, signal, 256000)).toString().trim();
  } catch {
    throw new AppError("auth");
  }
}
const valid = (id) =>
  typeof id === "string" && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(id);
export async function availableProjects(signal, command = cli) {
  const data = JSON.parse(
    await command(["projects", "list", "--format=json", "--quiet"], signal),
  );
  return data
    .map((p) => p.projectId)
    .filter(valid)
    .filter(
      (id) => id.startsWith("gen-lang-client-") || id.startsWith("blufflens-"),
    );
}
export async function access(project, signal, adc = false, command = cli) {
  if (!valid(project)) throw new AppError("project");
  const token = await command(
    [
      "auth",
      ...(adc ? ["application-default"] : []),
      "print-access-token",
      "--quiet",
    ],
    signal,
  );
  if (!token || /\s/.test(token)) throw new AppError("auth");
  return { "x-goog-user-project": project, Authorization: "Bearer " + token };
}
