import { useQuery } from "@tanstack/react-query";
import { Phone, Video } from "lucide-react";
import { useAppUser } from "@/hooks/use-app-user";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type CallRow = Database["public"]["Tables"]["calls"]["Row"];

export function CallsWorkspace() {
  const user = useAppUser();
  const calls = useQuery({
    queryKey: ["calls", user.id],
    queryFn: async () => {
      const { data: initiated, error: initiatedError } = await supabase.from("calls").select("*").eq("initiator_id", user.id).order("created_at", { ascending: false }).limit(100);
      if (initiatedError) throw initiatedError;
      const { data: participation, error: participationError } = await supabase.from("call_participants").select("call_id").eq("user_id", user.id).limit(100);
      if (participationError) throw participationError;
      const ids = participation.map((item) => item.call_id);
      let joined: CallRow[] = [];
      if (ids.length) {
        const { data, error } = await supabase.from("calls").select("*").in("id", ids).order("created_at", { ascending: false }).limit(100);
        if (error) throw error;
        joined = data;
      }
      return Array.from(new Map([...initiated, ...joined].map((call) => [call.id, call])).values()).sort((a, b) => b.created_at.localeCompare(a.created_at));
    },
  });

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-7 lg:p-9">
      <header><p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">Voice and video</p><h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight">Calls</h1><p className="mt-2 text-sm text-muted-foreground">Your real call history, in one place.</p></header>
      <div className="mt-6 rounded-2xl border bg-accent/50 p-4 text-sm leading-6 text-muted-foreground">Live voice and video are not connected yet. No call can be started from this screen, and the app will not simulate a media session.</div>
      <section className="mt-5 overflow-hidden rounded-2xl border bg-card">
        {calls.isLoading && <p className="p-8 text-center text-sm text-muted-foreground">Loading call history…</p>}
        {calls.error && <p className="p-8 text-center text-sm text-destructive">Call history could not be loaded.</p>}
        {!calls.isLoading && !calls.data?.length && <div className="flex flex-col items-center px-6 py-16 text-center"><Phone className="size-8 text-primary" /><h2 className="mt-4 font-display text-lg font-bold">No calls yet</h2><p className="mt-2 text-sm text-muted-foreground">Completed and missed calls will appear here.</p></div>}
        {calls.data?.map((call) => <div key={call.id} className="flex items-center gap-4 border-b p-4 last:border-0 sm:p-5"><div className="flex size-11 items-center justify-center rounded-xl bg-accent text-primary">{call.kind === "video" ? <Video className="size-5" /> : <Phone className="size-5" />}</div><div className="min-w-0 flex-1"><h2 className="text-sm font-bold capitalize">{call.kind} call</h2><p className="mt-1 text-xs capitalize text-muted-foreground">{call.status} · {new Date(call.created_at).toLocaleString()}</p></div><span className="text-xs capitalize text-muted-foreground">{call.initiator_id === user.id ? "Outgoing" : "Incoming"}</span></div>)}
      </section>
    </div>
  );
}
