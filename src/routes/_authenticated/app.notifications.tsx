import { createFileRoute } from "@tanstack/react-router";
import { NotificationsWorkspace } from "@/components/notifications-workspace";
import { pageMeta } from "@/lib/metadata";

export const Route = createFileRoute("/_authenticated/app/notifications")({ head: () => ({ meta: pageMeta("Notifications", "Messages, requests, calls, mentions, and community updates.") }), component: () => <NotificationsWorkspace /> });
