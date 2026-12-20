import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { SettingsWorkspace } from "@/components/settings-workspace";
import { pageMeta } from "@/lib/metadata";

export const Route = createFileRoute("/_authenticated/app/settings")({
  validateSearch: z.object({ tab: z.string().default("account").catch("") }),
  head: () => ({ meta: pageMeta("Settings", "Manage your profile, privacy, security, notifications, and connected services.") }),
  component: () => <SettingsWorkspace />,
});
