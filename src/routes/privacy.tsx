import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Bot, KeyRound, MessageSquareLock, Phone, ShieldCheck, Trash2 } from "lucide-react";
import { BrandLogo } from "@/components/brand";
import { pageMeta } from "@/lib/metadata";

export const Route = createFileRoute("/privacy")({
  head: () => ({ meta: pageMeta("Privacy Policy", "How Connective Cloud handles accounts, messages, files, AI choices, and deletion.") }),
  component: PrivacyPage,
});

const sections = [
  { icon: ShieldCheck, title: "Your account", text: "We store the profile details you provide, including your name, username, avatar, and preferences. Your email is managed by Cloud Auth. Your phone number is kept in a separate private profile and is not part of the public member directory." },
  { icon: MessageSquareLock, title: "Messages and communities", text: "Messages, files, contacts, community memberships, and call history are visible only to people authorized for that conversation or community. Access rules are enforced by the backend. Blocking and reporting tools help you control unwanted contact." },
  { icon: KeyRound, title: "Optional end-to-end encryption", text: "When you enable encryption, an ECDH P-256 identity key pair is generated in your browser. The private key remains non-extractable in this device’s IndexedDB storage; only the public key is uploaded. Eligible direct messages use AES-GCM with a fresh initialization vector. Losing the device key makes previously encrypted content unrecoverable." },
  { icon: Bot, title: "AI and your choices", text: "Private conversations are never used for model training by default. AI personalization and encryption are separate, optional settings. Only eligible data types you explicitly select are covered by AI personalization consent. Dedicated AI chat prompts are sent to the AI provider only when you submit them. Encrypted message content is never sent automatically." },
  { icon: Phone, title: "Phone verification", text: "Phone verification uses the configured Cloud Auth SMS provider. A web browser cannot control or directly manage a SIM card. Connective Cloud verifies number ownership instead. SMS delivery and carrier availability depend on that provider." },
  { icon: Trash2, title: "Control and deletion", text: "You can edit your profile, withdraw optional consent, clear AI history, export your account data, and request account deletion from Settings. Consent changes are recorded with a timestamp so you can review your choices." },
];

function PrivacyPage() {
  return <main className="min-h-screen bg-background"><header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-6"><BrandLogo /><Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground"><ArrowLeft className="size-4" />Back home</Link></header><article className="mx-auto max-w-4xl px-5 pb-20 pt-10"><p className="font-mono text-xs font-semibold tracking-[0.18em] text-primary">PRIVACY, IN PLAIN LANGUAGE</p><h1 className="mt-4 font-display text-4xl font-extrabold tracking-tight sm:text-5xl">Your data has boundaries.<br />You decide where.</h1><p className="mt-5 max-w-2xl leading-7 text-muted-foreground">Effective December 19, 2026. This describes the behavior implemented in Connective Cloud. External providers process data only when their feature is configured and used.</p><div className="mt-12 space-y-5">{sections.map(({ icon: Icon, title, text }) => <section key={title} className="rounded-2xl border bg-card p-6"><Icon className="size-5 text-primary" /><h2 className="mt-4 font-display text-xl font-bold">{title}</h2><p className="mt-2 text-sm leading-7 text-muted-foreground">{text}</p></section>)}</div></article></main>;
}
