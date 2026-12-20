import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { KeyRound, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { BrandLogo } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { pageMeta } from "@/lib/metadata";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/reset-password")({
  head: () => ({ meta: pageMeta("Choose a new password", "Securely reset your Connective Cloud account password.") }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => { if (event === "PASSWORD_RECOVERY") setReady(true); });
    if (window.location.hash.includes("type=recovery")) setReady(true);
    return () => data.subscription.unsubscribe();
  }, []);
  async function updatePassword(event: FormEvent) {
    event.preventDefault();
    if (password.length < 8 || password !== confirm) { toast.error("Use at least 8 characters and make both passwords match"); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) { toast.error("Could not update your password", { description: error.message }); return; }
    toast.success("Password updated");
    await navigate({ to: "/app", replace: true });
  }
  return <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background p-5"><div className="cloud-scene"><div className="cloud-grid" /></div><div className="relative w-full max-w-md rounded-3xl border bg-card p-8 shadow-2xl"><BrandLogo /><div className="mt-10 flex size-12 items-center justify-center rounded-2xl bg-accent text-primary"><KeyRound /></div><h1 className="mt-5 font-display text-3xl font-bold tracking-tight">Choose a new password</h1>{ready ? <form onSubmit={updatePassword} className="mt-7 space-y-4"><div className="space-y-2"><Label htmlFor="new-password">New password</Label><Input id="new-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} /></div><div className="space-y-2"><Label htmlFor="confirm-new-password">Confirm new password</Label><Input id="confirm-new-password" type="password" autoComplete="new-password" minLength={8} required value={confirm} onChange={(event) => setConfirm(event.target.value)} /></div><Button type="submit" className="w-full" disabled={busy}>{busy ? <LoaderCircle className="animate-spin" /> : <KeyRound />}Update password</Button></form> : <div className="mt-5"><p className="text-sm leading-6 text-muted-foreground">Open this page from the recovery link in your email. The secure recovery session is required before you can set a new password.</p><Button asChild variant="outline" className="mt-6"><Link to="/auth" search={{ mode: "forgot" }}>Request a recovery link</Link></Button></div>}</div></main>;
}
