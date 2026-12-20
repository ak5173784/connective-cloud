import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { BrandMark } from "@/components/brand";
import { pageMeta } from "@/lib/metadata";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/auth/callback")({
  head: () => ({ meta: pageMeta("Opening your cloud", "Securely completing your Connective Cloud sign-in.") }),
  component: AuthCallback,
});

function AuthCallback() {
  const navigate = useNavigate();
  useEffect(() => {
    let active = true;
    async function complete() {
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      if (!data.session) {
        await navigate({ to: "/auth", replace: true });
        return;
      }
      const { data: consent } = await supabase.from("consents").select("user_id").eq("user_id", data.session.user.id).maybeSingle();
      await navigate({ to: consent ? "/app" : "/onboarding", replace: true });
    }
    void complete();
    return () => { active = false; };
  }, [navigate]);
  return (
    <main className="flex min-h-screen items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-5 text-center">
        <BrandMark className="size-16 animate-pulse" />
        <p className="font-medium text-foreground">Opening your cloud…</p>
        <p className="text-sm text-muted-foreground">Confirming your secure session.</p>
      </div>
    </main>
  );
}
