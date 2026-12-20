import { useEffect, useState } from "react";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, LockKeyhole, Save, ShieldCheck, Upload, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { UserAvatar } from "@/components/user-avatar";
import { useAppUser } from "@/hooks/use-app-user";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { ensureEncryptionKey } from "@/lib/encryption";

const routeApi = getRouteApi("/_authenticated/app/settings");
type SettingsUpdate = Database["public"]["Tables"]["user_settings"]["Update"];
const eligibleOptions = [["ai_prompts", "AI prompts I explicitly share"], ["style_preferences", "My writing style preferences"], ["topics", "My study and work topics"]];

export function SettingsWorkspace() {
  const user = useAppUser();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { tab } = routeApi.useSearch();
  const activeTab = ["account", "privacy", "notifications"].includes(tab) ? tab : "account";
  const [busy, setBusy] = useState("");
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [status, setStatus] = useState("available");
  const [phone, setPhone] = useState("");
  const [phoneVisibility, setPhoneVisibility] = useState("contacts");
  const [encryption, setEncryption] = useState(false);
  const [personalization, setPersonalization] = useState(false);
  const [eligibleData, setEligibleData] = useState<string[]>([]);
  const settings = useQuery({
    queryKey: ["settings", user.id],
    queryFn: async () => {
      const [profile, privateProfile, preferences, consent] = await Promise.all([
        supabase.from("profiles").select("*").eq("id", user.id).single(),
        supabase.from("private_profiles").select("*").eq("user_id", user.id).single(),
        supabase.from("user_settings").select("*").eq("user_id", user.id).single(),
        supabase.from("consents").select("*").eq("user_id", user.id).single(),
      ]);
      const error = profile.error ?? privateProfile.error ?? preferences.error ?? consent.error;
      if (error) throw error;
      if (!profile.data || !privateProfile.data || !preferences.data || !consent.data) throw new Error("Your account settings are incomplete.");
      return { profile: profile.data, privateProfile: privateProfile.data, preferences: preferences.data, consent: consent.data };
    },
  });

  useEffect(() => {
    if (!settings.data) return;
    setFullName(settings.data.profile.full_name);
    setUsername(settings.data.profile.username);
    setBio(settings.data.profile.bio);
    setStatus(settings.data.profile.status);
    setPhone(settings.data.privateProfile.phone ?? "");
    setPhoneVisibility(settings.data.privateProfile.phone_visibility);
    setEncryption(settings.data.consent.encryption_enabled);
    setPersonalization(settings.data.consent.ai_personalization);
    setEligibleData(settings.data.consent.eligible_ai_data);
  }, [settings.data]);

  async function invalidate() {
    await queryClient.invalidateQueries({ queryKey: ["settings", user.id] });
    await queryClient.invalidateQueries({ queryKey: ["profile", user.id] });
  }

  async function saveProfile() {
    if (fullName.trim().length < 2 || !/^[a-z0-9_]{3,32}$/.test(username)) { toast.error("Enter a name and a valid lowercase username"); return; }
    setBusy("profile");
    try {
      const { error } = await supabase.from("profiles").update({ full_name: fullName.trim(), username, bio: bio.trim(), status }).eq("id", user.id);
      if (error) throw error;
      await invalidate();
      toast.success("Profile updated");
    } catch (error) { toast.error("Could not save profile", { description: error instanceof Error ? error.message : "Please try again." }); } finally { setBusy(""); }
  }

  async function savePhone() {
    setBusy("phone");
    try {
      const { error } = await supabase.from("private_profiles").update({ phone: phone.trim() || null, phone_visibility: phoneVisibility }).eq("user_id", user.id);
      if (error) throw error;
      await invalidate();
      toast.success("Phone privacy updated");
    } catch (error) { toast.error("Could not save phone settings", { description: error instanceof Error ? error.message : "Please try again." }); } finally { setBusy(""); }
  }

  async function uploadAvatar(file: File) {
    if (file.size > 5 * 1024 * 1024) { toast.error("Choose an image smaller than 5 MB"); return; }
    setBusy("avatar");
    try {
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "png";
      const path = `${user.id}/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from("avatars").upload(path, file, { contentType: file.type });
      if (uploadError) throw uploadError;
      const { error } = await supabase.from("profiles").update({ avatar_url: path }).eq("id", user.id);
      if (error) throw error;
      await invalidate();
      toast.success("Profile picture updated");
    } catch (error) { toast.error("Could not upload picture", { description: error instanceof Error ? error.message : "Please try again." }); } finally { setBusy(""); }
  }

  async function updatePreferences(update: SettingsUpdate) {
    const { error } = await supabase.from("user_settings").update(update).eq("user_id", user.id);
    if (error) toast.error("Could not update preference"); else await invalidate();
  }

  async function changeTheme(theme: string) {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("connective-theme", theme);
    await updatePreferences({ theme });
  }

  async function savePrivacy() {
    if (personalization && eligibleData.length === 0) { toast.error("Choose at least one eligible AI data type, or turn personalization off"); return; }
    setBusy("privacy");
    try {
      if (encryption) await ensureEncryptionKey(user.id);
      const { error } = await supabase.from("consents").update({ encryption_enabled: encryption, ai_personalization: personalization, eligible_ai_data: personalization ? eligibleData : [] }).eq("user_id", user.id);
      if (error) throw error;
      await invalidate();
      toast.success("Privacy choices updated");
    } catch (error) { toast.error("Could not save privacy choices", { description: error instanceof Error ? error.message : "Please try again." }); } finally { setBusy(""); }
  }

  const profile = settings.data?.profile;
  const preferences = settings.data?.preferences;

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-7 lg:p-9">
      <header><p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">Your account</p><h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight">Settings</h1><p className="mt-2 text-sm text-muted-foreground">Manage your profile, privacy choices, and notifications.</p></header>
      <div className="mt-6 inline-flex rounded-xl bg-muted p-1">{["account", "privacy", "notifications"].map((item) => <button key={item} onClick={() => void navigate({ to: "/app/settings", search: { tab: item } })} className={`rounded-lg px-4 py-2 text-xs font-semibold capitalize ${activeTab === item ? "bg-card text-primary shadow-sm" : "text-muted-foreground"}`}>{item}</button>)}</div>
      {settings.isLoading && <div className="mt-8 flex justify-center"><LoaderCircle className="size-6 animate-spin text-primary" /></div>}
      {settings.error && <p className="mt-8 rounded-2xl border bg-card p-8 text-center text-sm text-destructive">Settings could not be loaded.</p>}

      {!settings.isLoading && settings.data && activeTab === "account" && <div className="mt-6 space-y-5">
        <section className="rounded-2xl border bg-card p-5 sm:p-7"><div className="flex items-center gap-2"><UserRound className="size-5 text-primary" /><h2 className="font-display text-lg font-bold">Full profile</h2></div><div className="mt-6 flex flex-col gap-5 sm:flex-row sm:items-center"><UserAvatar name={fullName || "Your account"} avatarUrl={profile?.avatar_url} className="size-20" /><div><Label htmlFor="settings-avatar" className="cursor-pointer text-sm font-semibold text-primary"><Upload className="mr-1 inline size-4" />Choose profile picture</Label><p className="mt-1 text-xs text-muted-foreground">PNG, JPEG, or WebP. Maximum 5 MB.</p><input id="settings-avatar" type="file" accept="image/*" className="sr-only" disabled={busy === "avatar"} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadAvatar(file); }} /></div></div><div className="mt-6 grid gap-4 sm:grid-cols-2"><div><Label htmlFor="full-name">Full name</Label><Input id="full-name" className="mt-2" value={fullName} onChange={(event) => setFullName(event.target.value)} maxLength={100} /></div><div><Label htmlFor="username">Username</Label><Input id="username" className="mt-2" value={username} onChange={(event) => setUsername(event.target.value.toLowerCase())} pattern="[a-z0-9_]{3,32}" /></div></div><div className="mt-4"><Label htmlFor="bio">Bio</Label><Textarea id="bio" className="mt-2" value={bio} onChange={(event) => setBio(event.target.value)} maxLength={500} /></div><div className="mt-4"><Label>Presence</Label><Select value={status} onValueChange={setStatus}><SelectTrigger className="mt-2"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="available">Available</SelectItem><SelectItem value="away">Away</SelectItem><SelectItem value="busy">Busy</SelectItem><SelectItem value="offline">Offline</SelectItem></SelectContent></Select></div><Button className="mt-6" disabled={busy === "profile"} onClick={() => void saveProfile()}>{busy === "profile" ? <LoaderCircle className="animate-spin" /> : <Save />}Save profile</Button></section>
        <section className="rounded-2xl border bg-card p-5 sm:p-7"><h2 className="font-display text-lg font-bold">Private contact details</h2><p className="mt-2 text-xs leading-5 text-muted-foreground">Your phone number is separate from your public profile. Visibility controls who can find you by an exact phone match.</p><div className="mt-5 grid gap-4 sm:grid-cols-2"><div><Label htmlFor="phone">Phone number</Label><Input id="phone" type="tel" className="mt-2" value={phone} onChange={(event) => setPhone(event.target.value)} autoComplete="tel" /></div><div><Label>Phone discovery</Label><Select value={phoneVisibility} onValueChange={setPhoneVisibility}><SelectTrigger className="mt-2"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="everyone">Signed-in members</SelectItem><SelectItem value="contacts">My contacts</SelectItem><SelectItem value="nobody">Nobody</SelectItem></SelectContent></Select></div></div><Button className="mt-5" variant="outline" disabled={busy === "phone"} onClick={() => void savePhone()}><Save />Save phone privacy</Button><p className="mt-5 text-xs text-muted-foreground">Account email: {user.email ?? "Not provided"}</p></section>
        <section className="rounded-2xl border bg-card p-5 sm:p-7"><h2 className="font-display text-lg font-bold">Appearance</h2><div className="mt-4 flex gap-2"><Button variant={preferences?.theme === "light" ? "default" : "outline"} onClick={() => void changeTheme("light")}>Light</Button><Button variant={preferences?.theme === "dark" ? "default" : "outline"} onClick={() => void changeTheme("dark")}>Dark</Button></div></section>
      </div>}

      {!settings.isLoading && settings.data && activeTab === "privacy" && <section className="mt-6 rounded-2xl border bg-card p-5 sm:p-7"><div className="flex items-center gap-2"><ShieldCheck className="size-5 text-primary" /><h2 className="font-display text-lg font-bold">Your privacy choices</h2></div><div className="mt-6 rounded-2xl border p-5"><div className="flex items-start justify-between gap-4"><div><h3 className="flex items-center gap-2 text-sm font-bold"><LockKeyhole className="size-4 text-primary" />End-to-end encryption</h3><p className="mt-2 max-w-xl text-xs leading-5 text-muted-foreground">Use your device-held key for eligible direct conversations. Losing the device key makes old encrypted messages unrecoverable.</p></div><Switch checked={encryption} onCheckedChange={setEncryption} aria-label="Enable end-to-end encryption" /></div></div><div className="mt-4 rounded-2xl border p-5"><div className="flex items-start justify-between gap-4"><div><h3 className="text-sm font-bold">AI personalization</h3><p className="mt-2 max-w-xl text-xs leading-5 text-muted-foreground">Optional and separate from encryption. Only the data types you explicitly select are eligible.</p></div><Switch checked={personalization} onCheckedChange={setPersonalization} aria-label="Enable AI personalization" /></div><fieldset className="mt-5 space-y-3"><legend className="text-xs font-semibold">Eligible data</legend>{eligibleOptions.map(([value, label]) => <label key={value} className="flex items-center gap-3 text-xs"><Checkbox checked={eligibleData.includes(value ?? "")} onCheckedChange={(checked) => setEligibleData((current) => checked ? [...new Set([...current, value ?? ""])] : current.filter((item) => item !== value))} />{label}</label>)}</fieldset></div><p className="mt-4 text-xs leading-5 text-muted-foreground">Encrypted private messages are never selected for AI training. Saving either choice records a new consent history entry.</p><Button className="mt-6" disabled={busy === "privacy"} onClick={() => void savePrivacy()}>{busy === "privacy" ? <LoaderCircle className="animate-spin" /> : <ShieldCheck />}Save privacy choices</Button></section>}

      {!settings.isLoading && preferences && activeTab === "notifications" && <section className="mt-6 rounded-2xl border bg-card p-5 sm:p-7"><h2 className="font-display text-lg font-bold">Notification preferences</h2><p className="mt-2 text-xs text-muted-foreground">Changes save immediately.</p><div className="mt-5 divide-y">{([["notification_messages", "Messages", "New direct and group messages"], ["notification_calls", "Calls", "Incoming and missed call activity"], ["notification_mentions", "Mentions", "When someone mentions you"], ["notification_announcements", "Announcements", "Community announcements"]] as const).map(([key, title, text]) => <div key={key} className="flex items-center justify-between gap-4 py-4"><div><h3 className="text-sm font-semibold">{title}</h3><p className="mt-1 text-xs text-muted-foreground">{text}</p></div><Switch checked={preferences[key]} onCheckedChange={(checked) => void updatePreferences({ [key]: checked })} aria-label={`${title} notifications`} /></div>)}</div></section>}
    </div>
  );
}
