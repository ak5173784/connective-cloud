import { useId } from "react";
import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg className={cn("size-10", className)} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`cloud-${id}`} x1="8" y1="7" x2="40" y2="42" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--primary-glow)" />
          <stop offset="1" stopColor="var(--primary)" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="15" fill={`url(#cloud-${id})`} />
      <path d="M14.2 30.5h20.1a6.2 6.2 0 0 0 .5-12.4A10.3 10.3 0 0 0 15 16.4a7.1 7.1 0 0 0-.8 14.1Z" stroke="var(--primary-foreground)" strokeWidth="2.4" strokeLinecap="round" />
      <path d="m17.5 26 5-5 5.2 5.2 5.1-5.1" stroke="var(--primary-foreground)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="17.5" cy="26" r="2" fill="var(--primary-foreground)" />
      <circle cx="22.5" cy="21" r="2" fill="var(--primary-foreground)" />
      <circle cx="27.7" cy="26.2" r="2" fill="var(--primary-foreground)" />
      <circle cx="32.8" cy="21.1" r="2" fill="var(--primary-foreground)" />
    </svg>
  );
}

export function BrandLogo({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <BrandMark className="size-10 shrink-0" />
      {!compact && (
        <div className="min-w-0 leading-none">
          <div className="truncate font-display text-[15px] font-bold tracking-[0.12em] text-foreground">CONNECTIVE</div>
          <div className="mt-1 text-[10px] font-semibold tracking-[0.38em] text-primary">CLOUD</div>
        </div>
      )}
    </div>
  );
}

export function GoogleLogo() {
  return (
    <svg aria-hidden="true" className="size-[18px]" viewBox="0 0 24 24">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
    </svg>
  );
}
