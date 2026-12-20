import { createFileRoute } from "@tanstack/react-router";
import { CallsWorkspace } from "@/components/calls-workspace";
import { pageMeta } from "@/lib/metadata";

export const Route = createFileRoute("/_authenticated/app/calls")({ head: () => ({ meta: pageMeta("Calls", "Real voice and video calls with your connections.") }), component: () => <CallsWorkspace /> });
