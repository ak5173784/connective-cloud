import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Bot, ChevronRight, Hash, LockKeyhole, MessageCircleMore, Phone, Play, ShieldCheck, Sparkles, UsersRound, Video } from "lucide-react";
import { BrandLogo, BrandMark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { pageMeta } from "@/lib/metadata";

export const Route = createFileRoute("/")({
  head: () => ({ meta: pageMeta("One Cloud. Every Connection.", "Chats, calls, communities, and AI — together in one secure, beautifully connected workspace.") }),
  component: WelcomePage,
});

function WelcomePage() {
  return (
    <main className="relative min-h-screen overflow-hidden bg-background">
      <div className="cloud-scene"><div className="cloud-grid" /><div className="cloud-orb -left-24 top-36 size-72" /><div className="cloud-orb right-[8%] top-[8%] size-56 [animation-delay:-4s]" /><div className="cloud-orb bottom-[-8%] left-[45%] size-96 [animation-delay:-8s]" /></div>
      <header className="relative mx-auto flex h-24 max-w-7xl items-center justify-between px-5 sm:px-8">
        <Link to="/" aria-label="Connective Cloud home"><BrandLogo /></Link>
        <nav className="flex items-center gap-2" aria-label="Account">
          <Button asChild variant="ghost" className="hidden sm:inline-flex"><Link to="/auth" search={{ mode: "sign-in" }}>Log in</Link></Button>
          <Button asChild className="rounded-xl"><Link to="/auth" search={{ mode: "sign-up" }}>Sign up<ArrowRight /></Link></Button>
        </nav>
      </header>

      <section className="relative mx-auto grid max-w-7xl items-center gap-14 px-5 pb-20 pt-12 sm:px-8 lg:min-h-[calc(100vh-6rem)] lg:grid-cols-[1.05fr_0.95fr] lg:pb-24 lg:pt-4">
        <div className="max-w-2xl">
          <div className="inline-flex items-center gap-2 rounded-full border bg-glass px-3.5 py-2 text-xs font-semibold text-muted-foreground shadow-sm backdrop-blur-xl"><span className="size-2 rounded-full bg-success signal-dot" />Your world, connected in real time</div>
          <h1 className="mt-7 text-balance font-display text-[clamp(3.2rem,7vw,6.2rem)] font-extrabold leading-[0.97] tracking-[-0.065em] text-foreground">Every connection.<br /><span className="text-primary">One cloud.</span></h1>
          <p className="mt-7 max-w-xl text-balance text-lg leading-8 text-muted-foreground sm:text-xl">Your chats, calls, communities, and AI — all in one place. Thoughtfully connected, securely yours.</p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg" className="h-13 rounded-2xl px-6 text-base shadow-xl shadow-primary/20"><Link to="/auth" search={{ mode: "sign-up" }}>Welcome to Connective Cloud<ArrowRight /></Link></Button>
            <Button asChild size="lg" variant="outline" className="h-13 rounded-2xl bg-glass px-6 text-base backdrop-blur-xl"><Link to="/auth" search={{ mode: "phone" }}><Phone />Continue with Phone Number</Link></Button>
          </div>
          <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-muted-foreground"><span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-4 text-success" />Privacy by choice</span><span className="inline-flex items-center gap-1.5"><LockKeyhole className="size-4 text-primary" />Optional device encryption</span><span>No fake connections</span></div>
        </div>

        <div className="relative mx-auto w-full max-w-[520px] lg:mx-0">
          <div className="absolute inset-8 rounded-full bg-primary/20 blur-3xl" />
          <div className="glass-panel relative aspect-[1/1.02] overflow-hidden rounded-[2.5rem] p-7 sm:p-10">
            <div className="absolute left-1/2 top-1/2 size-56 -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/20" />
            <div className="absolute left-1/2 top-1/2 size-80 -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/10" />
            <div className="absolute left-1/2 top-1/2 size-[26rem] -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/5" />
            <svg className="absolute inset-0 size-full" viewBox="0 0 500 510" fill="none" aria-hidden="true"><path d="M250 255 105 128M250 255 397 132M250 255 100 374M250 255 402 379" stroke="var(--primary)" stroke-opacity=".25" stroke-width="1.5" stroke-dasharray="5 8" /></svg>
            <div className="absolute left-1/2 top-1/2 flex size-28 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-[2rem] bg-card shadow-2xl shadow-primary/25"><BrandMark className="size-20" /></div>
            <ConnectionNode className="left-[8%] top-[15%]" icon={<MessageCircleMore />} label="Chats" detail="Real time" />
            <ConnectionNode className="right-[7%] top-[16%]" icon={<UsersRound />} label="Communities" detail="Built together" />
            <ConnectionNode className="bottom-[14%] left-[7%]" icon={<Video />} label="Calls" detail="Face to face" />
            <ConnectionNode className="bottom-[13%] right-[6%]" icon={<Bot />} label="AI assistant" detail="On your terms" />
            <div className="absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border bg-card/90 px-4 py-2 text-[11px] font-semibold text-muted-foreground shadow-lg"><Sparkles className="size-3.5 text-primary" />One identity. Endless possibility.</div>
          </div>
        </div>
      </section>

      <section className="relative border-t bg-card/60 backdrop-blur-xl">
        <div className="mx-auto grid max-w-7xl gap-px px-5 sm:grid-cols-3 sm:px-8">
          <Feature icon={<Hash />} title="Communities, organized" text="Custom spaces, channels, roles, and announcements." />
          <Feature icon={<Play />} title="Conversations, alive" text="Real-time messages, attachments, voice notes, and calls." />
          <Feature icon={<Bot />} title="AI, with boundaries" text="Assistance that never trains on private chats by default." />
        </div>
      </section>
    </main>
  );
}

function ConnectionNode({ icon, label, detail, className }: { icon: React.ReactNode; label: string; detail: string; className?: string }) {
  return <div className={`absolute rounded-2xl border bg-card/90 p-3.5 shadow-xl shadow-primary/10 backdrop-blur-xl sm:p-4 ${className ?? ""}`}><div className="flex size-9 items-center justify-center rounded-xl bg-accent text-primary [&_svg]:size-4">{icon}</div><p className="mt-2.5 text-xs font-bold sm:text-sm">{label}</p><p className="mt-0.5 text-[10px] text-muted-foreground sm:text-xs">{detail}</p></div>;
}

function Feature({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return <div className="flex gap-4 py-8 sm:px-6"><div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-primary [&_svg]:size-5">{icon}</div><div><h2 className="text-sm font-bold">{title}</h2><p className="mt-1.5 text-xs leading-5 text-muted-foreground">{text}</p></div><ChevronRight className="ml-auto hidden size-4 self-center text-muted-foreground xl:block" /></div>;
}
