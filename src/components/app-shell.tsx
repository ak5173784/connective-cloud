import { useState, type ReactNode } from "react";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Bot, ChevronDown, ContactRound, Home, LogOut, Menu, MessageCircleMore, Moon, Phone, Search, Server, Settings, Sun, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { BrandLogo, BrandMark } from "@/components/brand";
import { GlobalSearch } from "@/components/global-search";
import { UserAvatar } from "@/components/user-avatar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useAppUser } from "@/hooks/use-app-user";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

const navigation = [
  { to: "/app", label: "Home", icon: Home, exact: true },
  { to: "/app/chats", label: "Chats", icon: MessageCircleMore },
  { to: "/app/calls", label: "Calls", icon: Phone },
  { to: "/app/contacts", label: "Contacts", icon: ContactRound },
  { to: "/app/servers", label: "Servers", icon: Server },
  { to: "/app/ai", label: "AI Assistant", icon: Bot },
  { to: "/app/notifications", label: "Notifications", icon: Bell },
  { to: "/app/settings", label: "Settings", icon: Settings },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const user = useAppUser();
  const router = useRouter();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [light, setLight] = useState(() => !document.documentElement.classList.contains("dark"));
  const { data: profile } = useQuery({
    queryKey: ["profile", user.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("*").eq("id", user.id).single();
      if (error) throw error;
      return data;
    },
  });
  const { data: unread = 0 } = useQuery({
    queryKey: ["notifications-unread", user.id],
    queryFn: async () => {
      const { count, error } = await supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user.id).is("read_at", null);
      if (error) throw error;
      return count ?? 0;
    },
  });

  function toggleTheme() {
    const next = !light;
    setLight(next);
    document.documentElement.classList.toggle("dark", !next);
    localStorage.setItem("connective-theme", next ? "light" : "dark");
    void supabase.from("user_settings").update({ theme: next ? "light" : "dark" }).eq("user_id", user.id).then(({ error }) => { if (error) toast.error(error.message); });
  }

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
    await router.invalidate();
  }

  const displayName = profile?.full_name ?? user.user_metadata["full_name"] ?? "Your account";
  return (
    <div className="min-h-screen bg-background">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r bg-sidebar lg:flex">
        <div className="flex h-20 items-center px-5"><Link to="/app"><BrandLogo /></Link></div>
        <div className="px-4"><button onClick={() => setSearchOpen(true)} className="flex h-11 w-full items-center gap-3 rounded-xl border bg-card px-3.5 text-sm text-muted-foreground shadow-sm transition-colors hover:border-primary/40 hover:text-foreground"><Search className="size-4" /><span>Search your cloud</span><kbd className="ml-auto rounded-md bg-muted px-1.5 py-0.5 font-mono text-[9px]">⌘ K</kbd></button></div>
        <nav className="mt-6 flex-1 space-y-1 px-3" aria-label="Main navigation">{navigation.map(({ to, label, icon: Icon, ...item }) => <Link key={to} to={to} activeOptions={{ exact: "exact" in item && item.exact }} activeProps={{ className: "bg-accent text-primary" }} inactiveProps={{ className: "text-muted-foreground hover:bg-accent/60 hover:text-foreground" }} className="flex h-11 items-center gap-3 rounded-xl px-3.5 text-sm font-semibold transition-colors"><Icon className="size-[18px]" />{label}{label === "Notifications" && unread > 0 && <span className="ml-auto rounded-full bg-primary px-2 py-0.5 text-[10px] text-primary-foreground">{unread > 99 ? "99+" : unread}</span>}</Link>)}</nav>
        <div className="p-4"><div className="rounded-2xl border bg-card p-3"><DropdownMenu><DropdownMenuTrigger className="flex w-full items-center gap-3 text-left"><UserAvatar name={displayName} avatarUrl={profile?.avatar_url} online /><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{displayName}</p><p className="truncate text-xs text-muted-foreground">@{profile?.username ?? "member"}</p></div><ChevronDown className="size-4 text-muted-foreground" /></DropdownMenuTrigger><DropdownMenuContent align="end" className="w-56"><DropdownMenuLabel>My cloud</DropdownMenuLabel><DropdownMenuSeparator /><DropdownMenuItem onClick={() => void navigate({ to: "/app/settings" })}><Settings />Account settings</DropdownMenuItem><DropdownMenuItem onClick={toggleTheme}>{light ? <Moon /> : <Sun />}{light ? "Dark mode" : "Light mode"}</DropdownMenuItem><DropdownMenuSeparator /><DropdownMenuItem onClick={() => void signOut()} className="text-destructive"><LogOut />Sign out</DropdownMenuItem></DropdownMenuContent></DropdownMenu></div></div>
      </aside>

      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b bg-glass px-4 backdrop-blur-xl lg:hidden"><Link to="/app"><BrandMark className="size-9" /></Link><div className="flex items-center gap-1"><Button variant="ghost" size="icon" onClick={() => setSearchOpen(true)} aria-label="Search"><Search /></Button><Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="Toggle theme">{light ? <Moon /> : <Sun />}</Button><Sheet open={mobileOpen} onOpenChange={setMobileOpen}><SheetTrigger asChild><Button variant="ghost" size="icon" aria-label="Open menu"><Menu /></Button></SheetTrigger><SheetContent className="w-80"><SheetHeader><SheetTitle><BrandLogo /></SheetTitle><SheetDescription>One Cloud. Every Connection.</SheetDescription></SheetHeader><nav className="mt-6 space-y-1">{navigation.map(({ to, label, icon: Icon }) => <Link key={to} to={to} onClick={() => setMobileOpen(false)} className="flex h-12 items-center gap-3 rounded-xl px-3 text-sm font-semibold text-muted-foreground hover:bg-accent hover:text-primary"><Icon className="size-5" />{label}{label === "Notifications" && unread > 0 && <span className="ml-auto rounded-full bg-primary px-2 text-xs text-primary-foreground">{unread}</span>}</Link>)}</nav><Button variant="outline" className="mt-6 w-full" onClick={() => void signOut()}><LogOut />Sign out</Button></SheetContent></Sheet></div></header>

      <main className="min-h-screen pb-20 lg:pb-0 lg:pl-64">{children}</main>
      <nav className="fixed inset-x-0 bottom-0 z-30 grid h-18 grid-cols-5 border-t bg-glass backdrop-blur-xl lg:hidden" aria-label="Mobile navigation">{navigation.slice(1, 5).map(({ to, label, icon: Icon }) => <Link key={to} to={to} activeProps={{ className: "text-primary" }} className="flex flex-col items-center justify-center gap-1 text-[10px] font-semibold text-muted-foreground"><Icon className="size-5" />{label}</Link>)}<Link to="/app/ai" activeProps={{ className: "text-primary" }} className="flex flex-col items-center justify-center gap-1 text-[10px] font-semibold text-muted-foreground"><Bot className="size-5" />AI</Link></nav>
      <GlobalSearch open={searchOpen} onOpenChange={setSearchOpen} />
    </div>
  );
}
