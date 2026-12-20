import { useEffect, useState } from "react";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, LockKeyhole, MessageCircleMore, Plus, Send } from "lucide-react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/user-avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAppUser } from "@/hooks/use-app-user";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { decryptTextFromPeer, encryptTextForPeer, ensureEncryptionKey } from "@/lib/encryption";

const routeApi = getRouteApi("/_authenticated/app/chats");
type ProfileRow = Database["public"]["Tables"]["profiles"]["Row"];

export function ChatsWorkspace() {
  const user = useAppUser();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { conversation } = routeApi.useSearch();
  const [draft, setDraft] = useState("");
  const conversations = useQuery({
    queryKey: ["conversations", user.id],
    queryFn: async () => {
      const { data: memberships, error: membershipError } = await supabase.from("conversation_members").select("conversation_id").eq("user_id", user.id);
      if (membershipError) throw membershipError;
      const ids = memberships.map((item) => item.conversation_id);
      if (!ids.length) return [];
      const [{ data: rows, error }, { data: members, error: membersError }] = await Promise.all([
        supabase.from("conversations").select("*").in("id", ids).order("updated_at", { ascending: false }),
        supabase.from("conversation_members").select("conversation_id, user_id").in("conversation_id", ids),
      ]);
      if (error) throw error;
      if (membersError) throw membersError;
      const profileIds = [...new Set((members ?? []).map((member) => member.user_id).filter((id) => id !== user.id))];
      let profiles: ProfileRow[] = [];
      if (profileIds.length) {
        const { data, error: profilesError } = await supabase.from("profiles").select("*").in("id", profileIds);
        if (profilesError) throw profilesError;
        profiles = data;
      }
      const profileMap = new Map(profiles.map((profile) => [profile.id, profile]));
      return rows.map((item) => {
        const peer = item.type === "direct" ? (members ?? []).find((member) => member.conversation_id === item.id && member.user_id !== user.id) : undefined;
        const peerProfile = peer ? profileMap.get(peer.user_id) : undefined;
        return { ...item, displayTitle: item.type === "direct" ? peerProfile?.full_name ?? "Direct conversation" : item.title ?? "Group conversation", displayAvatar: item.type === "direct" ? peerProfile?.avatar_url : item.avatar_url, peerId: peer?.user_id ?? null };
      });
    },
  });
  const selected = conversations.data?.find((item) => item.id === conversation) ?? conversations.data?.[0];
  const selectedId = selected?.id ?? "";
  const messages = useQuery({
    queryKey: ["messages", selectedId],
    enabled: Boolean(selected),
    queryFn: async () => {
      if (!selected) return [];
      const { data, error } = await supabase.from("messages").select("*").eq("conversation_id", selected.id).order("created_at", { ascending: true }).limit(200);
      if (error) throw error;
      return Promise.all(data.map(async (message) => {
        if (!message.encrypted) return { ...message, displayBody: message.body };
        if (!message.encryption_iv) return { ...message, displayBody: "Encrypted message unavailable" };
        const peerId = message.sender_id === user.id ? selected.peerId : message.sender_id;
        if (!peerId) return { ...message, displayBody: "Encrypted message unavailable" };
        try {
          return { ...message, displayBody: await decryptTextFromPeer(user.id, peerId, message.body, message.encryption_iv) };
        } catch {
          return { ...message, displayBody: "Encrypted message unavailable on this device" };
        }
      }));
    },
  });

  useEffect(() => {
    if (!selectedId) return;
    const channel = supabase.channel(`conversation-${selectedId}-${crypto.randomUUID()}`).on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${selectedId}` }, () => {
      void queryClient.invalidateQueries({ queryKey: ["messages", selectedId] });
    }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [queryClient, selectedId]);

  useEffect(() => {
    if (!selectedId || !messages.data) return;
    void supabase.from("conversation_members").update({ last_read_at: new Date().toISOString() }).eq("conversation_id", selectedId).eq("user_id", user.id);
  }, [messages.data, selectedId, user.id]);

  const send = useMutation({
    mutationFn: async (body: string) => {
      if (!selected) throw new Error("Choose a conversation first.");
      let payload = { body, encrypted: false, encryption_iv: null as string | null };
      if (selected.encryption_required) {
        if (!selected.peerId) throw new Error("The other member is unavailable.");
        await ensureEncryptionKey(user.id);
        const encrypted = await encryptTextForPeer(user.id, selected.peerId, body);
        payload = { body: encrypted.body, encrypted: true, encryption_iv: encrypted.iv };
      }
      const { error } = await supabase.from("messages").insert({ conversation_id: selected.id, sender_id: user.id, body: payload.body, message_type: "text", encrypted: payload.encrypted, encryption_iv: payload.encryption_iv });
      if (error) throw error;
    },
    onSuccess: async () => {
      setDraft("");
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["messages", selectedId] }), queryClient.invalidateQueries({ queryKey: ["conversations", user.id] })]);
    },
    onError: (error) => toast.error("Message not sent", { description: error instanceof Error ? error.message : "Please try again." }),
  });

  function submit() {
    const body = draft.trim();
    if (body && !send.isPending) send.mutate(body);
  }

  return (
    <div className="mx-auto flex h-[calc(100vh-4rem)] max-w-7xl flex-col p-4 sm:p-6 lg:h-screen lg:p-8">
      <header className="flex items-center justify-between"><div><p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">Your conversations</p><h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight">Chats</h1></div><Button asChild variant="outline"><Link to="/app/contacts" search={{ q: "", tab: "discover" }}><Plus />New conversation</Link></Button></header>
      <div className="mt-5 grid min-h-0 flex-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="min-h-0 overflow-y-auto rounded-2xl border bg-card p-3 max-lg:max-h-44">
          {conversations.isLoading && <p className="p-4 text-sm text-muted-foreground">Loading conversations…</p>}
          {!conversations.isLoading && !conversations.data?.length && <div className="p-4 text-sm leading-6 text-muted-foreground">Find someone to begin your first conversation.</div>}
          {conversations.data?.map((item) => <button key={item.id} onClick={() => void navigate({ to: "/app/chats", search: { conversation: item.id } })} className={`flex w-full items-center gap-3 rounded-xl p-3 text-left ${selectedId === item.id ? "bg-accent" : "hover:bg-muted"}`}><UserAvatar name={item.displayTitle} avatarUrl={item.displayAvatar} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{item.displayTitle}</p><p className="mt-1 flex items-center gap-1 text-[11px] capitalize text-muted-foreground">{item.encryption_required && <LockKeyhole className="size-3" />}{item.type}</p></div></button>)}
        </aside>
        <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border bg-card">
          {selected ? <>
            <div className="flex items-center gap-3 border-b p-4"><UserAvatar name={selected.displayTitle} avatarUrl={selected.displayAvatar} /><div><h2 className="text-sm font-bold">{selected.displayTitle}</h2><p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">{selected.encryption_required ? <><LockKeyhole className="size-3" />End-to-end encrypted on enrolled devices</> : "Standard conversation"}</p></div></div>
            <div className="message-scroll chat-wallpaper flex-1 overflow-y-auto p-4 sm:p-6">
              {messages.isLoading && <div className="flex h-full items-center justify-center"><LoaderCircle className="size-6 animate-spin text-primary" /></div>}
              {!messages.isLoading && !messages.data?.length && <div className="flex h-full flex-col items-center justify-center text-center"><MessageCircleMore className="size-8 text-primary" /><p className="mt-3 text-sm font-semibold">Start the conversation</p><p className="mt-1 text-xs text-muted-foreground">Your first message will appear here.</p></div>}
              <div className="space-y-3">{messages.data?.map((message) => <div key={message.id} className={`flex ${message.sender_id === user.id ? "justify-end" : "justify-start"}`}><div className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-6 ${message.sender_id === user.id ? "bg-primary text-primary-foreground" : "border bg-card"}`}><p className="whitespace-pre-wrap break-words">{message.displayBody}</p><p className={`mt-1 text-[10px] ${message.sender_id === user.id ? "text-primary-foreground/65" : "text-muted-foreground"}`}>{new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p></div></div>)}</div>
            </div>
            <form className="flex items-end gap-2 border-t p-3" onSubmit={(event) => { event.preventDefault(); submit(); }}><Textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); submit(); } }} placeholder="Write a message…" className="max-h-32 min-h-11 resize-none" maxLength={10000} /><Button type="submit" size="icon" disabled={!draft.trim() || send.isPending} aria-label="Send message">{send.isPending ? <LoaderCircle className="animate-spin" /> : <Send />}</Button></form>
          </> : <div className="flex flex-1 flex-col items-center justify-center p-8 text-center"><MessageCircleMore className="size-9 text-primary" /><h2 className="mt-4 font-display text-lg font-bold">Choose a conversation</h2><p className="mt-2 text-sm text-muted-foreground">Or find someone new to connect with.</p></div>}
        </section>
      </div>
    </div>
  );
}
