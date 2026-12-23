import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Job, JobEvent, JobStart, WatchlistSummary } from "@shared/types";

/**
 * The app without a window, for scripts: list the watchlists, count the
 * cars of one, and write its replication package or report draft.
 *
 *   --list-watchlists
 *   --count=<watchlist> [--redo]
 *   --replication=<watchlist> --out=<file.zip> [--include-pilot-only]
 *   --report=<watchlist> --out=<file.md> [--include-pilot-only]
 *
 * `<watchlist>` is an id or an exact name. Only the command line of the
 * first start is read: a second start, a file handed over or the window
 * can never run a command. A file that exists is not overwritten.
 */

export type CliCommand =
  | { kind: "list" }
  | { kind: "count"; watchlist: string; redo: boolean }
  | {
      kind: "replication" | "report";
      watchlist: string;
      out: string;
      includePilotOnly: boolean;
    };

export const CLI_USAGE = `Usage:
  --list-watchlists
  --count=<watchlist> [--redo]
  --replication=<watchlist> --out=<file.zip> [--include-pilot-only]
  --report=<watchlist> --out=<file.md> [--include-pilot-only]`;

const valueOf = (args: readonly string[], flag: string): string | null => {
  const found = args.find((arg) => arg.startsWith(`--${flag}=`));
  return found == null ? null : found.slice(flag.length + 3);
};

/**
 * The command a command line asks for. Null: none, the window opens as
 * usual. An error: a command was meant but cannot be read.
 */
export function parseCli(
  args: readonly string[],
): CliCommand | { error: string } | null {
  const has = (flag: string): boolean => args.includes(`--${flag}`);
  const asked = [
    has("list-watchlists") ? "list" : null,
    valueOf(args, "count") != null ? "count" : null,
    valueOf(args, "replication") != null ? "replication" : null,
    valueOf(args, "report") != null ? "report" : null,
  ].filter((kind) => kind != null);
  if (asked.length === 0) return null;
  if (asked.length > 1) return { error: "Give one command at a time." };
  const [kind] = asked;
  if (kind === "list") return { kind };
  const watchlist = valueOf(args, kind)!;
  if (!watchlist) return { error: `--${kind} needs a watchlist.` };
  if (kind === "count") return { kind, watchlist, redo: has("redo") };
  const out = valueOf(args, "out");
  if (!out) return { error: `--${kind} needs --out=<file>.` };
  return {
    kind: kind as "replication" | "report",
    watchlist,
    out,
    includePilotOnly: has("include-pilot-only"),
  };
}

/** What a command needs from the app; replaced in tests. */
export interface CliDeps {
  print(line: string): void;
  cwd: string;
  listWatchlists(): WatchlistSummary[];
  replicationFiles(request: {
    watchlistId: string;
    includePilotOnly: boolean;
  }): Promise<{
    files: Array<{ name: string; data: Buffer }>;
    images: number;
    withheld: number;
  }>;
  zip(files: Array<{ name: string; data: Buffer }>): Buffer;
  report(request: {
    watchlistId: string;
    window: "announcement";
    knowledge: "hindsight";
    measure: "fill";
    includePilotOnly: boolean;
  }): Promise<{ markdown: string; chains: number }>;
  startJob(start: JobStart): Job;
  onJobEvent(listener: (event: JobEvent) => void): () => void;
  write(path: string, data: string | Uint8Array): Promise<void>;
}

/** Writes a new file; one that exists stays as it is. */
export const writeNew = (
  path: string,
  data: string | Uint8Array,
): Promise<void> => writeFile(path, data, { flag: "wx", mode: 0o600 });

function watchlistId(
  named: string,
  lists: readonly WatchlistSummary[],
): string {
  const byId = lists.find((w) => w.id === named);
  if (byId) return byId.id;
  const byName = lists.filter((w) => w.name === named);
  if (byName.length === 1) return byName[0].id;
  throw new Error(
    byName.length > 1
      ? `Several watchlists are named "${named}": give the id.`
      : `No watchlist "${named}". See --list-watchlists.`,
  );
}

/** Counts every store and says where it stands after each one. */
function count(deps: CliDeps, start: JobStart): Promise<Job> {
  return new Promise((done, failed) => {
    let id: string | null = null;
    const stop = deps.onJobEvent(({ job }) => {
      if (id != null && job.id !== id) return;
      deps.print(`${job.done} of ${job.total} stores, ${job.failed} failed`);
      if (job.state === "running") return;
      stop();
      done(job);
    });
    try {
      id = deps.startJob(start).id;
    } catch (error) {
      stop();
      failed(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/** Runs a command and returns the exit code: 0 done, 1 failed. */
export async function runCli(
  command: CliCommand,
  deps: CliDeps,
): Promise<number> {
  try {
    const lists = deps.listWatchlists();
    if (command.kind === "list") {
      for (const w of lists) deps.print(`${w.id}\t${w.stores}\t${w.name}`);
      return 0;
    }
    const id = watchlistId(command.watchlist, lists);
    if (command.kind === "count") {
      const job = await count(deps, {
        kind: "analyse",
        watchlistId: id,
        storeIds: null,
        redo: command.redo,
      });
      deps.print(`Counting ${job.state}.`);
      return job.state === "done" && job.failed === 0 ? 0 : 1;
    }
    const path = resolve(deps.cwd, command.out);
    const { includePilotOnly } = command;
    if (command.kind === "replication") {
      const { files, images, withheld } = await deps.replicationFiles({
        watchlistId: id,
        includePilotOnly,
      });
      if (images === 0) throw new Error("No image enters a figure yet.");
      await deps.write(path, deps.zip(files));
      deps.print(
        `${images} images written to ${path}; ${withheld} pilot-only images left out.`,
      );
      return 0;
    }
    const { markdown } = await deps.report({
      watchlistId: id,
      window: "announcement",
      knowledge: "hindsight",
      measure: "fill",
      includePilotOnly,
    });
    await deps.write(path, markdown);
    deps.print(`Report draft written to ${path}.`);
    return 0;
  } catch (error) {
    deps.print(
      `Failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 1;
  }
}
