import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const sendAiMessageInput = z.object({
  conversationId: z.string().max(80),
  message: z.string().trim().min(1).max(12_000),
});

export const sendAiMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(sendAiMessageInput)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: consent, error: consentError } = await supabase
      .from("consents")
      .select("user_id")
      .eq("user_id", userId)
      .maybeSingle();
    if (consentError) throw consentError;
    if (!consent) throw new Error("Complete privacy onboarding before using the assistant.");

    let conversationId = data.conversationId;
    if (conversationId) {
      const { data: conversation, error } = await supabase
        .from("ai_conversations")
        .select("id")
        .eq("id", conversationId)
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw error;
      if (!conversation) throw new Error("This AI conversation is unavailable.");
    } else {
      const { data: conversation, error } = await supabase
        .from("ai_conversations")
        .insert({ user_id: userId, title: data.message.slice(0, 70) })
        .select("id")
        .single();
      if (error) throw error;
      conversationId = conversation.id;
    }

    const { data: history, error: historyError } = await supabase
      .from("ai_messages")
      .select("role, content")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true })
      .limit(30);
    if (historyError) throw historyError;

    const { error: userMessageError } = await supabase.from("ai_messages").insert({
      conversation_id: conversationId,
      role: "user",
      content: data.message,
    });
    if (userMessageError) throw userMessageError;

    const transcript = [
      ...history.map((message) => `${message.role === "assistant" ? "Assistant" : "User"}: ${message.content}`),
      `User: ${data.message}`,
    ].join("\n\n");

    let answer = "";
    try {
      const { GatewayError, streamResponse } = await import("@lovable.dev/ai-gateway");
      let stream;
      try {
        stream = await streamResponse({
          model: "openai/gpt-6-astra",
          instructions: "You are Connective Cloud AI, a concise, helpful assistant for writing, learning, planning, translation, and code. Never claim to have accessed private conversations or files. Use only the AI conversation supplied here. Be honest about uncertainty.",
          input: [{ role: "user", content: transcript }],
          max_output_tokens: 2400,
        });
        for await (const event of stream) {
          if (event.type === "response.output_text.delta") answer += event.delta;
        }
      } catch (error) {
        if (error instanceof GatewayError) {
          console.error("AI gateway request failed", { code: error.code, ids: error.ids });
        } else {
          console.error("AI request failed");
        }
        throw new Error("The assistant could not respond. Your message is saved; please try again.");
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("assistant could not respond")) throw error;
      console.error("AI SDK could not be loaded");
      throw new Error("The assistant is temporarily unavailable. Your message is saved; please try again.");
    }

    if (!answer.trim()) throw new Error("The assistant returned an empty response. Please try again.");
    const { data: assistantMessage, error: assistantError } = await supabase
      .from("ai_messages")
      .insert({ conversation_id: conversationId, role: "assistant", content: answer.trim() })
      .select("*")
      .single();
    if (assistantError) throw assistantError;
    const { error: updateError } = await supabase
      .from("ai_conversations")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", conversationId)
      .eq("user_id", userId);
    if (updateError) throw updateError;

    return { conversationId, assistantMessage };
  });
