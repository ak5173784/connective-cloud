import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ServersWorkspace } from "@/components/servers-workspace";
import { pageMeta } from "@/lib/metadata";

export const Route = createFileRoute("/_authenticated/app/servers")({
  validateSearch: z.object({ server: z.string().default("").catch(""), channel: z.string().default("").catch("") }),
  head: () => ({ meta: pageMeta("Servers", "Build communities with channels, roles, announcements, and real-time conversation.") }),
  component: () => <ServersWorkspace />,
});
