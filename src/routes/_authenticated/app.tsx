import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { AppUserProvider } from "@/hooks/use-app-user";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/app")({
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });
    const { data: consent } = await supabase.from("consents").select("user_id").eq("user_id", data.user.id).maybeSingle();
    if (!consent) throw redirect({ to: "/onboarding" });
  },
  component: AppLayout,
});

function AppLayout() {
  const { authUser } = Route.useRouteContext();
  return <AppUserProvider user={authUser}><AppShell><Outlet /></AppShell></AppUserProvider>;
}
