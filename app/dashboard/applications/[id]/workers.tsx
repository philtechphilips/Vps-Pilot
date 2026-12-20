"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";
import { Button, Callout, FormCard, Input } from "@/components/ui";
import { type App, useUpdateApp, type Worker } from "@/lib/api/apps";

const NAME_RE = /^[a-z][a-z0-9-]{0,29}$/;
const MAX_WORKERS = 10;

const LARAVEL_QUEUE: Worker = { name: "queue", command: "php artisan queue:work --sleep=3 --tries=3 --max-time=3600" };
const LARAVEL_SCHEDULER: Worker = { name: "scheduler", command: "php artisan schedule:work" };
const LARAVEL_MIGRATE = "php artisan migrate --force";

function problemOf(rows: Worker[]): string | null {
  if (rows.length > MAX_WORKERS) return `Up to ${MAX_WORKERS} workers`;
  const seen = new Set<string>();
  for (const r of rows) {
    if (!NAME_RE.test(r.name)) return `“${r.name || "(empty)"}”: names use lowercase letters, numbers and dashes, starting with a letter`;
    if (!r.command) return `${r.name} needs a command`;
    if (seen.has(r.name)) return `There are two workers called ${r.name}`;
    seen.add(r.name);
  }
  return null;
}

/** Long-running processes beside a Docker app: queue workers, the scheduler... */
export function WorkersSection({ app, onRedeploy }: { app: App; onRedeploy: () => void }) {
  const update = useUpdateApp(app.id);
  const [rows, setRows] = useState<Worker[]>(app.workers);
  const [saved, setSaved] = useState(false);
  if (app.runtime !== "docker") return null;

  const clean = rows.map((r) => ({ name: r.name.trim(), command: r.command.trim() })).filter((r) => r.name || r.command);
  const problem = problemOf(clean);
  const laravel = app.build_plan?.startsWith("Laravel") ?? false;
  const hasQueue = clean.some((r) => r.command.includes("queue:work") || r.command.includes("horizon"));
  const hasScheduler = clean.some((r) => r.command.includes("schedule:work") || r.command.includes("schedule:run"));

  const edit = (next: Worker[]) => {
    setSaved(false);
    setRows(next);
  };
  const add = (worker: Worker) => edit([...rows.filter((r) => r.name || r.command), worker]);
  const save = (thenDeploy: boolean) =>
    update.mutate(
      { workers: clean },
      {
        onSuccess: (fresh) => {
          setRows(fresh.workers);
          setSaved(true);
          if (thenDeploy) onRedeploy();
        },
      },
    );

  return (
    <FormCard
      title="Workers"
      description="Long-running processes beside the app, such as queue workers or a scheduler. Each runs in its own container from the app's image, with its variables and data folder, and restarts if it stops. Deploys replace them after they finish their current job. Their output is under Runtime Logs."
      footer={
        update.error ? (
          <span className="text-err">{update.error.message}</span>
        ) : problem ? (
          problem
        ) : saved ? (
          "Saved. Workers start or change with the next deployment."
        ) : (
          "Workers start or change with the next deployment."
        )
      }
      action={
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" disabled={!!problem || update.isPending} onClick={() => save(false)}>
            Save
          </Button>
          <Button variant="primary" size="sm" disabled={!!problem || update.isPending} onClick={() => save(true)}>
            Save & Redeploy
          </Button>
        </div>
      }
    >
      {laravel && (!hasQueue || !hasScheduler || !app.release_command) && (
        <Callout icon="sparkles" title="This is a Laravel app">
          <span className="block text-muted">Laravel runs its queue and scheduler as separate processes, and migrations before each release.</span>
          <span className="mt-3 flex flex-wrap gap-2">
            {!hasQueue && (
              <Button variant="secondary" size="xs" icon="plus" onClick={() => add(LARAVEL_QUEUE)}>
                Queue worker
              </Button>
            )}
            {!hasScheduler && (
              <Button variant="secondary" size="xs" icon="plus" onClick={() => add(LARAVEL_SCHEDULER)}>
                Scheduler
              </Button>
            )}
            {!app.release_command && (
              <Button variant="secondary" size="xs" icon="plus" disabled={update.isPending} onClick={() => update.mutate({ release_command: LARAVEL_MIGRATE })}>
                Run migrations on deploy
              </Button>
            )}
          </span>
        </Callout>
      )}

      <div className={laravel ? "mt-4 space-y-2" : "space-y-2"}>
        {rows.map((row, i) => (
          <div key={i} className="flex flex-col gap-2 sm:flex-row">
            <Input
              aria-label="Worker name"
              placeholder="queue"
              value={row.name}
              onChange={(e) => edit(rows.map((r, j) => (j === i ? { ...r, name: e.target.value.toLowerCase() } : r)))}
              className="font-mono sm:w-40"
            />
            <Input
              aria-label="Command"
              placeholder="php artisan queue:work"
              value={row.command}
              onChange={(e) => edit(rows.map((r, j) => (j === i ? { ...r, command: e.target.value } : r)))}
              className="flex-1 font-mono"
            />
            <Button variant="secondary" size="md" aria-label={`Remove ${row.name || "worker"}`} onClick={() => edit(rows.filter((_, j) => j !== i))}>
              <Icon name="trash" size={14} />
            </Button>
          </div>
        ))}
        {rows.length < MAX_WORKERS && (
          <Button variant="secondary" size="sm" icon="plus" onClick={() => edit([...rows, { name: "", command: "" }])}>
            Add worker
          </Button>
        )}
      </div>
    </FormCard>
  );
}
