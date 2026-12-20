import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck, MessageCircleMore, Phone, UserRoundPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAppUser } from "@/hooks/use-app-user";
import { supabase } from "@/integrations/supabase/client";

export function NotificationsWorkspace() {
  const user = useAppUser();
  const queryClient = useQueryClient();
  const notifications = useQuery({
    queryKey: ["notifications", user.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("notifications").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return data;
    },
  });
  const markRead = useMutation({
    mutationFn: async (id?: string) => {
      let update = supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", user.id).is("read_at", null);
      if (id) update = update.eq("id", id);
      const { error } = await update;
      if (error) throw error;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["notifications", user.id] }),
        queryClient.invalidateQueries({ queryKey: ["notifications-unread", user.id] }),
      ]);
    },
    onError: () => toast.error("Could not update notifications"),
  });
  const unread = notifications.data?.filter((item) => !item.read_at).length ?? 0;

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-7 lg:p-9">
      <header className="flex items-center justify-between gap-4"><div><p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">Your activity</p><h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight">Notifications</h1><p className="mt-2 text-sm text-muted-foreground">Messages, requests, calls, and community updates.</p></div>{unread > 0 && <Button variant="outline" disabled={markRead.isPending} onClick={() => markRead.mutate(undefined)}><CheckCheck />Mark all read</Button>}</header>
      <section className="mt-7 overflow-hidden rounded-2xl border bg-card">
        {notifications.isLoading && <p className="p-8 text-center text-sm text-muted-foreground">Loading notifications…</p>}
        {notifications.error && <p className="p-8 text-center text-sm text-destructive">Notifications could not be loaded.</p>}
        {!notifications.isLoading && !notifications.data?.length && <div className="flex flex-col items-center px-6 py-16 text-center"><Bell className="size-8 text-primary" /><h2 className="mt-4 font-display text-lg font-bold">You’re all caught up</h2><p className="mt-2 text-sm text-muted-foreground">New activity will appear here.</p></div>}
        {notifications.data?.map((notification) => {
          const Icon = notification.type === "message" ? MessageCircleMore : notification.type === "friend_request" ? UserRoundPlus : notification.type.includes("call") ? Phone : Bell;
          return <button key={notification.id} disabled={Boolean(notification.read_at) || markRead.isPending} onClick={() => markRead.mutate(notification.id)} className={`flex w-full items-start gap-4 border-b p-4 text-left last:border-0 disabled:cursor-default sm:p-5 ${notification.read_at ? "bg-card" : "bg-accent/45 hover:bg-accent"}`}><div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-background text-primary"><Icon className="size-5" /></div><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><h2 className="text-sm font-bold">{notification.title}</h2>{!notification.read_at && <span className="size-2 rounded-full bg-primary" aria-label="Unread" />}</div><p className="mt-1 text-sm leading-6 text-muted-foreground">{notification.body}</p><p className="mt-2 text-[11px] text-muted-foreground">{new Date(notification.created_at).toLocaleString()}</p></div>{!notification.read_at && <span className="shrink-0 text-xs font-semibold text-primary">Mark read</span>}</button>;
        })}
      </section>
    </div>
  );
}
