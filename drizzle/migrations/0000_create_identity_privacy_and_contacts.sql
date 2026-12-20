CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  username text NOT NULL UNIQUE,
  avatar_url text,
  bio text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'available',
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT username_format CHECK (username ~ '^[a-z0-9_]{3,32}$')
);
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (full_name, username, avatar_url, bio, status, last_seen_at) ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in users can discover profiles" ON public.profiles FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users can edit their own profile" ON public.profiles FOR UPDATE TO authenticated USING (id = (select auth.uid())) WITH CHECK (id = (select auth.uid()));
CREATE INDEX profiles_username_idx ON public.profiles (username);
CREATE INDEX profiles_last_seen_idx ON public.profiles (last_seen_at DESC);

CREATE TABLE public.private_profiles (
  user_id uuid PRIMARY KEY,
  phone text,
  phone_visibility text NOT NULL DEFAULT 'contacts',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT phone_visibility_valid CHECK (phone_visibility IN ('nobody', 'contacts', 'everyone'))
);
GRANT SELECT ON public.private_profiles TO authenticated;
GRANT UPDATE (phone, phone_visibility) ON public.private_profiles TO authenticated;
GRANT ALL ON public.private_profiles TO service_role;
ALTER TABLE public.private_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read their own private profile" ON public.private_profiles FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY "Users can edit their own private profile" ON public.private_profiles FOR UPDATE TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE UNIQUE INDEX private_profiles_phone_idx ON public.private_profiles (phone) WHERE phone IS NOT NULL;

CREATE TABLE public.consents (
  user_id uuid PRIMARY KEY,
  terms_version text NOT NULL,
  privacy_version text NOT NULL,
  terms_accepted_at timestamptz NOT NULL DEFAULT now(),
  encryption_enabled boolean NOT NULL DEFAULT false,
  ai_personalization boolean NOT NULL DEFAULT false,
  eligible_ai_data text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.consents TO authenticated;
GRANT ALL ON public.consents TO service_role;
ALTER TABLE public.consents ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read their own consent" ON public.consents FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY "Users can record their own consent" ON public.consents FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Users can change their own consent" ON public.consents FOR UPDATE TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE TABLE public.consent_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  terms_version text NOT NULL,
  privacy_version text NOT NULL,
  encryption_enabled boolean NOT NULL,
  ai_personalization boolean NOT NULL,
  eligible_ai_data text[] NOT NULL DEFAULT '{}',
  recorded_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.consent_records TO authenticated;
GRANT ALL ON public.consent_records TO service_role;
ALTER TABLE public.consent_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read their consent history" ON public.consent_records FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE INDEX consent_records_user_idx ON public.consent_records (user_id, recorded_at DESC);

CREATE OR REPLACE FUNCTION public.record_consent_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.consent_records (user_id, terms_version, privacy_version, encryption_enabled, ai_personalization, eligible_ai_data)
  VALUES (NEW.user_id, NEW.terms_version, NEW.privacy_version, NEW.encryption_enabled, NEW.ai_personalization, NEW.eligible_ai_data);
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.record_consent_change() FROM public, anon;
CREATE TRIGGER consent_history_trigger AFTER INSERT OR UPDATE ON public.consents
FOR EACH ROW EXECUTE FUNCTION public.record_consent_change();

CREATE TABLE public.user_settings (
  user_id uuid PRIMARY KEY,
  theme text NOT NULL DEFAULT 'dark',
  notification_messages boolean NOT NULL DEFAULT true,
  notification_calls boolean NOT NULL DEFAULT true,
  notification_mentions boolean NOT NULL DEFAULT true,
  notification_announcements boolean NOT NULL DEFAULT true,
  read_receipts boolean NOT NULL DEFAULT true,
  show_online_status boolean NOT NULL DEFAULT true,
  chat_wallpaper text NOT NULL DEFAULT 'cloud',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT theme_valid CHECK (theme IN ('light', 'dark', 'system'))
);
GRANT SELECT, INSERT, UPDATE ON public.user_settings TO authenticated;
GRANT ALL ON public.user_settings TO service_role;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read their settings" ON public.user_settings FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY "Users can create their settings" ON public.user_settings FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Users can edit their settings" ON public.user_settings FOR UPDATE TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE TABLE public.encryption_keys (
  user_id uuid PRIMARY KEY,
  public_key jsonb NOT NULL,
  key_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.encryption_keys TO authenticated;
GRANT ALL ON public.encryption_keys TO service_role;
ALTER TABLE public.encryption_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in users can read public encryption keys" ON public.encryption_keys FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users can publish their own public key" ON public.encryption_keys FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Users rotate their own public key" ON public.encryption_keys FOR UPDATE TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE TABLE public.contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  contact_user_id uuid,
  display_name text NOT NULL,
  phone text,
  favorite boolean NOT NULL DEFAULT false,
  blocked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, contact_user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contacts TO authenticated;
GRANT ALL ON public.contacts TO service_role;
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage their own contacts" ON public.contacts FOR ALL TO authenticated USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));
CREATE INDEX contacts_owner_idx ON public.contacts (owner_id, created_at DESC);
CREATE INDEX contacts_user_idx ON public.contacts (contact_user_id);
CREATE INDEX contacts_phone_idx ON public.contacts (phone);

CREATE TABLE public.friend_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL,
  recipient_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  CONSTRAINT different_users CHECK (sender_id <> recipient_id),
  CONSTRAINT request_status_valid CHECK (status IN ('pending', 'accepted', 'rejected'))
);
GRANT SELECT, INSERT ON public.friend_requests TO authenticated;
GRANT UPDATE (status, responded_at) ON public.friend_requests TO authenticated;
GRANT DELETE ON public.friend_requests TO authenticated;
GRANT ALL ON public.friend_requests TO service_role;
ALTER TABLE public.friend_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read their friend requests" ON public.friend_requests FOR SELECT TO authenticated USING (sender_id = (select auth.uid()) OR recipient_id = (select auth.uid()));
CREATE POLICY "Users can send friend requests" ON public.friend_requests FOR INSERT TO authenticated WITH CHECK (sender_id = (select auth.uid()));
CREATE POLICY "Recipients can answer friend requests" ON public.friend_requests FOR UPDATE TO authenticated USING (recipient_id = (select auth.uid()) AND status = 'pending') WITH CHECK (recipient_id = (select auth.uid()));
CREATE POLICY "Participants can remove friend requests" ON public.friend_requests FOR DELETE TO authenticated USING (sender_id = (select auth.uid()) OR recipient_id = (select auth.uid()));
CREATE UNIQUE INDEX friend_request_pending_unique ON public.friend_requests (sender_id, recipient_id) WHERE status = 'pending';
CREATE INDEX friend_requests_recipient_idx ON public.friend_requests (recipient_id, created_at DESC);
CREATE INDEX friend_requests_sender_idx ON public.friend_requests (sender_id, created_at DESC);

CREATE TABLE public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL,
  reported_user_id uuid,
  reason text NOT NULL,
  details text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.reports TO authenticated;
GRANT ALL ON public.reports TO service_role;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read their own reports" ON public.reports FOR SELECT TO authenticated USING (reporter_id = (select auth.uid()));
CREATE POLICY "Signed-in users can submit reports" ON public.reports FOR INSERT TO authenticated WITH CHECK (reporter_id = (select auth.uid()));
CREATE INDEX reports_reporter_idx ON public.reports (reporter_id, created_at DESC);
CREATE INDEX reports_reported_user_idx ON public.reports (reported_user_id);

CREATE TABLE public.search_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  query text NOT NULL,
  result_type text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, DELETE ON public.search_history TO authenticated;
GRANT ALL ON public.search_history TO service_role;
ALTER TABLE public.search_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage their search history" ON public.search_history FOR ALL TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE INDEX search_history_user_idx ON public.search_history (user_id, created_at DESC);

CREATE TABLE public.devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  device_name text NOT NULL,
  device_type text NOT NULL DEFAULT 'browser',
  last_active_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.devices TO authenticated;
GRANT ALL ON public.devices TO service_role;
ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage their own devices" ON public.devices FOR ALL TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE INDEX devices_user_idx ON public.devices (user_id, last_active_at DESC);

CREATE OR REPLACE FUNCTION public.has_consented()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.consents WHERE user_id = (select auth.uid()));
$$;
REVOKE EXECUTE ON FUNCTION public.has_consented() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.has_consented() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  generated_username text;
BEGIN
  generated_username := COALESCE(
    NULLIF(lower(NEW.raw_user_meta_data ->> 'username'), ''),
    'user_' || substr(replace(NEW.id::text, '-', ''), 1, 12)
  );
  IF generated_username !~ '^[a-z0-9_]{3,32}$' THEN
    generated_username := 'user_' || substr(replace(NEW.id::text, '-', ''), 1, 12);
  END IF;
  INSERT INTO public.profiles (id, full_name, username, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'full_name', ''), NULLIF(NEW.raw_user_meta_data ->> 'name', ''), 'Connective Cloud member'),
    generated_username,
    NEW.raw_user_meta_data ->> 'avatar_url'
  );
  INSERT INTO public.private_profiles (user_id, phone) VALUES (NEW.id, NEW.phone);
  INSERT INTO public.user_settings (user_id) VALUES (NEW.id);
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM public, anon;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE TRIGGER profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER private_profiles_updated_at BEFORE UPDATE ON public.private_profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER consents_updated_at BEFORE UPDATE ON public.consents FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER settings_updated_at BEFORE UPDATE ON public.user_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER encryption_keys_updated_at BEFORE UPDATE ON public.encryption_keys FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER contacts_updated_at BEFORE UPDATE ON public.contacts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.search_profiles(search_query text)
RETURNS TABLE (id uuid, full_name text, username text, avatar_url text, bio text, status text, last_seen_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (select auth.uid()) IS NULL OR NOT public.has_consented() THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT p.id, p.full_name, p.username, p.avatar_url, p.bio, p.status, p.last_seen_at
  FROM public.profiles p
  WHERE p.id <> (select auth.uid())
    AND (
      p.username ILIKE '%' || trim(search_query) || '%'
      OR p.full_name ILIKE '%' || trim(search_query) || '%'
      OR EXISTS (
        SELECT 1 FROM public.private_profiles pp
        WHERE pp.user_id = p.id AND pp.phone = trim(search_query) AND pp.phone_visibility = 'everyone'
      )
      OR EXISTS (
        SELECT 1 FROM public.private_profiles pp
        JOIN public.contacts c ON c.contact_user_id = p.id AND c.owner_id = (select auth.uid())
        WHERE pp.user_id = p.id AND pp.phone = trim(search_query) AND pp.phone_visibility = 'contacts'
      )
    )
    AND NOT EXISTS (SELECT 1 FROM public.contacts blocked WHERE blocked.owner_id = p.id AND blocked.contact_user_id = (select auth.uid()) AND blocked.blocked = true)
  LIMIT 30;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.search_profiles(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.search_profiles(text) TO authenticated, service_role;