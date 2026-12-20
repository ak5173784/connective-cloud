import { createFileRoute, getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowRight, Bot, Check, ChevronLeft, Cloud, FileLock2, LoaderCircle, LockKeyhole, Plus, ShieldCheck, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { BrandLogo } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { ensureEncryptionKey } from "@/lib/encryption";
import { pageMeta } from "@/lib/metadata";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/onboarding")({
  head: () => ({ meta: pageMeta("Your Privacy. Your Choice.", "Choose how your conversations stay private and how you want to help improve Connective Cloud AI.") }),
  component: PrivacyOnboarding,
});

function PrivacyOnboarding() {
  const { authUser } = getRouteApi("/_authenticated").useRouteContext();
  const navigate = useNavigate();
  const [encryption, setEncryption] = useState(false);
  const [personalization, setPersonalization] = useState(false);
  const [eligibleData, setEligibleData] = useState<string[]>([]);
  const [terms, setTerms] = useState(Boolean(authUser.user_metadata["terms_accepted"]));
  const [avatar, setAvatar] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<"choices" | "profile">("choices");

  useEffect(() => {
    if (!avatar) { setPreview(""); return; }
    const url = URL.createObjectURL(avatar);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [avatar]);

  function toggleData(value: string) {
    setEligibleData((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value]);
  }

  async function saveChoices(skip: boolean) {
    if (!terms) { toast.error("Please accept the Terms and Privacy Policy to continue"); return; }
    const useEncryption = skip ? false : encryption;
    const usePersonalization = skip ? false : personalization;
    if (usePersonalization && eligibleData.length === 0) { toast.error("Choose at least one eligible data type, or turn off AI personalization"); return; }
    setBusy(true);
    try {
      if (useEncryption) await ensureEncryptionKey(authUser.id);
      if (avatar) {
        const extension = avatar.name.split(".").pop()?.toLowerCase() ?? "png";
        const path = `${authUser.id}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabase.storage.from("avatars").upload(path, avatar, { contentType: avatar.type });
        if (uploadError) throw uploadError;
        const { error: profileError } = await supabase.from("profiles").update({ avatar_url: path }).eq("id", authUser.id);
        if (profileError) throw profileError;
      }
      const { error } = await supabase.from("consents").upsert({
        user_id: authUser.id,
        terms_version: "2026-12-19",
        privacy_version: "2026-12-19",
        terms_accepted_at: new Date().toISOString(),
        encryption_enabled: useEncryption,
        ai_personalization: usePersonalization,
        eligible_ai_data: usePersonalization ? eligibleData : [],
      });
      if (error) throw error;
      toast.success("Your choices are saved", { description: "You can change them at any time in Settings." });
      await navigate({ to: "/app" });
    } catch (error) {
      toast.error("Could not save your choices", { description: error instanceof Error ? error.message : "Please try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-background px-4 py-8 sm:px-8">
      <div className="cloud-scene"><div className="cloud-grid" /><div className="cloud-orb -left-20 top-20 size-72" /><div className="cloud-orb -right-20 bottom-0 size-80 [animation-delay:-4s]" /></div>
      <div className="relative mx-auto max-w-5xl">
        <header className="flex items-center justify-between"><BrandLogo /><span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Private by design</span></header>
        <div className="mx-auto mt-12 max-w-3xl text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-accent text-primary"><ShieldCheck className="size-6" /></div>
          <h1 className="mt-5 text-balance font-display text-4xl font-extrabold tracking-[-0.045em] sm:text-5xl">Your Privacy. Your Choice.</h1>
          <p className="mx-auto mt-4 max-w-2xl text-balance text-sm leading-7 text-muted-foreground sm:text-base">Choose how your conversations stay private and how you want to help improve our AI.</p>
        </div>

        {step === "choices" ? (
          <div className="mt-10 grid gap-5 md:grid-cols-2">
            <section className={`relative overflow-hidden rounded-3xl border bg-card p-6 transition-all sm:p-8 ${encryption ? "border-primary shadow-xl shadow-primary/10 ring-1 ring-primary" : ""}`}>
              {encryption && <div className="absolute right-5 top-5 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check className="size-4" /></div>}
              <div className="flex size-12 items-center justify-center rounded-2xl bg-accent text-primary"><LockKeyhole className="size-6" /></div>
              <p className="mt-6 font-mono text-[10px] font-semibold tracking-[0.18em] text-primary">END-TO-END ENCRYPTION</p>
              <h2 className="mt-2 font-display text-2xl font-bold">Maximum Privacy</h2>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">Enable end-to-end encryption for eligible personal conversations. Only you and your intended recipients can read the encrypted messages. Connective Cloud AI cannot access the content of these encrypted conversations.</p>
              <div className="mt-5 rounded-xl bg-muted p-3 text-xs leading-5 text-muted-foreground">Your private key stays in this browser’s protected device storage. Messages encrypted on one device cannot be recovered if that key is lost.</div>
              <Button type="button" variant={encryption ? "secondary" : "outline"} className="mt-6 w-full" onClick={() => setEncryption((value) => !value)}>{encryption ? <Check /> : <Plus />}{encryption ? "Encryption selected" : "Enable Encryption"}</Button>
            </section>
            <section className={`relative overflow-hidden rounded-3xl border bg-card p-6 transition-all sm:p-8 ${personalization ? "border-primary shadow-xl shadow-primary/10 ring-1 ring-primary" : ""}`}>
              {personalization && <div className="absolute right-5 top-5 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check className="size-4" /></div>}
              <div className="flex size-12 items-center justify-center rounded-2xl bg-accent text-primary"><Sparkles className="size-6" /></div>
              <p className="mt-6 font-mono text-[10px] font-semibold tracking-[0.18em] text-primary">AI PERSONALIZATION</p>
              <h2 className="mt-2 font-display text-2xl font-bold">Help Improve Our AI</h2>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">Optionally allow selected, eligible data that you explicitly choose to be used to improve our AI chatbot. Your consent is voluntary and can be changed at any time.</p>
              {personalization && <fieldset className="mt-5 space-y-3 rounded-xl bg-muted p-4"><legend className="sr-only">Eligible data</legend>{[["ai_prompts", "AI prompts I explicitly share"], ["style_preferences", "My writing style preferences"], ["topics", "My study and work topics"]].map(([value, label]) => <label key={value} className="flex items-center gap-3 text-xs font-medium"><Checkbox checked={eligibleData.includes(value ?? "")} onCheckedChange={() => toggleData(value ?? "")} />{label}</label>)}</fieldset>}
              <Button type="button" variant={personalization ? "secondary" : "outline"} className="mt-6 w-full" onClick={() => setPersonalization((value) => !value)}>{personalization ? <Check /> : <Plus />}{personalization ? "Personalization selected" : "Enable AI Personalization"}</Button>
            </section>
          </div>
        ) : (
          <section className="mx-auto mt-10 max-w-2xl rounded-3xl border bg-card p-7 sm:p-9">
            <div className="flex size-12 items-center justify-center rounded-2xl bg-accent text-primary"><Cloud className="size-6" /></div>
            <h2 className="mt-5 font-display text-2xl font-bold">Make your cloud yours</h2>
            <p className="mt-2 text-sm text-muted-foreground">Add a profile picture now, or continue and add one later.</p>
            <div className="mt-7 flex flex-col items-center gap-5 rounded-2xl bg-muted p-6 sm:flex-row">
              <label htmlFor="avatar-upload" className="group relative flex size-24 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-3xl border-2 border-dashed border-input bg-card text-muted-foreground">{preview ? <img src={preview} alt="Selected profile" className="size-full object-cover" /> : <Plus className="size-7" />}</label>
              <div className="text-center sm:text-left"><Label htmlFor="avatar-upload" className="cursor-pointer text-sm font-semibold text-primary">Choose profile picture</Label><p className="mt-1 text-xs leading-5 text-muted-foreground">PNG, JPEG, or WebP. Maximum 5 MB.</p><input id="avatar-upload" type="file" accept="image/*" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (file && file.size <= 5 * 1024 * 1024) setAvatar(file); else if (file) toast.error("Choose an image smaller than 5 MB"); }} /></div>
            </div>
          </section>
        )}

        <div className="mx-auto mt-7 max-w-3xl">
          <label className="flex items-start justify-center gap-3 text-xs leading-5 text-muted-foreground"><Checkbox className="mt-0.5" checked={terms} onCheckedChange={(value) => setTerms(value === true)} /><span>I accept the <Link to="/terms" className="font-semibold text-primary">Terms</Link> and <Link to="/privacy" className="font-semibold text-primary">Privacy Policy</Link>. I understand my optional choices can be changed later.</span></label>
          <div className="mt-7 flex flex-col-reverse items-center justify-between gap-3 sm:flex-row">
            <Button variant="ghost" disabled={busy} onClick={() => step === "profile" ? setStep("choices") : void saveChoices(true)}>{step === "profile" ? <ChevronLeft /> : null}{step === "profile" ? "Back" : "Skip for now"}</Button>
            <div className="flex items-center gap-4"><Link to="/privacy" className="hidden text-xs font-semibold text-muted-foreground sm:inline">Learn More</Link><Button size="lg" disabled={busy} onClick={() => step === "choices" ? setStep("profile") : void saveChoices(false)} className="rounded-xl px-6">{busy ? <LoaderCircle className="animate-spin" /> : <ArrowRight />}Continue</Button></div>
          </div>
          <p className="mt-5 text-center text-[11px] leading-5 text-muted-foreground"><FileLock2 className="mr-1 inline size-3.5" />Encrypted private messages are never selected for AI training.</p>
        </div>
      </div>
    </main>
  );
}
