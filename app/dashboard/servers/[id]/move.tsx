"use client";

import Link from "next/link";
import { useState } from "react";
import { ConfirmDialog } from "@/components/dashboard/confirm-dialog";
import { Icon } from "@/components/icons";
import { Button, Callout, FormCard, Input, Mono, Select } from "@/components/ui";
import { type ServerMove, useServerMove, useServerMoveAction } from "@/lib/api/servers";
import { formatDate, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

const STEPS: { key: ServerMove["step"]; label: (m: ServerMove) => string }[] = [
  { key: "build", label: (m) => `Copy the apps' images and code to ${m.target_server?.name} and get their certificates` },
  { key: "stop", label: (m) => `Stop the apps on ${m.source_server?.name}` },
  { key: "databases", label: () => "Copy the databases (data, logins and passwords)" },
  { key: "apps", label: (m) => `Start the apps on ${m.target_server?.name}` },
  { key: "files", label: () => "Copy the apps' files" },
  { key: "domains", label: (m) => `Hand the domains to ${m.target_server?.name}` },
  { key: "dns", label: (m) => `Forward visitors from ${m.source_server?.name} until DNS moves` },
];

const DB_STAGE: Record<string, string> = { pack: "copying", unpack: "arriving", create: "starting", done: "done" };

const DNS: Record<string, { icon: "check-circle" | "clock" | "info" | "minus"; tone: string; text: (m: ServerMove) => string }> = {
  new: { icon: "check-circle", tone: "text-ok", text: (m) => `points at ${m.target_server?.name}` },
  old: { icon: "clock", tone: "text-warn", text: (m) => `still points at ${m.source_server?.name}: change it to ${m.forward_to}` },
  elsewhere: { icon: "info", tone: "text-subtle", text: (m) => `behind a proxy or CDN: set its origin to ${m.forward_to}` },
  missing: { icon: "minus", tone: "text-subtle", text: () => "has no DNS record" },
};

/** Move everything the server runs (apps, databases, files, domains) to another one. */
export function ServerMoveSection({ serverId, name }: { serverId: string; name: string }) {
  const info = useServerMove(serverId);
  const act = useServerMoveAction(serverId);
  const [target, setTarget] = useState("");
  const [address, setAddress] = useState("");
  const [confirm, setConfirm] = useState<"start" | "finish" | "cancel" | null>(null);
  if (info.error || !info.data) return null;
  const { plan, move } = info.data;
  const active = move && (move.status === "preparing" || move.status === "switching" || move.status === "forwarding");
  const picked = plan.targets.find((t) => t.id === target);
  const nothing = plan.apps.length + plan.databases.length + plan.domains.length === 0;
  const external = plan.databases.filter((d) => d.mode !== "managed");

  const footer = act.error ? (
    <span className="text-err">{act.error.message}</span>
  ) : move?.status === "failed" ? (
    <span className="text-err">
      The move failed: {move.error} {move.switched_at ? `Everything is back on ${move.source_server?.name}.` : "Nothing changed."}
    </span>
  ) : move?.status === "done" && move.source_server?.id === serverId ? (
    `Moved to ${move.target_server?.name} on ${formatDate(move.finished_at)}. The databases' data is kept on ${name} as a safety copy (Docker volumes vpdb-…).`
  ) : move?.status === "done" ? (
    `Took over everything from ${move.source_server?.name} on ${formatDate(move.finished_at)}.`
  ) : move?.status === "switching" ? (
    `The apps are offline while their data is copied. If anything fails, everything goes back to ${move.source_server?.name} as it was.`
  ) : null;

  return (
    <FormCard
      title="Move Everything to Another Server"
      description="Copies every app, database (data, logins and passwords), file and domain to another server, so it all runs there as it does here. Nothing to redo by hand: the old server forwards visitors until DNS points at the new one."
      footer={footer}
      action={
        active ? (
          move.status === "preparing" ? (
            <Button variant="secondary" size="sm" disabled={act.isPending} onClick={() => setConfirm("cancel")}>
              Cancel move
            </Button>
          ) : move.status === "forwarding" ? (
            <Button variant="primary" size="sm" disabled={act.isPending} onClick={() => setConfirm("finish")}>
              Finish now
            </Button>
          ) : undefined
        ) : (
          <Button variant="primary" size="sm" disabled={!picked || picked.blockers.length > 0 || nothing || act.isPending} onClick={() => setConfirm("start")}>
            Move everything
          </Button>
        )
      }
    >
      {active ? <Progress move={move} /> : nothing ? (
        <p className="text-sm text-muted">VPSPilot doesn&apos;t run any apps, databases or domains on {name} yet.</p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Select
              aria-label="Move to"
              className="w-56"
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
                setAddress("");
              }}
            >
              <option value="">Pick a server…</option>
              {plan.targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
            {picked && picked.blockers.length === 0 && (
              <label className="flex items-center gap-2 text-sm whitespace-nowrap text-muted">
                Visitors forwarded to
                <Input aria-label="Forward visitors to" className="w-44 font-mono text-xs" value={address || picked.address || ""} onChange={(e) => setAddress(e.target.value.trim())} />
              </label>
            )}
          </div>
          {picked && picked.blockers.length > 0 && (
            <Callout tone="warn" icon="alert" title={`Can't move to ${picked.name} yet`}>
              <ul className="list-disc space-y-0.5 pl-4">
                {picked.blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </Callout>
          )}
          <ul className="space-y-1 text-sm">
            <Moves icon="rocket" what="Apps" items={plan.apps.map((a) => a.name + (a.deployed ? "" : " (not deployed)"))} />
            <Moves icon="database" what="Databases" items={plan.databases.map((d) => `${d.name} (${d.engine}${d.mode === "managed" ? "" : ", external"})`)} />
            <Moves icon="globe" what="Domains" items={plan.domains} />
          </ul>
          <p className="text-xs text-subtle">
            Apps&apos; images and code are copied to the new server first (exactly what runs here), while this one keeps serving. Then the apps here stop for a few minutes while the data is copied (writes
            meanwhile would be lost otherwise), and everything starts on the new server.{" "}
            {external.length > 0 && "External databases stay where they are; make sure the new server may connect to them. "}
            {plan.control_plane && "VPSPilot itself runs on this server and stays here. "}
            Apps reached by this server&apos;s IP and port (not a domain) need the new address.
          </p>
          {move?.status === "failed" && move.failure && <Failure failure={move.failure} />}
        </div>
      )}
      <ConfirmDialog
        open={confirm === "start"}
        onClose={() => setConfirm(null)}
        danger={false}
        title={`Move everything on ${name} to ${picked?.name}`}
        confirmText={name}
        action="Start move"
        onConfirm={() => {
          setConfirm(null);
          act.mutate({ action: "start", body: { target_server_id: target, ...(address ? { forward_to: address } : {}) } });
        }}
      >
        The apps on {name} stop for a few minutes while their data is copied, then run on {picked?.name}. If anything fails on the way, everything goes back to {name}{" "}
        as it was.
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "finish"}
        onClose={() => setConfirm(null)}
        title="Finish the move now"
        confirmText={move?.source_server?.name ?? name}
        action="Finish"
        onConfirm={() => {
          setConfirm(null);
          act.mutate({ action: "finish" });
        }}
      >
        {move?.source_server?.name} stops forwarding visitors and its stopped copies are removed. Anyone whose DNS still points at it can&apos;t reach the apps
        until it moves. VPSPilot finishes on its own once that&apos;s safe.
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "cancel"}
        onClose={() => setConfirm(null)}
        title="Cancel the move"
        confirmText={name}
        action="Cancel move"
        onConfirm={() => {
          setConfirm(null);
          act.mutate({ action: "cancel" });
        }}
      >
        Nothing has changed yet: everything keeps running on {move?.source_server?.name}.
      </ConfirmDialog>
    </FormCard>
  );
}

function Moves({ icon, what, items }: { icon: "rocket" | "database" | "globe"; what: string; items: string[] }) {
  return (
    <li className="flex items-start gap-2">
      <Icon name={icon} size={14} className="mt-0.5 text-subtle" />
      <span className="w-20 shrink-0 text-muted">{what}</span>
      <span className="min-w-0">{items.length ? items.join(", ") : <span className="text-subtle">none</span>}</span>
    </li>
  );
}

function Progress({ move }: { move: ServerMove }) {
  const current = STEPS.findIndex((s) => s.key === move.step);
  return (
    <div className="space-y-4">
      <p className="text-sm">
        {move.source_server?.name} <Icon name="arrow-right" size={12} className="inline" /> {move.target_server?.name}
        {move.switched_at && move.status === "switching" && <span className="text-subtle"> · switching since {timeAgo(move.switched_at)}</span>}
      </p>
      <ol className="space-y-1.5">
        {STEPS.map((s, i) => {
          const state = move.status === "forwarding" ? (s.key === "dns" ? "now" : "done") : i < current ? "done" : i === current ? "now" : "next";
          return (
            <li key={s.key} className={cn("text-sm", state === "next" && "text-subtle")}>
              <span className="flex items-center gap-2">
                <Icon name={state === "done" ? "check-circle" : state === "now" ? "clock" : "minus"} size={14} className={state === "done" ? "text-ok" : state === "now" ? "text-warn" : ""} />
                {s.label(move)}
              </span>
              {state === "now" && s.key === "databases" && move.databases.length > 0 && (
                <p className="ml-6 text-xs text-subtle">{move.databases.map((d) => `${d.name}: ${DB_STAGE[d.stage] ?? d.stage}`).join(" · ")}</p>
              )}
              {state === "now" && (s.key === "build" || s.key === "apps" || s.key === "files") && move.apps.length > 0 && (
                <p className="ml-6 text-xs text-subtle">{move.apps.map((a) => `${a.name}: ${a.stage}`).join(" · ")}</p>
              )}
              {state === "now" && s.key === "build" && move.certificates_missing.length > 0 && (
                <p className="ml-6 text-xs text-subtle">Waiting for certificates: {move.certificates_missing.join(", ")}</p>
              )}
            </li>
          );
        })}
      </ol>
      {move.status === "forwarding" && (
        <div className="rounded-md border border-line bg-bg p-3 text-sm">
          <p className="mb-2">
            Everything runs on {move.target_server?.name} now; {move.source_server?.name} passes on visitors whose DNS still points at it. Point your domains at{" "}
            <Mono>{move.forward_to}</Mono>:
          </p>
          {move.domains.length === 0 && <p className="text-xs text-subtle">No domains to point.</p>}
          {move.domains.map((d) => {
            const look = d.dns ? DNS[d.dns] : null;
            return (
              <p key={d.host} className="flex items-center gap-2 text-xs">
                <Icon name={look?.icon ?? "clock"} size={12} className={look?.tone ?? "text-subtle"} />
                <Mono>{d.host}</Mono>
                <span className="text-subtle">{look ? look.text(move) : "checking…"}</span>
              </p>
            );
          })}
          <p className="mt-2 text-xs text-subtle">
            The move finishes by itself once DNS has moved and nobody has reached {move.source_server?.name} for a day
            {move.last_forwarded ? ` (last visitor passed on ${timeAgo(move.last_forwarded)})` : ""}. Then you can shut {move.source_server?.name} down.
          </p>
        </div>
      )}
    </div>
  );
}

function Failure({ failure }: { failure: NonNullable<ServerMove["failure"]> }) {
  return (
    <div className="space-y-2 border-t border-line pt-4">
      <p className="text-sm text-muted">
        What {failure.app} printed last on the new server:
        {failure.deployment_id && (
          <>
            {" "}
            <Link href={`/dashboard/deployments/${failure.deployment_id}`} className="text-fg underline underline-offset-2">
              full deploy log
            </Link>
          </>
        )}
      </p>
      {failure.output.length > 0 ? (
        <pre className="thin-scrollbar max-h-64 overflow-auto rounded-md border border-line bg-bg p-3 font-mono text-[12px] leading-relaxed break-all whitespace-pre-wrap text-fg">
          {failure.output.join("\n")}
        </pre>
      ) : (
        <p className="text-sm text-subtle">Nothing: it failed before it printed anything.</p>
      )}
    </div>
  );
}
