import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Check, Eye, EyeOff, KeyRound, LoaderCircle, LockKeyhole, Mail, Phone, ShieldCheck, UserRound } from "lucide-react";
import { toast } from "sonner";
import { BrandLogo, GoogleLogo } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";

export type AuthMode = "sign-in" | "sign-up" | "phone" | "forgot";

export function AuthForm({ mode, onModeChange }: { mode: AuthMode; onModeChange: (mode: AuthMode) => void }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [terms, setTerms] = useState(false);
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [confirmationEmail, setConfirmationEmail] = useState("");
  const [resetSent, setResetSent] = useState(false);

  async function googleSignIn() {
    setBusy(true);
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: `${window.location.origin}/auth/callback`,
      extraParams: { prompt: "select_account" },
    });
    if (result.error) {
      toast.error("Google sign-in could not start", { description: result.error.message });
      setBusy(false);
      return;
    }
    if (!result.redirected) await navigate({ to: "/onboarding" });
  }

  async function submitSignIn(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) {
      toast.error("Sign-in failed", { description: error.message });
      return;
    }
    toast.success("Welcome back");
    await navigate({ to: "/app" });
  }

  async function submitSignUp(event: FormEvent) {
    event.preventDefault();
    const cleanUsername = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,32}$/.test(cleanUsername)) {
      toast.error("Choose a valid username", { description: "Use 3–32 lowercase letters, numbers, or underscores." });
      return;
    }
    if (password.length < 8) {
      toast.error("Use a stronger password", { description: "Your password needs at least 8 characters." });
      return;
    }
    if (password !== confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }
    if (!terms) {
      toast.error("Please accept the Terms and Privacy Policy");
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
        data: { full_name: fullName.trim(), username: cleanUsername, phone: phone.trim(), terms_accepted: true },
      },
    });
    setBusy(false);
    if (error) {
      toast.error("Account creation failed", { description: error.message });
      return;
    }
    if (data.session) {
      await navigate({ to: "/onboarding" });
      return;
    }
    setConfirmationEmail(email.trim());
  }

  async function sendPhoneOtp(event?: FormEvent) {
    event?.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({ phone: phone.trim(), options: { channel: "sms" } });
    setBusy(false);
    if (error) {
      toast.error("Could not send the verification code", {
        description: `${error.message} Phone sign-in also needs an SMS provider enabled in Authentication settings.`,
        duration: 9000,
      });
      return;
    }
    setOtpSent(true);
    toast.success("Verification code sent", { description: "Enter the code from your phone. It expires shortly." });
  }

  async function verifyPhone(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ phone: phone.trim(), token: otp, type: "sms" });
    setBusy(false);
    if (error) {
      toast.error("That code did not work", { description: error.message });
      return;
    }
    await navigate({ to: "/onboarding" });
  }

  async function forgotPassword(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset-password` });
    setBusy(false);
    if (error) {
      toast.error("Could not send the reset link", { description: error.message });
      return;
    }
    setResetSent(true);
  }

  if (confirmationEmail) {
    return (
      <div className="text-center">
        <div className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-accent text-primary"><Mail className="size-7" /></div>
        <h2 className="mt-6 font-display text-2xl font-bold">Check your inbox</h2>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">We sent a confirmation link to <span className="font-semibold text-foreground">{confirmationEmail}</span>. Confirm your email, then we’ll guide you through your privacy choices.</p>
        <Button className="mt-7 w-full" onClick={() => { setConfirmationEmail(""); onModeChange("sign-in"); }}>Back to sign in</Button>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-8 lg:hidden"><BrandLogo /></div>
      {mode !== "forgot" && (
        <>
          <p className="font-mono text-[11px] font-semibold tracking-[0.18em] text-primary">YOUR CLOUD, YOUR CONNECTIONS</p>
          <h1 className="mt-3 font-display text-3xl font-bold tracking-[-0.04em] text-foreground">
            {mode === "sign-up" ? "Create your account" : mode === "phone" ? "Continue with your phone" : "Welcome back"}
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {mode === "sign-up" ? "One secure identity for every conversation." : mode === "phone" ? "We’ll verify your number with a one-time SMS code." : "Sign in to continue to your connections."}
          </p>
        </>
      )}

      {mode === "sign-in" && (
        <form onSubmit={submitSignIn} className="mt-7 space-y-4">
          <div className="space-y-2"><Label htmlFor="signin-email">Email address</Label><div className="relative"><Mail className="absolute left-3.5 top-3 size-4 text-muted-foreground" /><Input id="signin-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" className="h-11 pl-10" /></div></div>
          <div className="space-y-2"><div className="flex items-center justify-between"><Label htmlFor="signin-password">Password</Label><button type="button" onClick={() => onModeChange("forgot")} className="text-xs font-semibold text-primary">Forgot password?</button></div><div className="relative"><LockKeyhole className="absolute left-3.5 top-3 size-4 text-muted-foreground" /><Input id="signin-password" type={showPassword ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="h-11 px-10" /><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((value) => !value)} className="absolute right-3 top-3 text-muted-foreground">{showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button></div></div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground"><Checkbox defaultChecked aria-label="Remember this session" />Keep me signed in on this device</label>
          <Button type="submit" size="lg" className="w-full rounded-xl" disabled={busy}>{busy ? <LoaderCircle className="animate-spin" /> : <ArrowRight />}Sign in securely</Button>
        </form>
      )}

      {mode === "sign-up" && (
        <form onSubmit={submitSignUp} className="mt-6 space-y-3.5">
          <div className="grid gap-3.5 sm:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="full-name">Full name</Label><div className="relative"><UserRound className="absolute left-3 top-3 size-4 text-muted-foreground" /><Input id="full-name" autoComplete="name" required value={fullName} onChange={(event) => setFullName(event.target.value)} className="h-11 pl-10" placeholder="Your full name" /></div></div>
            <div className="space-y-2"><Label htmlFor="username">Username</Label><Input id="username" required minLength={3} maxLength={32} value={username} onChange={(event) => setUsername(event.target.value.toLowerCase())} className="h-11" placeholder="your_handle" /></div>
          </div>
          <div className="space-y-2"><Label htmlFor="signup-email">Email address</Label><Input id="signup-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} className="h-11" placeholder="you@example.com" /></div>
          <div className="space-y-2"><Label htmlFor="signup-phone">Phone number</Label><div className="relative"><Phone className="absolute left-3 top-3 size-4 text-muted-foreground" /><Input id="signup-phone" type="tel" autoComplete="tel" required value={phone} onChange={(event) => setPhone(event.target.value)} className="h-11 pl-10" placeholder="+1 555 000 0000" /></div><p className="text-xs text-muted-foreground">Include your country code. You can verify it during onboarding.</p></div>
          <div className="grid gap-3.5 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="signup-password">Password</Label><Input id="signup-password" type={showPassword ? "text" : "password"} autoComplete="new-password" required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} className="h-11" /></div><div className="space-y-2"><Label htmlFor="confirm-password">Confirm password</Label><Input id="confirm-password" type={showPassword ? "text" : "password"} autoComplete="new-password" required minLength={8} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="h-11" /></div></div>
          <button type="button" onClick={() => setShowPassword((value) => !value)} className="text-xs font-semibold text-primary">{showPassword ? "Hide passwords" : "Show passwords"}</button>
          <label className="flex items-start gap-3 text-xs leading-5 text-muted-foreground"><Checkbox checked={terms} onCheckedChange={(value) => setTerms(value === true)} className="mt-0.5" aria-label="Accept Terms and Privacy Policy" /><span>I agree to the <Link to="/terms" className="font-semibold text-primary">Terms</Link> and <Link to="/privacy" className="font-semibold text-primary">Privacy Policy</Link>, and understand that phone verification requires an SMS provider.</span></label>
          <Button type="submit" size="lg" className="w-full rounded-xl" disabled={busy}>{busy ? <LoaderCircle className="animate-spin" /> : <ShieldCheck />}Create my cloud</Button>
        </form>
      )}

      {mode === "phone" && (
        <form onSubmit={otpSent ? verifyPhone : sendPhoneOtp} className="mt-7 space-y-5">
          <div className="space-y-2"><Label htmlFor="phone-signin">Phone number</Label><div className="relative"><Phone className="absolute left-3.5 top-3 size-4 text-muted-foreground" /><Input id="phone-signin" type="tel" autoComplete="tel" required disabled={otpSent} value={phone} onChange={(event) => setPhone(event.target.value)} className="h-11 pl-10" placeholder="+1 555 000 0000" /></div></div>
          {otpSent && <div className="space-y-3"><Label>6-digit verification code</Label><InputOTP maxLength={6} value={otp} onChange={setOtp}><InputOTPGroup className="w-full justify-between"><InputOTPSlot index={0} /><InputOTPSlot index={1} /><InputOTPSlot index={2} /><InputOTPSlot index={3} /><InputOTPSlot index={4} /><InputOTPSlot index={5} /></InputOTPGroup></InputOTP><button type="button" onClick={() => void sendPhoneOtp()} className="text-xs font-semibold text-primary">Send a new code</button></div>}
          <Button type="submit" size="lg" className="w-full rounded-xl" disabled={busy || (otpSent && otp.length !== 6)}>{busy ? <LoaderCircle className="animate-spin" /> : <KeyRound />}{otpSent ? "Verify and continue" : "Send verification code"}</Button>
          <p className="rounded-xl bg-muted p-3 text-xs leading-5 text-muted-foreground">A browser cannot control your SIM card. Connective Cloud verifies ownership of your phone number through a supported SMS provider instead.</p>
        </form>
      )}

      {mode === "forgot" && (
        <div>
          <button type="button" onClick={() => onModeChange("sign-in")} className="mb-6 inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground"><ArrowLeft className="size-4" />Back to sign in</button>
          <h1 className="font-display text-3xl font-bold tracking-tight">Reset your password</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">Enter your account email and we’ll send a secure recovery link.</p>
          {resetSent ? <div className="mt-7 rounded-2xl border border-success/30 bg-success/10 p-5"><Check className="size-6 text-success" /><p className="mt-3 font-semibold">Recovery email sent</p><p className="mt-1 text-sm text-muted-foreground">Check your inbox and spam folder for the reset link.</p></div> : <form onSubmit={forgotPassword} className="mt-7 space-y-4"><div className="space-y-2"><Label htmlFor="reset-email">Email address</Label><Input id="reset-email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} className="h-11" placeholder="you@example.com" /></div><Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? <LoaderCircle className="animate-spin" /> : <Mail />}Send recovery link</Button></form>}
        </div>
      )}

      {mode !== "forgot" && (
        <>
          <div className="my-6 flex items-center gap-4"><div className="h-px flex-1 bg-border" /><span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">or continue with</span><div className="h-px flex-1 bg-border" /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Button type="button" variant="outline" size="lg" onClick={() => void googleSignIn()} disabled={busy} className="h-11 border-google-border bg-google-bg px-3 font-medium text-google-fg hover:bg-google-bg/90"><GoogleLogo />Continue with Google</Button>
            <Button type="button" variant="outline" size="lg" onClick={() => onModeChange("phone")} disabled={busy} className="h-11 px-3"><Phone />Continue with Phone</Button>
          </div>
          <p className="mt-7 text-center text-sm text-muted-foreground">{mode === "sign-up" ? "Already have an account?" : "New to Connective Cloud?"} <button type="button" onClick={() => onModeChange(mode === "sign-up" ? "sign-in" : "sign-up")} className="font-semibold text-primary">{mode === "sign-up" ? "Sign in" : "Create an account"}</button></p>
        </>
      )}
    </div>
  );
}
