import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Bot, FileText, Hash, LoaderCircle, MessageCircle, Search, Server, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { supabase } from "@/integrations/supabase/client";
import { useAppUser } from "@/hooks/use-app-user";

export function GlobalSearch({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const user = useAppUser();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const clean = query.trim();
  const results = useQuery({
    queryKey: ["global-search", clean],
    enabled: open && clean.length >= 2,
    queryFn: async () => {
      const pattern = `%${clean}%`;
      const [people, messages, servers, channels] = await Promise.all([
        supabase.rpc("search_profiles", { search_query: clean }),
        supabase.from("messages").select("id, body, conversation_id, channel_id, created_at").eq("encrypted", false).ilike("body", pattern).limit(20),
        supabase.from("servers").select("id, name, description, icon_url").ilike("name", pattern).limit(20),
        supabase.from("channels").select("id, name, server_id, type").ilike("name", pattern).limit(20),
      ]);
      const error = people.error ?? messages.error ?? servers.error ?? channels.error;
      if (error) throw error;
      return { people: people.data ?? [], messages: messages.data ?? [], servers: servers.data ?? [], channels: channels.data ?? [] };
    },
  });

  async function recordSearch(resultType: string) {
    await supabase.from("search_history").insert({ user_id: user.id, query: clean, result_type: resultType });
  }

  async function openPerson(id: string) {
    const { data, error } = await supabase.rpc("create_direct_conversation", { target_user_id: id });
    if (error) { toast.error(error.message); return; }
    await recordSearch("person");
    onOpenChange(false);
    await navigate({ to: "/app/chats", search: { conversation: data } });
  }

  async function openMessage(conversationId: string | null, channelId: string | null) {
    await recordSearch("message");
    onOpenChange(false);
    if (conversationId) await navigate({ to: "/app/chats", search: { conversation: conversationId } });
    else if (channelId) {
      const { data } = await supabase.from("channels").select("server_id").eq("id", channelId).single();
      if (data) await navigate({ to: "/app/servers", search: { server: data.server_id, channel: channelId } });
    }
  }

  const people = results.data?.people ?? [];
  const messages = results.data?.messages ?? [];
  const servers = results.data?.servers ?? [];
  const channels = results.data?.channels ?? [];
  const empty = results.data && people.length + messages.length + servers.length + channels.length === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[12%] max-w-2xl translate-y-0 gap-0 overflow-hidden rounded-2xl p-0">
        <DialogHeader className="sr-only"><DialogTitle>Global search</DialogTitle><DialogDescription>Search contacts, messages, servers, channels, and files you can access.</DialogDescription></DialogHeader>
        <div className="flex items-center gap-3 border-b px-5"><Search className="size-5 text-muted-foreground" /><Input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search your cloud…" className="h-15 border-0 bg-transparent px-0 text-base shadow-none focus-visible:ring-0" /><Button variant="ghost" size="icon-sm" onClick={() => onOpenChange(false)} aria-label="Close search"><X /></Button></div>
        <div className="flex gap-2 overflow-x-auto border-b px-4 py-3">{["all", "people", "messages", "servers", "channels"].map((item) => <button key={item} onClick={() => setFilter(item)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize ${filter === item ? "bg-accent text-primary" : "text-muted-foreground"}`}>{item}</button>)}</div>
        <div className="max-h-[55vh] min-h-56 overflow-y-auto p-3">
          {clean.length < 2 && <div className="flex h-52 flex-col items-center justify-center text-center"><Search className="size-8 text-muted-foreground/50" /><p className="mt-4 text-sm font-semibold">Find anything in your cloud</p><p className="mt-1 max-w-xs text-xs leading-5 text-muted-foreground">Search usernames, exact permitted phone numbers, unencrypted messages, servers, and channels. Encrypted content stays outside server search.</p></div>}
          {results.isFetching && clean.length >= 2 && <div className="flex h-52 items-center justify-center"><LoaderCircle className="size-6 animate-spin text-primary" /></div>}
          {empty && <div className="flex h-52 flex-col items-center justify-center"><Search className="size-7 text-muted-foreground/50" /><p className="mt-3 text-sm font-semibold">No accessible results</p><p className="mt-1 text-xs text-muted-foreground">Try a different name, username, or phrase.</p></div>}
          {!results.isFetching && (filter === "all" || filter === "people") && people.length > 0 && <ResultGroup label="People">{people.map((person) => <button key={person.id} onClick={() => void openPerson(person.id)} className="flex w-full items-center gap-3 rounded-xl p-3 text-left hover:bg-accent"><UserAvatar name={person.full_name} avatarUrl={person.avatar_url} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{person.full_name}</p><p className="truncate text-xs text-muted-foreground">@{person.username}</p></div><MessageCircle className="size-4 text-primary" /></button>)}</ResultGroup>}
          {!results.isFetching && (filter === "all" || filter === "messages") && messages.length > 0 && <ResultGroup label="Messages">{messages.map((message) => <button key={message.id} onClick={() => void openMessage(message.conversation_id, message.channel_id)} className="flex w-full items-center gap-3 rounded-xl p-3 text-left hover:bg-accent"><div className="flex size-9 items-center justify-center rounded-xl bg-accent text-primary"><FileText className="size-4" /></div><div className="min-w-0"><p className="truncate text-sm">{message.body}</p><p className="mt-1 text-xs text-muted-foreground">{new Date(message.created_at).toLocaleDateString()}</p></div></button>)}</ResultGroup>}
          {!results.isFetching && (filter === "all" || filter === "servers") && servers.length > 0 && <ResultGroup label="Servers">{servers.map((server) => <button key={server.id} onClick={() => { void recordSearch("server"); onOpenChange(false); void navigate({ to: "/app/servers", search: { server: server.id } }); }} className="flex w-full items-center gap-3 rounded-xl p-3 text-left hover:bg-accent"><div className="flex size-9 items-center justify-center rounded-xl bg-accent text-primary"><Server className="size-4" /></div><div><p className="text-sm font-semibold">{server.name}</p><p className="text-xs text-muted-foreground">{server.description || "Community server"}</p></div></button>)}</ResultGroup>}
          {!results.isFetching && (filter === "all" || filter === "channels") && channels.length > 0 && <ResultGroup label="Channels">{channels.map((channel) => <button key={channel.id} onClick={() => { void recordSearch("channel"); onOpenChange(false); void navigate({ to: "/app/servers", search: { server: channel.server_id, channel: channel.id } }); }} className="flex w-full items-center gap-3 rounded-xl p-3 text-left hover:bg-accent"><Hash className="size-4 text-primary" /><span className="text-sm font-medium">{channel.name}</span><span className="ml-auto text-xs capitalize text-muted-foreground">{channel.type}</span></button>)}</ResultGroup>}
        </div>
        <div className="border-t bg-muted/50 px-5 py-3 text-[11px] text-muted-foreground"><Bot className="mr-1 inline size-3.5" />AI never searches encrypted private content.</div>
      </DialogContent>
    </Dialog>
  );
}

function ResultGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return <section className="mb-3"><h3 className="px-3 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{label}</h3>{children}</section>;
}
