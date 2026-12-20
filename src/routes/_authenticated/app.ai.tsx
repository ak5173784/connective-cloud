import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AiWorkspace } from "@/components/ai-workspace";
import { pageMeta } from "@/lib/metadata";

export const Route = createFileRoute("/_authenticated/app/ai")({
  validateSearch: z.object({ conversation: z.string().default("").catch("") }),
  head: () => ({ meta: pageMeta("AI Assistant", "Write, learn, brainstorm, translate, and code with privacy-conscious AI.") }),
  component: () => <AiWorkspace />,
});
