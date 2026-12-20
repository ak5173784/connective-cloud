CREATE TABLE public.servers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  icon_url text,
  is_public boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE, DELETE ON public.servers TO authenticated;
GRANT ALL ON public.servers TO service_role;
ALTER TABLE public.servers ENABLE ROW LEVEL SECURITY;
CREATE INDEX servers_owner_idx ON public.servers (owner_id);
CREATE INDEX servers_public_idx ON public.servers (is_public, created_at DESC);

CREATE TABLE public.server_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id uuid NOT NULL REFERENCES public.servers(id) ON DELETE CASCADE,
  name text NOT NULL,
  color text NOT NULL DEFAULT '#4f8cff',
  permissions jsonb NOT NULL DEFAULT '{}',
  position integer NOT NULL DEFAULT 0,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (server_id, name)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.server_roles TO authenticated;
GRANT ALL ON public.server_roles TO service_role;
ALTER TABLE public.server_roles ENABLE ROW LEVEL SECURITY;
CREATE INDEX server_roles_server_idx ON public.server_roles (server_id, position);

CREATE TABLE public.server_members (
  server_id uuid NOT NULL REFERENCES public.servers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role_id uuid REFERENCES public.server_roles(id) ON DELETE SET NULL,
  nickname text,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (server_id, user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.server_members TO authenticated;
GRANT ALL ON public.server_members TO service_role;
ALTER TABLE public.server_members ENABLE ROW LEVEL SECURITY;
CREATE INDEX server_members_user_idx ON public.server_members (user_id, joined_at DESC);
CREATE INDEX server_members_role_idx ON public.server_members (role_id);

CREATE OR REPLACE FUNCTION public.user_server_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT server_id FROM public.server_members WHERE user_id = (select auth.uid());
$$;
REVOKE EXECUTE ON FUNCTION public.user_server_ids() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.user_server_ids() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_server_admin(target_server_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.servers s WHERE s.id = target_server_id AND s.owner_id = (select auth.uid()))
    OR EXISTS (
      SELECT 1 FROM public.server_members sm
      JOIN public.server_roles sr ON sr.id = sm.role_id
      WHERE sm.server_id = target_server_id AND sm.user_id = (select auth.uid())
        AND COALESCE(sr.permissions ->> 'manage_server', 'false') = 'true'
    );
$$;
REVOKE EXECUTE ON FUNCTION public.is_server_admin(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_server_admin(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.has_server_permission(target_server_id uuid, permission_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.servers s WHERE s.id = target_server_id AND s.owner_id = (select auth.uid()))
    OR EXISTS (
      SELECT 1 FROM public.server_members sm
      JOIN public.server_roles sr ON sr.id = sm.role_id
      WHERE sm.server_id = target_server_id AND sm.user_id = (select auth.uid())
        AND COALESCE(sr.permissions ->> permission_name, 'false') = 'true'
    );
$$;
REVOKE EXECUTE ON FUNCTION public.has_server_permission(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.has_server_permission(uuid, text) TO authenticated, service_role;

CREATE POLICY "Members and visitors can view accessible servers" ON public.servers FOR SELECT TO authenticated USING (is_public OR id IN (select public.user_server_ids()));
CREATE POLICY "Server administrators can update servers" ON public.servers FOR UPDATE TO authenticated USING (public.is_server_admin(id)) WITH CHECK (public.is_server_admin(id));
CREATE POLICY "Server owners can delete servers" ON public.servers FOR DELETE TO authenticated USING (owner_id = (select auth.uid()));
CREATE POLICY "Members can read server roles" ON public.server_roles FOR SELECT TO authenticated USING (server_id IN (select public.user_server_ids()));
CREATE POLICY "Administrators can create roles" ON public.server_roles FOR INSERT TO authenticated WITH CHECK (public.is_server_admin(server_id));
CREATE POLICY "Administrators can update roles" ON public.server_roles FOR UPDATE TO authenticated USING (public.is_server_admin(server_id)) WITH CHECK (public.is_server_admin(server_id));
CREATE POLICY "Administrators can delete roles" ON public.server_roles FOR DELETE TO authenticated USING (public.is_server_admin(server_id));
CREATE POLICY "Members can read membership" ON public.server_members FOR SELECT TO authenticated USING (server_id IN (select public.user_server_ids()));
CREATE POLICY "Administrators can add members" ON public.server_members FOR INSERT TO authenticated WITH CHECK (public.has_server_permission(server_id, 'manage_members'));
CREATE POLICY "Administrators can assign roles" ON public.server_members FOR UPDATE TO authenticated USING (public.has_server_permission(server_id, 'manage_members')) WITH CHECK (public.has_server_permission(server_id, 'manage_members'));
CREATE POLICY "Members can leave and administrators can remove" ON public.server_members FOR DELETE TO authenticated USING (user_id = (select auth.uid()) OR public.has_server_permission(server_id, 'manage_members'));

CREATE TABLE public.channel_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id uuid NOT NULL REFERENCES public.servers(id) ON DELETE CASCADE,
  name text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.channel_categories TO authenticated;
GRANT ALL ON public.channel_categories TO service_role;
ALTER TABLE public.channel_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members can read categories" ON public.channel_categories FOR SELECT TO authenticated USING (server_id IN (select public.user_server_ids()));
CREATE POLICY "Administrators can create categories" ON public.channel_categories FOR INSERT TO authenticated WITH CHECK (public.has_server_permission(server_id, 'manage_channels'));
CREATE POLICY "Administrators can update categories" ON public.channel_categories FOR UPDATE TO authenticated USING (public.has_server_permission(server_id, 'manage_channels')) WITH CHECK (public.has_server_permission(server_id, 'manage_channels'));
CREATE POLICY "Administrators can delete categories" ON public.channel_categories FOR DELETE TO authenticated USING (public.has_server_permission(server_id, 'manage_channels'));
CREATE INDEX channel_categories_server_idx ON public.channel_categories (server_id, position);

CREATE TABLE public.channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id uuid NOT NULL REFERENCES public.servers(id) ON DELETE CASCADE,
  category_id uuid REFERENCES public.channel_categories(id) ON DELETE SET NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  type text NOT NULL DEFAULT 'text',
  position integer NOT NULL DEFAULT 0,
  is_private boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT channel_type_valid CHECK (type IN ('general', 'text', 'voice', 'video', 'announcements', 'rules', 'events', 'media', 'documents', 'ai', 'discussion'))
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.channels TO authenticated;
GRANT ALL ON public.channels TO service_role;
ALTER TABLE public.channels ENABLE ROW LEVEL SECURITY;
CREATE INDEX channels_server_idx ON public.channels (server_id, position);
CREATE INDEX channels_category_idx ON public.channels (category_id, position);

CREATE TABLE public.channel_members (
  channel_id uuid NOT NULL REFERENCES public.channels(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (channel_id, user_id)
);
GRANT SELECT, INSERT, DELETE ON public.channel_members TO authenticated;
GRANT ALL ON public.channel_members TO service_role;
ALTER TABLE public.channel_members ENABLE ROW LEVEL SECURITY;
CREATE INDEX channel_members_user_idx ON public.channel_members (user_id);

CREATE OR REPLACE FUNCTION public.is_channel_member(target_channel_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.channels c
    WHERE c.id = target_channel_id
      AND c.server_id IN (select public.user_server_ids())
      AND (NOT c.is_private OR public.is_server_admin(c.server_id) OR EXISTS (
        SELECT 1 FROM public.channel_members cm WHERE cm.channel_id = c.id AND cm.user_id = (select auth.uid())
      ))
  );
$$;
REVOKE EXECUTE ON FUNCTION public.is_channel_member(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_channel_member(uuid) TO authenticated, service_role;

CREATE POLICY "Members can read accessible channels" ON public.channels FOR SELECT TO authenticated USING (public.is_channel_member(id));
CREATE POLICY "Administrators can create channels" ON public.channels FOR INSERT TO authenticated WITH CHECK (public.has_server_permission(server_id, 'manage_channels'));
CREATE POLICY "Administrators can update channels" ON public.channels FOR UPDATE TO authenticated USING (public.has_server_permission(server_id, 'manage_channels')) WITH CHECK (public.has_server_permission(server_id, 'manage_channels'));
CREATE POLICY "Administrators can delete channels" ON public.channels FOR DELETE TO authenticated USING (public.has_server_permission(server_id, 'manage_channels'));
CREATE POLICY "Private channel members can read access list" ON public.channel_members FOR SELECT TO authenticated USING (user_id = (select auth.uid()) OR EXISTS (SELECT 1 FROM public.channels c WHERE c.id = channel_id AND public.is_server_admin(c.server_id)));
CREATE POLICY "Administrators can grant private channel access" ON public.channel_members FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.channels c WHERE c.id = channel_id AND public.is_server_admin(c.server_id)));
CREATE POLICY "Administrators can remove private channel access" ON public.channel_members FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM public.channels c WHERE c.id = channel_id AND public.is_server_admin(c.server_id)));

CREATE TABLE public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id uuid NOT NULL REFERENCES public.channels(id) ON DELETE CASCADE,
  author_id uuid NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  attachments jsonb NOT NULL DEFAULT '[]',
  pinned boolean NOT NULL DEFAULT false,
  scheduled_for timestamptz,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.announcements TO authenticated;
GRANT ALL ON public.announcements TO service_role;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members can read published announcements" ON public.announcements FOR SELECT TO authenticated USING (
  public.is_channel_member(channel_id) AND (
    (published_at IS NOT NULL AND published_at <= now() AND (scheduled_for IS NULL OR scheduled_for <= now()))
    OR EXISTS (SELECT 1 FROM public.channels c WHERE c.id = channel_id AND public.is_server_admin(c.server_id))
  )
);
CREATE POLICY "Authorized members can post announcements" ON public.announcements FOR INSERT TO authenticated WITH CHECK (
  author_id = (select auth.uid()) AND EXISTS (SELECT 1 FROM public.channels c WHERE c.id = channel_id AND public.has_server_permission(c.server_id, 'create_announcements'))
);
CREATE POLICY "Authorized members can edit announcements" ON public.announcements FOR UPDATE TO authenticated USING (EXISTS (SELECT 1 FROM public.channels c WHERE c.id = channel_id AND public.has_server_permission(c.server_id, 'create_announcements'))) WITH CHECK (EXISTS (SELECT 1 FROM public.channels c WHERE c.id = channel_id AND public.has_server_permission(c.server_id, 'create_announcements')));
CREATE POLICY "Authorized members can delete announcements" ON public.announcements FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM public.channels c WHERE c.id = channel_id AND public.has_server_permission(c.server_id, 'create_announcements')));
CREATE INDEX announcements_channel_idx ON public.announcements (channel_id, created_at DESC);
CREATE INDEX announcements_author_idx ON public.announcements (author_id);

CREATE TABLE public.server_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id uuid NOT NULL REFERENCES public.servers(id) ON DELETE CASCADE,
  creator_id uuid NOT NULL,
  token text NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text, '-', ''),
  max_uses integer,
  uses integer NOT NULL DEFAULT 0,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.server_invites TO authenticated;
GRANT ALL ON public.server_invites TO service_role;
ALTER TABLE public.server_invites ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Administrators can read invites" ON public.server_invites FOR SELECT TO authenticated USING (public.is_server_admin(server_id));
CREATE POLICY "Administrators can create invites" ON public.server_invites FOR INSERT TO authenticated WITH CHECK (creator_id = (select auth.uid()) AND public.is_server_admin(server_id));
CREATE POLICY "Administrators can update invites" ON public.server_invites FOR UPDATE TO authenticated USING (public.is_server_admin(server_id)) WITH CHECK (public.is_server_admin(server_id));
CREATE POLICY "Administrators can revoke invites" ON public.server_invites FOR DELETE TO authenticated USING (public.is_server_admin(server_id));
CREATE INDEX server_invites_server_idx ON public.server_invites (server_id);
CREATE INDEX server_invites_creator_idx ON public.server_invites (creator_id);
CREATE INDEX server_invites_token_idx ON public.server_invites (token);

CREATE OR REPLACE FUNCTION public.create_server(server_name text, server_description text DEFAULT '', public_server boolean DEFAULT false)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_server_id uuid;
  owner_role_id uuid;
  member_role_id uuid;
  category_id uuid;
BEGIN
  IF (select auth.uid()) IS NULL OR NOT public.has_consented() THEN RAISE EXCEPTION 'Privacy onboarding must be completed'; END IF;
  IF length(trim(server_name)) < 2 OR length(server_name) > 80 THEN RAISE EXCEPTION 'Server name must be between 2 and 80 characters'; END IF;
  INSERT INTO public.servers (owner_id, name, description, is_public) VALUES ((select auth.uid()), trim(server_name), trim(server_description), public_server) RETURNING id INTO new_server_id;
  INSERT INTO public.server_roles (server_id, name, color, permissions, position) VALUES
    (new_server_id, 'Owner', '#6d5dfc', '{"manage_server":true,"manage_channels":true,"manage_members":true,"create_announcements":true,"send_messages":true,"manage_voice":true}', 0),
    (new_server_id, 'Administrator', '#4f8cff', '{"manage_server":true,"manage_channels":true,"manage_members":true,"create_announcements":true,"send_messages":true,"manage_voice":true}', 1),
    (new_server_id, 'Moderator', '#2bc5a0', '{"manage_channels":true,"manage_members":true,"create_announcements":true,"send_messages":true,"manage_voice":true}', 2)
    RETURNING id INTO owner_role_id;
  SELECT id INTO owner_role_id FROM public.server_roles WHERE server_id = new_server_id AND name = 'Owner';
  INSERT INTO public.server_roles (server_id, name, permissions, position, is_default) VALUES (new_server_id, 'Member', '{"send_messages":true}', 3, true) RETURNING id INTO member_role_id;
  INSERT INTO public.server_members (server_id, user_id, role_id) VALUES (new_server_id, (select auth.uid()), owner_role_id);
  INSERT INTO public.channel_categories (server_id, name, position) VALUES (new_server_id, 'Text channels', 0) RETURNING id INTO category_id;
  INSERT INTO public.channels (server_id, category_id, name, description, type, position) VALUES
    (new_server_id, category_id, 'general', 'The main conversation for your community', 'general', 0),
    (new_server_id, category_id, 'announcements', 'Official community updates', 'announcements', 1);
  INSERT INTO public.channels (server_id, name, description, type, position) VALUES (new_server_id, 'Lounge', 'Drop-in voice conversation', 'voice', 2);
  RETURN new_server_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_server(text, text, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_server(text, text, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.join_server_invite(invite_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  invite_row public.server_invites%ROWTYPE;
  default_role_id uuid;
BEGIN
  IF (select auth.uid()) IS NULL OR NOT public.has_consented() THEN RAISE EXCEPTION 'Privacy onboarding must be completed'; END IF;
  SELECT * INTO invite_row FROM public.server_invites WHERE token = invite_token AND (expires_at IS NULL OR expires_at > now()) AND (max_uses IS NULL OR uses < max_uses) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invite is invalid, expired, or exhausted'; END IF;
  SELECT id INTO default_role_id FROM public.server_roles WHERE server_id = invite_row.server_id AND is_default = true LIMIT 1;
  INSERT INTO public.server_members (server_id, user_id, role_id) VALUES (invite_row.server_id, (select auth.uid()), default_role_id) ON CONFLICT (server_id, user_id) DO NOTHING;
  UPDATE public.server_invites SET uses = uses + 1 WHERE id = invite_row.id;
  RETURN invite_row.server_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.join_server_invite(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.join_server_invite(text) TO authenticated, service_role;

CREATE TRIGGER servers_updated_at BEFORE UPDATE ON public.servers FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER channels_updated_at BEFORE UPDATE ON public.channels FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER announcements_updated_at BEFORE UPDATE ON public.announcements FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE POLICY "Users can view their avatar files" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "Users can upload their avatar files" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "Users can update their avatar files" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (select auth.uid())::text) WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "Users can delete their avatar files" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (select auth.uid())::text);