import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ContactsWorkspace } from "@/components/contacts-workspace";
import { pageMeta } from "@/lib/metadata";

export const Route = createFileRoute("/_authenticated/app/contacts")({
  validateSearch: z.object({ q: z.string().default("").catch(""), tab: z.string().default("all").catch("") }),
  head: () => ({ meta: pageMeta("Contacts", "Find people, manage connections, and control contact privacy.") }),
  component: () => <ContactsWorkspace />,
});
