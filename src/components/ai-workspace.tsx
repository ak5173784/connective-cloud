import { useState } from "react";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, LoaderCircle, MessageSquarePlus, Send, Sparkles, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAppUser } from "@/hooks/use-app-user";
import { supabase } from "@/integrations/supabase/client";
import { sendAiMessage } from "@/lib/ai.functions";

const routeApi = getRouteApi("/_authenticated/app/ai");
const suggestions = ["Help me plan my week", "Explain a difficult concept", "Improve a piece of writing"];

export function AiWorkspace() {
  const user = useAppUser();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { conversation } = routeApi.useSearch();
  const [draft, setDraft] = useState("");
  const conversations = useQuery({
    queryKey: ["ai-conversations", user.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("ai_conversations").select("*").eq("user_id", user.id).order("updated_at", { ascending: false }).limit(50);
      if (error) throw error;
      return data;
    },
  });
  const selectedId = conversation || conversations.data?.[0]?.id || "";
  const messages = useQuery({
    queryKey: ["ai-messages", selectedId],
    enabled: Boolean(selectedId),
    queryFn: async () => {
      const { data, error } = await supabase.from("ai_messages").select("*").eq("conversation_id", selectedId).order("created_at", { ascending: true }).limit(200);
      if (error) throw error;
      return data;
    },
  });
  const send = useServerFn(sendAiMessage);
  const mutation = useMutation({
    mutationFn: (input: { conversationId: string; message: string }) => send({ data: input }),
    onSuccess: async (result) => {
      setDraft("");
      if (conversation !== result.conversationId) await navigate({ to: "/app/ai", search: { conversation: result.conversationId } });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["ai-conversations", user.id] }),
        queryClient.invalidateQueries({ queryKey: ["ai-messages", result.conversationId] }),
      ]);
    },
    onError: () => toast.error("The assistant could not respond", { description: "Your message is saved. Please try again." }),
  });

  function submit() {
    const message = draft.trim();
    if (!message || mutation.isPending) return;
    mutation.mutate({ conversationId: selectedId, message });
  }

  return (
    <div className="mx-auto flex h-[calc(100vh-4rem)] max-w-7xl flex-col p-4 sm:p-6 lg:h-screen lg:p-8">
      <header className="flex items-center justify-between gap-4">
        <div><p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">Private AI workspace</p><h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight">AI Assistant</h1></div>
        <Button variant="outline" onClick={() => void navigate({ to: "/app/ai", search: { conversation: "" } })}><MessageSquarePlus />New chat</Button>
      </header>
      <div className="mt-5 grid min-h-0 flex-1 gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="hidden min-h-0 overflow-y-auto rounded-2xl border bg-card p-3 lg:block">
          <p className="px-2 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Recent conversations</p>
          {conversations.data?.length ? conversations.data.map((item) => <button key={item.id} onClick={() => void navigate({ to: "/app/ai", search: { conversation: item.id } })} className={`mt-1 w-full rounded-xl px-3 py-3 text-left text-sm font-medium ${selectedId === item.id ? "bg-accent text-primary" : "hover:bg-muted"}`}><span className="line-clamp-2">{item.title}</span></button>) : <p className="px-3 py-5 text-xs leading-5 text-muted-foreground">Your AI conversations are private to your account.</p>}
        </aside>
        <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border bg-card">
          <div className="message-scroll flex-1 overflow-y-auto p-4 sm:p-6">
            {!selectedId && !messages.data?.length ? <div className="flex h-full flex-col items-center justify-center text-center"><div className="flex size-14 items-center justify-center rounded-2xl bg-accent text-primary"><Sparkles className="size-7" /></div><h2 className="mt-5 font-display text-xl font-bold">What can I help with?</h2><p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">Ask about writing, learning, planning, translation, or code. Only this AI conversation is shared with the assistant.</p><div className="mt-6 flex flex-wrap justify-center gap-2">{suggestions.map((suggestion) => <Button key={suggestion} variant="outline" size="sm" onClick={() => setDraft(suggestion)}>{suggestion}</Button>)}</div></div> : null}
            <div className="mx-auto max-w-3xl space-y-5">
              {messages.data?.map((message) => <div key={message.id} className={`flex gap-3 ${message.role === "user" ? "justify-end" : ""}`}>{message.role !== "user" && <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-accent text-primary"><Bot className="size-4" /></div>}<div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-6 ${message.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{message.content}</div>{message.role === "user" && <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-secondary"><UserRound className="size-4" /></div>}</div>)}
              {mutation.isPending && <div className="flex items-center gap-3 text-sm text-muted-foreground"><div className="flex size-8 items-center justify-center rounded-xl bg-accent text-primary"><LoaderCircle className="size-4 animate-spin" /></div>Thinking through your request…</div>}
            </div>
          </div>
          <div className="border-t p-3 sm:p-4"><div className="mx-auto flex max-w-3xl items-end gap-2 rounded-2xl border bg-background p-2"><Textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); submit(); } }} placeholder="Message your AI assistant…" className="max-h-36 min-h-11 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0" maxLength={12000} /><Button size="icon" disabled={!draft.trim() || mutation.isPending} onClick={submit} aria-label="Send to AI">{mutation.isPending ? <LoaderCircle className="animate-spin" /> : <Send />}</Button></div><p className="mt-2 text-center text-[10px] text-muted-foreground">AI can make mistakes. Private and encrypted chats are never included.</p></div>
        </section>
      </div>
    </div>
  );
}
