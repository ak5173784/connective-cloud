import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ChatsWorkspace } from "@/components/chats-workspace";
import { pageMeta } from "@/lib/metadata";

export const Route = createFileRoute("/_authenticated/app/chats")({
  validateSearch: z.object({ conversation: z.string().default("").catch("") }),
  head: () => ({ meta: pageMeta("Chats", "Real-time personal and group conversations with privacy controls.") }),
  component: () => <ChatsWorkspace />,
});
