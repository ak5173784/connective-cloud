import { useEffect, useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

export function UserAvatar({ name, avatarUrl, className, online }: { name: string; avatarUrl?: string | null | undefined; className?: string; online?: boolean | undefined }) {
  const [resolved, setResolved] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setResolved(null);
    async function resolveAvatar() {
      if (!avatarUrl) return;
      if (avatarUrl.startsWith("https://") || avatarUrl.startsWith("http://")) {
        if (active) setResolved(avatarUrl);
        return;
      }
      const { data } = await supabase.storage.from("avatars").createSignedUrl(avatarUrl, 3600);
      if (active && data) setResolved(data.signedUrl);
    }
    void resolveAvatar();
    return () => { active = false; };
  }, [avatarUrl]);
  const initials = name.split(/\s+/).map((part) => part[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "CC";
  return (
    <div className="relative shrink-0">
      <Avatar className={cn("size-10 border border-border bg-accent", className)}>
        {resolved && <AvatarImage src={resolved} alt={`${name}'s profile`} />}
        <AvatarFallback className="bg-accent text-xs font-bold text-primary">{initials}</AvatarFallback>
      </Avatar>
      {online !== undefined && <span className={`absolute bottom-0 right-0 size-3 rounded-full border-2 border-card ${online ? "bg-success" : "bg-muted-foreground"}`} aria-label={online ? "Online" : "Offline"} />}
    </div>
  );
}
