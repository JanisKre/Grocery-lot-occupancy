import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Job, JobEvent, WatchlistSummary } from "@shared/types";
import { parseCli, runCli, type CliDeps } from "./cli";

describe("the command line", () => {
  it("opens the window as usual without a command", () => {
    expect(parseCli([])).toBeNull();
    expect(parseCli(["list.glo", "--disable-gpu", "--out=x"])).toBeNull();
  });

  it("reads one command with what it needs", () => {
    expect(parseCli(["--list-watchlists"])).toEqual({ kind: "list" });
    expect(parseCli(["--count=Ohio", "--redo"])).toEqual({
      kind: "count",
      watchlist: "Ohio",
      redo: true,
    });
    expect(
      parseCli(["--replication=a=b", "--out=r.zip", "--include-pilot-only"]),
    ).toEqual({
      kind: "replication",
      watchlist: "a=b",
      out: "r.zip",
      includePilotOnly: true,
    });
    expect(parseCli(["--report=w", "--out=r.md"])).toMatchObject({
      kind: "report",
      includePilotOnly: false,
    });
  });

  it("refuses two commands, a missing watchlist and a missing file", () => {
    for (const args of [
      ["--list-watchlists", "--count=w"],
      ["--count="],
      ["--replication=w"],
      ["--report=w", "--out="],
    ])
      expect(parseCli(args)).toHaveProperty("error");
  });
});

const list = (id: string, name: string, stores = 3): WatchlistSummary =>
  ({
    id,
    name,
    stores,
    createdAt: "",
    updatedAt: "",
    synthetic: false,
  }) as never;
const job = (change: Partial<Job>): Job =>
  ({
    id: "j",
    state: "running",
    total: 2,
    done: 0,
    failed: 0,
    ...change,
  }) as Job;

function deps(change: Partial<CliDeps> = {}): CliDeps & { lines: string[] } {
  const lines: string[] = [];
  return {
    lines,
    print: (line) => lines.push(line),
    cwd: "/work",
    listWatchlists: () => [
      list("id-1", "Ohio"),
      list("id-2", "Twin"),
      list("id-3", "Twin"),
    ],
    replicationFiles: vi.fn(async () => ({
      files: [{ name: "images.csv", data: Buffer.from("x") }],
      images: 5,
      withheld: 2,
    })),
    zip: vi.fn(() => Buffer.from("zip")),
    report: vi.fn(async () => ({ markdown: "# r\n", chains: 1 })),
    startJob: vi.fn(() => job({})),
    onJobEvent: vi.fn(() => () => undefined),
    write: vi.fn(async () => undefined),
    ...change,
  };
}

describe("a command", () => {
  it("lists the watchlists", async () => {
    const d = deps();
    expect(await runCli({ kind: "list" }, d)).toBe(0);
    expect(d.lines[0]).toBe("id-1\t3\tOhio");
  });

  it("writes the replication package of a watchlist named or given by id", async () => {
    const d = deps();
    const command = {
      kind: "replication",
      watchlist: "Ohio",
      out: "out/r.zip",
      includePilotOnly: false,
    } as const;
    expect(await runCli(command, d)).toBe(0);
    expect(d.replicationFiles).toHaveBeenCalledWith({
      watchlistId: "id-1",
      includePilotOnly: false,
    });
    // resolve() as in the app: Windows puts the drive in front.
    expect(d.write).toHaveBeenCalledWith(
      resolve("/work", "out/r.zip"),
      Buffer.from("zip"),
    );
    expect(d.lines[0]).toMatch(/^5 images written .* 2 pilot-only/);
    expect(await runCli({ ...command, watchlist: "id-3" }, d)).toBe(0);
  });

  it("writes the report draft", async () => {
    const d = deps();
    const command = {
      kind: "report",
      watchlist: "Ohio",
      out: "/abs/r.md",
      includePilotOnly: true,
    } as const;
    expect(await runCli(command, d)).toBe(0);
    expect(d.write).toHaveBeenCalledWith(resolve("/abs/r.md"), "# r\n");
    expect(d.report).toHaveBeenCalledWith(
      expect.objectContaining({ watchlistId: "id-1", includePilotOnly: true }),
    );
  });

  it("fails on an unknown or ambiguous name, an empty package and a file that exists", async () => {
    const command = {
      kind: "replication",
      watchlist: "Nope",
      out: "r.zip",
      includePilotOnly: false,
    } as const;
    const unknown = deps();
    expect(await runCli(command, unknown)).toBe(1);
    expect(unknown.lines[0]).toMatch(/No watchlist "Nope"/);
    const twin = deps();
    expect(await runCli({ ...command, watchlist: "Twin" }, twin)).toBe(1);
    expect(twin.lines[0]).toMatch(/give the id/);
    const empty = deps({
      replicationFiles: async () => ({ files: [], images: 0, withheld: 0 }),
    });
    expect(await runCli({ ...command, watchlist: "Ohio" }, empty)).toBe(1);
    expect(empty.write).not.toHaveBeenCalled();
    const exists = deps({
      write: async () => {
        throw new Error("EEXIST: file already exists");
      },
    });
    expect(await runCli({ ...command, watchlist: "Ohio" }, exists)).toBe(1);
    expect(exists.lines[0]).toMatch(/^Failed: EEXIST/);
  });

  it("counts until the job ends and fails when a store failed", async () => {
    const run = async (last: Partial<Job>): Promise<[number, string[]]> => {
      let listener: (event: JobEvent) => void = () => undefined;
      const d = deps({
        onJobEvent: (l) => {
          listener = l;
          return () => undefined;
        },
        startJob: vi.fn(() => {
          setTimeout(() => {
            listener({ job: job({ id: "other", state: "done" }) });
            listener({ job: job({ done: 1 }) });
            listener({ job: job({ done: 2, ...last }) });
          }, 0);
          return job({});
        }),
      });
      const code = await runCli(
        { kind: "count", watchlist: "Ohio", redo: false },
        d,
      );
      expect(d.startJob).toHaveBeenCalledWith({
        kind: "analyse",
        watchlistId: "id-1",
        storeIds: null,
        redo: false,
      });
      return [code, d.lines];
    };
    expect(await run({ state: "done" })).toEqual([
      0,
      ["1 of 2 stores, 0 failed", "2 of 2 stores, 0 failed", "Counting done."],
    ]);
    expect((await run({ state: "done", failed: 1 }))[0]).toBe(1);
    expect((await run({ state: "cancelled" }))[0]).toBe(1);
    const busy = deps({
      startJob: () => {
        throw new Error("JOB_BUSY: Another job is running.");
      },
    });
    expect(
      await runCli({ kind: "count", watchlist: "Ohio", redo: false }, busy),
    ).toBe(1);
  });
});
