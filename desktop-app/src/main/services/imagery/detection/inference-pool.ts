import { join } from "path";
import { utilityProcess, type UtilityProcess } from "electron";
import { cpus } from "os";
import type { VehicleModelManifest } from "@shared/model-manifest";
import type { InferWindow } from "./onnx-infer";
import type { SweepCandidate } from "./yolo";

/**
 * The inference processes: a small pool of utilityProcesses, each with its
 * own ONNX session, that answer one image window at a time
 * (workers/onnx-inference.worker.ts).
 */

interface WorkerResult {
  type: "result";
  id: string;
  /** Candidates in window pixels. */
  detections?: SweepCandidate[];
  error?: string;
}

interface InferenceWorker {
  proc: UtilityProcess | null;
  ready: Promise<void> | null;
  pending: Map<
    string,
    { resolve: (r: WorkerResult) => void; reject: (e: Error) => void }
  >;
  /** Windows run one at a time per worker; this chains them. */
  tail: Promise<unknown>;
}

export interface WindowRequest extends Omit<
  InferWindow,
  "confidenceThreshold"
> {
  /** Base thresholds the window is evaluated at, in one model run. */
  thresholds: number[];
}

/**
 * Longest wait for one inference window. A 640 px window takes well under a
 * second on a current CPU and a few seconds on a slow one under load; two
 * minutes leaves a wide margin for a machine that is swapping, and still
 * ends a scan whose worker hangs (a deadlocked native session, a
 * process stopped by the OS) instead of leaving it waiting for ever.
 */
export const INFERENCE_TIMEOUT_MS = 120_000;

/**
 * Longest wait for a worker to load its model. Loading a ~100 MB ONNX model
 * takes a few seconds; the margin covers a cold disk and a busy machine.
 */
export const WORKER_START_TIMEOUT_MS = 120_000;

/**
 * Why a count could not be made: the inference process ended, did not
 * answer in time, or could not load the model. The message names the model,
 * so the error of the image says which detector failed; the image fails
 * visibly instead of being stored with a count of zero.
 */
export class DetectionWorkerError extends Error {
  constructor(
    readonly reason:
      "exited" | "timeout" | "load-failed" | "window-failed" | "disposed",
    readonly model: string,
    detail: string,
  ) {
    super(`Vehicle count failed (model ${model}): ${detail}`);
    this.name = "DetectionWorkerError";
  }
}

/**
 * How many inference processes to run. Windows of one image are independent,
 * so two sessions roughly halve detection time on a multi-core machine; each
 * gets half the cores so they do not compete for the same threads. Single-
 * and dual-core machines keep one process.
 */
export function inferencePoolSize(cpuCount: number = cpus().length): number {
  return cpuCount >= 4 ? 2 : 1;
}

export class InferencePool {
  private readonly workers: InferenceWorker[];
  private readonly threadsPerWorker: number;
  private seq = 0;

  constructor(
    private readonly modelPath: string,
    private readonly manifest: VehicleModelManifest,
  ) {
    const size = inferencePoolSize();
    this.threadsPerWorker = Math.max(1, Math.floor(cpus().length / size));
    this.workers = Array.from({ length: size }, () => ({
      proc: null,
      ready: null,
      pending: new Map(),
      tail: Promise.resolve(),
    }));
  }

  /** Processes in the pool. */
  get size(): number {
    return this.workers.length;
  }

  /** Ends the processes; running windows fail. */
  dispose(): void {
    for (const worker of this.workers)
      this.stopWorker(
        worker,
        this.workerError("disposed", "the detector was replaced"),
      );
  }

  private workerError(
    reason: DetectionWorkerError["reason"],
    detail: string,
  ): DetectionWorkerError {
    const { name, version } = this.manifest;
    return new DetectionWorkerError(reason, `${name} ${version}`, detail);
  }

  /**
   * Detaches the worker's process, fails its running windows with `error`
   * and kills the process. The next window starts a fresh one. The old
   * process's late "exit" sees it was replaced and leaves the worker alone.
   */
  private stopWorker(worker: InferenceWorker, error: Error): void {
    const proc = worker.proc;
    worker.proc = null;
    worker.ready = null;
    const pending = [...worker.pending.values()];
    worker.pending.clear();
    for (const entry of pending) entry.reject(error);
    proc?.kill();
  }

  /** Starts every worker and loads the model, so the first scan does not wait for it. */
  warmUp(): Promise<void> {
    return Promise.all(this.workers.map((w) => this.start(w))).then(
      () => undefined,
    );
  }

  private start(worker: InferenceWorker): Promise<void> {
    if (worker.ready) return worker.ready;
    worker.ready = new Promise<void>((resolve, reject) => {
      const proc = utilityProcess.fork(
        join(__dirname, "onnx-inference.worker.cjs"),
      );
      worker.proc = proc;
      let settled = false;
      // Settles the start once: ready, a load error, the process ending
      // before it was ready, or the start timeout. A failed start kills the
      // process, so a half-started worker never lingers.
      const fail = (error: DetectionWorkerError): void => {
        clearTimeout(startTimer);
        if (settled) return;
        settled = true;
        reject(error);
        if (worker.proc === proc) this.stopWorker(worker, error);
        else proc.kill();
      };
      const startTimer = setTimeout(
        () =>
          fail(
            this.workerError(
              "timeout",
              `the model did not load within ${WORKER_START_TIMEOUT_MS / 1000} s`,
            ),
          ),
        WORKER_START_TIMEOUT_MS,
      );

      proc.on(
        "message",
        (msg: WorkerResult | { type: string; error?: string }) => {
          if (msg.type === "ready") {
            if (settled) return;
            settled = true;
            clearTimeout(startTimer);
            resolve();
            return;
          }
          if (msg.type === "error" && !settled) {
            fail(
              this.workerError(
                "load-failed",
                msg.error ?? "the inference process could not start",
              ),
            );
            return;
          }
          if (msg.type === "result") {
            const res = msg as WorkerResult;
            const entry = worker.pending.get(res.id);
            if (entry) {
              worker.pending.delete(res.id);
              entry.resolve(res);
            }
          }
        },
      );

      proc.on("exit", (code?: number) => {
        // Before "ready" (e.g. onnxruntime-node not rebuilt for this
        // Electron) the start itself fails; afterwards the running windows.
        const error = this.workerError(
          settled ? "exited" : "load-failed",
          `the inference process ended${code === undefined ? "" : ` (exit code ${code})`}`,
        );
        fail(error);
        if (worker.proc === proc) this.stopWorker(worker, error);
      });

      proc.postMessage({
        type: "init",
        modelPath: this.modelPath,
        manifest: this.manifest,
        intraOpNumThreads: this.threadsPerWorker,
      });
    });
    // A failed start must be retried on the next call, not cached (unless
    // a newer start has already taken its place).
    const ready = worker.ready;
    ready.catch(() => {
      if (worker.ready === ready) worker.ready = null;
    });
    return ready;
  }

  /** Runs one window on worker `index`, after the windows queued there. */
  run(index: number, request: WindowRequest): Promise<SweepCandidate[]> {
    const worker = this.workers[index];
    const attempt = async (): Promise<SweepCandidate[]> => {
      await this.start(worker);
      const proc = worker.proc;
      if (!proc)
        throw this.workerError("exited", "the inference process ended");
      const id = `${this.seq++}`;
      const result = await new Promise<WorkerResult>((resolve, reject) => {
        // A window that never answers stops this worker: its process is
        // killed and the next window starts a fresh one.
        const timer = setTimeout(() => {
          if (!worker.pending.has(id) || worker.proc !== proc) return;
          this.stopWorker(
            worker,
            this.workerError(
              "timeout",
              `no answer from the inference process within ${INFERENCE_TIMEOUT_MS / 1000} s; it was restarted`,
            ),
          );
        }, INFERENCE_TIMEOUT_MS);
        worker.pending.set(id, {
          resolve: (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
        proc.postMessage({ type: "infer", id, ...request });
      });
      // A window that fails would leave its vehicles out without a trace.
      if (result.error || !result.detections)
        throw this.workerError(
          "window-failed",
          result.error ?? "the inference process returned nothing",
        );
      return result.detections;
    };
    const result = worker.tail.then(attempt, attempt);
    worker.tail = result.catch(() => undefined);
    return result;
  }
}
