import { useState } from "react";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Heart, MessageCircleMore, Search, UserRoundPlus } from "lucide-react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/user-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAppUser } from "@/hooks/use-app-user";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

const routeApi = getRouteApi("/_authenticated/app/contacts");
type ProfileRow = Database["public"]["Tables"]["profiles"]["Row"];
const tabs = ["all", "favorites", "requests", "discover"];

export function ContactsWorkspace() {
  const user = useAppUser();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { q, tab } = routeApi.useSearch();
  const activeTab = tabs.includes(tab) ? tab : "all";
  const [busy, setBusy] = useState("");
  const contacts = useQuery({
    queryKey: ["contacts", user.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("contacts").select("*").eq("owner_id", user.id).order("created_at", { ascending: false });
      if (error) throw error;
      const ids = data.map((item) => item.contact_user_id).filter((id): id is string => Boolean(id));
      let profiles: ProfileRow[] = [];
      if (ids.length) {
        const { data: rows, error: profilesError } = await supabase.from("profiles").select("*").in("id", ids);
        if (profilesError) throw profilesError;
        profiles = rows;
      }
      const profileMap = new Map(profiles.map((profile) => [profile.id, profile]));
      return data.map((contact) => ({ ...contact, profile: contact.contact_user_id ? profileMap.get(contact.contact_user_id) : undefined }));
    },
  });
  const requests = useQuery({
    queryKey: ["friend-requests", user.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("friend_requests").select("*").or(`sender_id.eq.${user.id},recipient_id.eq.${user.id}`).order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return data;
    },
  });
  const clean = q.trim();
  const discovery = useQuery({
    queryKey: ["contact-discovery", clean],
    enabled: activeTab === "discover" && clean.length >= 2,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("search_profiles", { search_query: clean });
      if (error) throw error;
      return data;
    },
  });

  async function run(key: string, action: () => Promise<void>, success?: string) {
    setBusy(key);
    try {
      await action();
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["contacts", user.id] }), queryClient.invalidateQueries({ queryKey: ["friend-requests", user.id] })]);
      if (success) toast.success(success);
    } catch (error) {
      toast.error("Action could not be completed", { description: error instanceof Error ? error.message : "Please try again." });
    } finally {
      setBusy("");
    }
  }

  function addContact(person: { id: string; full_name: string }) {
    void run(`add-${person.id}`, async () => {
      const { error } = await supabase.from("contacts").insert({ owner_id: user.id, contact_user_id: person.id, display_name: person.full_name });
      if (error) throw error;
    }, "Contact added");
  }

  function sendRequest(personId: string) {
    void run(`request-${personId}`, async () => {
      const { error } = await supabase.from("friend_requests").insert({ sender_id: user.id, recipient_id: personId });
      if (error) throw error;
    }, "Connection request sent");
  }

  function openConversation(personId: string) {
    void run(`message-${personId}`, async () => {
      const { data, error } = await supabase.rpc("create_direct_conversation", { target_user_id: personId });
      if (error) throw error;
      await navigate({ to: "/app/chats", search: { conversation: data } });
    });
  }

  const visibleContacts = (contacts.data ?? []).filter((contact) => {
    if (activeTab === "favorites" && !contact.favorite) return false;
    if (!clean || activeTab === "discover") return true;
    return `${contact.display_name} ${contact.profile?.username ?? ""}`.toLowerCase().includes(clean.toLowerCase());
  });

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-7 lg:p-9">
      <header><p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">Your people</p><h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight">Contacts</h1><p className="mt-2 text-sm text-muted-foreground">Find members, manage connections, and start private conversations.</p></header>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div className="relative flex-1 sm:max-w-md"><Search className="absolute left-3 top-3 size-4 text-muted-foreground" /><Input value={q} onChange={(event) => void navigate({ to: "/app/contacts", search: { q: event.target.value, tab: activeTab }, replace: true })} placeholder={activeTab === "discover" ? "Search username, name, or shared phone…" : "Filter your contacts…"} className="pl-9" /></div><div className="flex gap-1 overflow-x-auto rounded-xl bg-muted p-1">{tabs.map((item) => <button key={item} onClick={() => void navigate({ to: "/app/contacts", search: { q, tab: item } })} className={`rounded-lg px-3 py-2 text-xs font-semibold capitalize ${activeTab === item ? "bg-card text-primary shadow-sm" : "text-muted-foreground"}`}>{item}</button>)}</div></div>

      {(activeTab === "all" || activeTab === "favorites") && <section className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {contacts.isLoading && <p className="text-sm text-muted-foreground">Loading contacts…</p>}
        {!contacts.isLoading && !visibleContacts.length && <div className="col-span-full rounded-2xl border bg-card px-6 py-14 text-center"><UserRoundPlus className="mx-auto size-8 text-primary" /><h2 className="mt-4 font-display text-lg font-bold">No contacts here yet</h2><p className="mt-2 text-sm text-muted-foreground">Use Discover to find someone by name or username.</p></div>}
        {visibleContacts.map((contact) => <article key={contact.id} className="rounded-2xl border bg-card p-5"><div className="flex items-center gap-3"><UserAvatar name={contact.display_name} avatarUrl={contact.profile?.avatar_url} online={contact.profile ? contact.profile.status === "available" : undefined} /><div className="min-w-0"><h2 className="truncate text-sm font-bold">{contact.display_name}</h2><p className="truncate text-xs text-muted-foreground">{contact.profile ? `@${contact.profile.username}` : contact.phone ?? "Saved contact"}</p></div></div><p className="mt-4 line-clamp-2 min-h-10 text-xs leading-5 text-muted-foreground">{contact.profile?.bio || "No bio shared."}</p><div className="mt-4 flex gap-2">{contact.contact_user_id && <Button size="sm" className="flex-1" disabled={busy === `message-${contact.contact_user_id}`} onClick={() => openConversation(contact.contact_user_id!)}><MessageCircleMore />Message</Button>}<Button size="sm" variant="outline" aria-label={contact.favorite ? "Remove favorite" : "Add favorite"} onClick={() => void run(`favorite-${contact.id}`, async () => { const { error } = await supabase.from("contacts").update({ favorite: !contact.favorite }).eq("id", contact.id).eq("owner_id", user.id); if (error) throw error; })}><Heart className={contact.favorite ? "fill-primary text-primary" : ""} /></Button></div></article>)}
      </section>}

      {activeTab === "requests" && <section className="mt-6 overflow-hidden rounded-2xl border bg-card">
        {!requests.data?.length && <div className="px-6 py-14 text-center"><UserRoundPlus className="mx-auto size-8 text-primary" /><h2 className="mt-4 font-display text-lg font-bold">No connection requests</h2></div>}
        {requests.data?.map((request) => { const incoming = request.recipient_id === user.id; return <div key={request.id} className="flex items-center gap-4 border-b p-4 last:border-0"><div className="flex size-10 items-center justify-center rounded-xl bg-accent text-primary"><UserRoundPlus className="size-5" /></div><div className="min-w-0 flex-1"><h2 className="text-sm font-bold">{incoming ? "Incoming connection request" : "Outgoing connection request"}</h2><p className="mt-1 text-xs capitalize text-muted-foreground">{request.status} · {new Date(request.created_at).toLocaleDateString()}</p></div>{incoming && request.status === "pending" && <Button size="sm" disabled={busy === request.id} onClick={() => void run(request.id, async () => { const { error } = await supabase.from("friend_requests").update({ status: "accepted", responded_at: new Date().toISOString() }).eq("id", request.id).eq("recipient_id", user.id); if (error) throw error; }, "Connection accepted")}><Check />Accept</Button>}</div>; })}
      </section>}

      {activeTab === "discover" && <section className="mt-6">
        {clean.length < 2 && <div className="rounded-2xl border bg-card px-6 py-14 text-center"><Search className="mx-auto size-8 text-primary" /><h2 className="mt-4 font-display text-lg font-bold">Discover members</h2><p className="mt-2 text-sm text-muted-foreground">Enter at least two characters. Phone matches respect each member’s visibility choice.</p></div>}
        {discovery.isFetching && <p className="text-sm text-muted-foreground">Searching members…</p>}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{discovery.data?.map((person) => { const existing = contacts.data?.some((contact) => contact.contact_user_id === person.id); return <article key={person.id} className="rounded-2xl border bg-card p-5"><div className="flex items-center gap-3"><UserAvatar name={person.full_name} avatarUrl={person.avatar_url} /><div className="min-w-0"><h2 className="truncate text-sm font-bold">{person.full_name}</h2><p className="truncate text-xs text-muted-foreground">@{person.username}</p></div></div><p className="mt-4 line-clamp-2 min-h-10 text-xs leading-5 text-muted-foreground">{person.bio || "No bio shared."}</p><div className="mt-4 flex flex-wrap gap-2"><Button size="sm" onClick={() => openConversation(person.id)} disabled={busy === `message-${person.id}`}><MessageCircleMore />Message</Button>{!existing && <Button size="sm" variant="outline" onClick={() => addContact(person)} disabled={busy === `add-${person.id}`}><UserRoundPlus />Add</Button>}<Button size="sm" variant="ghost" onClick={() => sendRequest(person.id)} disabled={busy === `request-${person.id}`}>Connect</Button></div></article>; })}</div>
        {clean.length >= 2 && !discovery.isFetching && !discovery.data?.length && <p className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">No accessible members matched your search.</p>}
      </section>}
    </div>
  );
}
