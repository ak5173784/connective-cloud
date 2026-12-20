import { useEffect, useState } from "react";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Hash, LoaderCircle, Plus, Send, Server, UsersRound, Volume2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAppUser } from "@/hooks/use-app-user";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

const routeApi = getRouteApi("/_authenticated/app/servers");
type ProfileRow = Database["public"]["Tables"]["profiles"]["Row"];

export function ServersWorkspace() {
  const user = useAppUser();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const search = routeApi.useSearch();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [channelName, setChannelName] = useState("");
  const [draft, setDraft] = useState("");
  const servers = useQuery({
    queryKey: ["servers", user.id],
    queryFn: async () => {
      const { data: memberships, error: membershipError } = await supabase.from("server_members").select("server_id").eq("user_id", user.id);
      if (membershipError) throw membershipError;
      const ids = memberships.map((item) => item.server_id);
      if (!ids.length) return [];
      const { data, error } = await supabase.from("servers").select("*").in("id", ids).order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
  const selectedServer = servers.data?.find((item) => item.id === search.server) ?? servers.data?.[0];
  const serverId = selectedServer?.id ?? "";
  const channels = useQuery({
    queryKey: ["channels", serverId],
    enabled: Boolean(serverId),
    queryFn: async () => {
      const { data, error } = await supabase.from("channels").select("*").eq("server_id", serverId).order("position", { ascending: true });
      if (error) throw error;
      return data;
    },
  });
  const selectedChannel = channels.data?.find((item) => item.id === search.channel) ?? channels.data?.[0];
  const channelId = selectedChannel?.id ?? "";
  const messages = useQuery({
    queryKey: ["channel-messages", channelId],
    enabled: Boolean(selectedChannel && selectedChannel.type !== "voice"),
    queryFn: async () => {
      const { data, error } = await supabase.from("messages").select("*").eq("channel_id", channelId).order("created_at", { ascending: true }).limit(200);
      if (error) throw error;
      const ids = [...new Set(data.map((message) => message.sender_id))];
      let profiles: ProfileRow[] = [];
      if (ids.length) {
        const { data: rows, error: profilesError } = await supabase.from("profiles").select("*").in("id", ids);
        if (profilesError) throw profilesError;
        profiles = rows;
      }
      const names = new Map(profiles.map((profile) => [profile.id, profile.full_name]));
      return data.map((message) => ({ ...message, senderName: message.sender_id === user.id ? "You" : names.get(message.sender_id) ?? "Community member" }));
    },
  });

  useEffect(() => {
    if (!channelId || selectedChannel?.type === "voice") return;
    const channel = supabase.channel(`channel-messages-${channelId}-${crypto.randomUUID()}`).on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `channel_id=eq.${channelId}` }, () => {
      void queryClient.invalidateQueries({ queryKey: ["channel-messages", channelId] });
    }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [channelId, queryClient, selectedChannel?.type]);

  const createServer = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("create_server", { server_name: name.trim(), server_description: description.trim(), public_server: false });
      if (error) throw error;
      return data;
    },
    onSuccess: async (id) => {
      setName(""); setDescription(""); setCreating(false);
      await queryClient.invalidateQueries({ queryKey: ["servers", user.id] });
      await navigate({ to: "/app/servers", search: { server: id, channel: "" } });
      toast.success("Community created");
    },
    onError: (error) => toast.error("Could not create community", { description: error.message }),
  });
  const createChannel = useMutation({
    mutationFn: async () => {
      if (!selectedServer) throw new Error("Choose a community first.");
      const { error } = await supabase.from("channels").insert({ server_id: selectedServer.id, name: channelName.trim().toLowerCase().replace(/\s+/g, "-"), description: "", type: "general", position: channels.data?.length ?? 0 });
      if (error) throw error;
    },
    onSuccess: async () => { setChannelName(""); await queryClient.invalidateQueries({ queryKey: ["channels", serverId] }); toast.success("Channel created"); },
    onError: (error) => toast.error("Could not create channel", { description: error.message }),
  });
  const send = useMutation({
    mutationFn: async (body: string) => {
      if (!selectedChannel) throw new Error("Choose a text channel first.");
      const { error } = await supabase.from("messages").insert({ channel_id: selectedChannel.id, sender_id: user.id, body, message_type: "text", encrypted: false });
      if (error) throw error;
    },
    onSuccess: async () => { setDraft(""); await queryClient.invalidateQueries({ queryKey: ["channel-messages", channelId] }); },
    onError: (error) => toast.error("Message not sent", { description: error.message }),
  });

  return (
    <div className="mx-auto flex h-[calc(100vh-4rem)] max-w-7xl flex-col p-4 sm:p-6 lg:h-screen lg:p-8">
      <header className="flex items-center justify-between"><div><p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">Your communities</p><h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight">Servers</h1></div><Button variant="outline" onClick={() => setCreating((value) => !value)}><Plus />New community</Button></header>
      {creating && <form className="mt-4 grid gap-3 rounded-2xl border bg-card p-4 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(event) => { event.preventDefault(); if (name.trim().length >= 2) createServer.mutate(); }}><Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Community name" minLength={2} maxLength={80} required /><Input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What is it for?" maxLength={240} /><Button disabled={createServer.isPending || name.trim().length < 2}>{createServer.isPending ? <LoaderCircle className="animate-spin" /> : <Plus />}Create</Button></form>}
      <div className="mt-5 grid min-h-0 flex-1 gap-4 lg:grid-cols-[220px_220px_minmax(0,1fr)]">
        <aside className="min-h-0 overflow-y-auto rounded-2xl border bg-card p-3 max-lg:max-h-36"><p className="px-2 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Communities</p>{!servers.isLoading && !servers.data?.length && <p className="p-3 text-xs leading-5 text-muted-foreground">Create a community to bring people together.</p>}{servers.data?.map((item) => <button key={item.id} onClick={() => void navigate({ to: "/app/servers", search: { server: item.id, channel: "" } })} className={`flex w-full items-center gap-3 rounded-xl p-3 text-left ${serverId === item.id ? "bg-accent text-primary" : "hover:bg-muted"}`}><div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent"><Server className="size-4" /></div><span className="truncate text-sm font-semibold">{item.name}</span></button>)}</aside>
        <aside className="min-h-0 overflow-y-auto rounded-2xl border bg-card p-3 max-lg:max-h-40"><p className="px-2 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Channels</p>{channels.data?.map((item) => <button key={item.id} onClick={() => void navigate({ to: "/app/servers", search: { server: serverId, channel: item.id } })} className={`flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm ${channelId === item.id ? "bg-accent text-primary" : "hover:bg-muted"}`}>{item.type === "voice" ? <Volume2 className="size-4" /> : <Hash className="size-4" />}<span className="truncate">{item.name}</span></button>)}{selectedServer && <form className="mt-3 flex gap-2 border-t pt-3" onSubmit={(event) => { event.preventDefault(); if (channelName.trim().length >= 2) createChannel.mutate(); }}><Input value={channelName} onChange={(event) => setChannelName(event.target.value)} placeholder="new-channel" minLength={2} maxLength={60} className="h-9 text-xs" /><Button size="icon-sm" variant="ghost" disabled={createChannel.isPending || channelName.trim().length < 2} aria-label="Create channel"><Plus /></Button></form>}</aside>
        <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border bg-card">
          {selectedChannel ? <><div className="border-b p-4"><h2 className="flex items-center gap-2 text-sm font-bold">{selectedChannel.type === "voice" ? <Volume2 className="size-4 text-primary" /> : <Hash className="size-4 text-primary" />}{selectedChannel.name}</h2><p className="mt-1 text-xs text-muted-foreground">{selectedChannel.description || `${selectedServer?.name ?? "Community"} channel`}</p></div>{selectedChannel.type === "voice" ? <div className="flex flex-1 flex-col items-center justify-center p-8 text-center"><Volume2 className="size-9 text-primary" /><h3 className="mt-4 font-display text-lg font-bold">Voice is not connected yet</h3><p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">This channel is saved, but the app will not simulate a live audio room.</p></div> : <><div className="message-scroll flex-1 overflow-y-auto p-4 sm:p-6">{!messages.isLoading && !messages.data?.length && <div className="flex h-full flex-col items-center justify-center text-center"><UsersRound className="size-8 text-primary" /><p className="mt-3 text-sm font-semibold">Welcome to #{selectedChannel.name}</p><p className="mt-1 text-xs text-muted-foreground">Start the community conversation.</p></div>}<div className="space-y-4">{messages.data?.map((message) => <div key={message.id}><p className="text-xs font-bold">{message.senderName}<span className="ml-2 font-normal text-muted-foreground">{new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span></p><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">{message.body}</p></div>)}</div></div><form className="flex items-end gap-2 border-t p-3" onSubmit={(event) => { event.preventDefault(); const body = draft.trim(); if (body && !send.isPending) send.mutate(body); }}><Textarea value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={`Message #${selectedChannel.name}`} className="max-h-32 min-h-11 resize-none" maxLength={10000} /><Button size="icon" disabled={!draft.trim() || send.isPending} aria-label="Send channel message">{send.isPending ? <LoaderCircle className="animate-spin" /> : <Send />}</Button></form></>}</> : <div className="flex flex-1 flex-col items-center justify-center p-8 text-center"><Server className="size-9 text-primary" /><h2 className="mt-4 font-display text-lg font-bold">Choose a community channel</h2></div>}
        </section>
      </div>
    </div>
  );
}
