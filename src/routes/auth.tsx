import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { AuthForm, type AuthMode } from "@/components/auth-form";
import { BrandLogo } from "@/components/brand";
import { pageMeta } from "@/lib/metadata";
import { ShieldCheck, Sparkles, UsersRound } from "lucide-react";

const authSearch = z.object({ mode: z.string().default("sign-in").catch("sign-in") });

export const Route = createFileRoute("/auth")({
  validateSearch: authSearch,
  head: () => ({ meta: pageMeta("Sign in", "Access your secure Connective Cloud account.") }),
  component: AuthPage,
});

function AuthPage() {
  const { mode: rawMode } = Route.useSearch();
  const navigate = useNavigate({ from: "/auth" });
  const mode: AuthMode = ["sign-in", "sign-up", "phone", "forgot"].includes(rawMode) ? rawMode as AuthMode : "sign-in";
  const setMode = (mode: AuthMode) => { void navigate({ search: { mode } }); };
  return (
    <main className="relative min-h-screen overflow-hidden bg-background lg:grid lg:grid-cols-[1.02fr_0.98fr]">
      <section className="relative hidden overflow-hidden border-r bg-nav p-12 text-nav-foreground lg:flex lg:flex-col lg:justify-between">
        <div className="cloud-scene opacity-70"><div className="cloud-grid" /><div className="cloud-orb left-[12%] top-[18%] size-64" /><div className="cloud-orb bottom-[4%] right-[4%] size-80 [animation-delay:-5s]" /></div>
        <BrandLogo className="relative [&_div]:text-nav-foreground" />
        <div className="relative max-w-lg">
          <p className="font-mono text-xs font-semibold tracking-[0.2em] text-primary-glow">ONE CLOUD. EVERY CONNECTION.</p>
          <h2 className="mt-5 font-display text-5xl font-bold leading-[1.08] tracking-[-0.05em]">Closer to the people and ideas that matter.</h2>
          <div className="mt-10 space-y-5">
            <div className="flex items-center gap-4"><div className="flex size-10 items-center justify-center rounded-xl bg-nav-foreground/10"><ShieldCheck className="size-5 text-primary-glow" /></div><p className="text-sm text-nav-foreground/75">Privacy controls designed around your choices.</p></div>
            <div className="flex items-center gap-4"><div className="flex size-10 items-center justify-center rounded-xl bg-nav-foreground/10"><UsersRound className="size-5 text-primary-glow" /></div><p className="text-sm text-nav-foreground/75">Personal conversations and thriving communities.</p></div>
            <div className="flex items-center gap-4"><div className="flex size-10 items-center justify-center rounded-xl bg-nav-foreground/10"><Sparkles className="size-5 text-primary-glow" /></div><p className="text-sm text-nav-foreground/75">An AI assistant with clear data boundaries.</p></div>
          </div>
        </div>
        <p className="relative text-xs text-nav-foreground/50">Secure sessions · Email verification · Optional device encryption</p>
      </section>
      <section className="relative flex min-h-screen items-center justify-center px-5 py-10 sm:px-10">
        <div className="cloud-scene lg:hidden"><div className="cloud-grid" /></div>
        <div className="relative w-full max-w-[500px] rounded-3xl border bg-card/90 p-6 shadow-2xl shadow-primary/5 backdrop-blur-xl sm:p-9">
          <AuthForm mode={mode} onModeChange={setMode} />
        </div>
      </section>
    </main>
  );
}
