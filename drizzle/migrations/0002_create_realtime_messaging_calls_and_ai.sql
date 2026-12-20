CREATE TABLE public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL DEFAULT 'direct',
  direct_key text UNIQUE,
  title text,
  description text NOT NULL DEFAULT '',
  avatar_url text,
  created_by uuid NOT NULL,
  encryption_required boolean NOT NULL DEFAULT false,
  wallpaper text NOT NULL DEFAULT 'cloud',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT conversation_type_valid CHECK (type IN ('direct', 'group'))
);
GRANT SELECT, UPDATE, DELETE ON public.conversations TO authenticated;
GRANT ALL ON public.conversations TO service_role;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
CREATE INDEX conversations_creator_idx ON public.conversations (created_by);
CREATE INDEX conversations_updated_idx ON public.conversations (updated_at DESC);

CREATE TABLE public.conversation_members (
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'member',
  muted boolean NOT NULL DEFAULT false,
  archived boolean NOT NULL DEFAULT false,
  last_read_at timestamptz NOT NULL DEFAULT now(),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id),
  CONSTRAINT conversation_role_valid CHECK (role IN ('owner', 'admin', 'member'))
);
GRANT SELECT, DELETE ON public.conversation_members TO authenticated;
GRANT UPDATE (muted, archived, last_read_at) ON public.conversation_members TO authenticated;
GRANT ALL ON public.conversation_members TO service_role;
ALTER TABLE public.conversation_members ENABLE ROW LEVEL SECURITY;
CREATE INDEX conversation_members_user_idx ON public.conversation_members (user_id, last_read_at DESC);

CREATE OR REPLACE FUNCTION public.is_conversation_member(target_conversation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.conversation_members WHERE conversation_id = target_conversation_id AND user_id = (select auth.uid()));
$$;
REVOKE EXECUTE ON FUNCTION public.is_conversation_member(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_conversation_member(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_conversation_admin(target_conversation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.conversation_members WHERE conversation_id = target_conversation_id AND user_id = (select auth.uid()) AND role IN ('owner', 'admin'));
$$;
REVOKE EXECUTE ON FUNCTION public.is_conversation_admin(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_conversation_admin(uuid) TO authenticated, service_role;

CREATE POLICY "Members can read conversations" ON public.conversations FOR SELECT TO authenticated USING (public.is_conversation_member(id));
CREATE POLICY "Group administrators can edit conversations" ON public.conversations FOR UPDATE TO authenticated USING (public.is_conversation_admin(id)) WITH CHECK (public.is_conversation_admin(id));
CREATE POLICY "Group owners can delete conversations" ON public.conversations FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM public.conversation_members cm WHERE cm.conversation_id = id AND cm.user_id = (select auth.uid()) AND cm.role = 'owner'));
CREATE POLICY "Members can read conversation membership" ON public.conversation_members FOR SELECT TO authenticated USING (public.is_conversation_member(conversation_id));
CREATE POLICY "Members can update their own chat preferences" ON public.conversation_members FOR UPDATE TO authenticated USING (user_id = (select auth.uid()) AND public.is_conversation_member(conversation_id)) WITH CHECK (user_id = (select auth.uid()) AND public.is_conversation_member(conversation_id));
CREATE POLICY "Members can leave and admins can remove" ON public.conversation_members FOR DELETE TO authenticated USING (user_id = (select auth.uid()) OR public.is_conversation_admin(conversation_id));

CREATE TABLE public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE CASCADE,
  channel_id uuid REFERENCES public.channels(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL,
  body text NOT NULL DEFAULT '',
  message_type text NOT NULL DEFAULT 'text',
  reply_to_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
  forwarded_from_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
  encrypted boolean NOT NULL DEFAULT false,
  encryption_iv text,
  metadata jsonb NOT NULL DEFAULT '{}',
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT exactly_one_message_location CHECK (num_nonnulls(conversation_id, channel_id) = 1),
  CONSTRAINT message_type_valid CHECK (message_type IN ('text', 'image', 'video', 'document', 'voice', 'audio', 'sticker', 'gif', 'system'))
);
GRANT SELECT, INSERT ON public.messages TO authenticated;
GRANT UPDATE (body, edited_at, deleted_at) ON public.messages TO authenticated;
GRANT ALL ON public.messages TO service_role;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
CREATE INDEX messages_conversation_idx ON public.messages (conversation_id, created_at DESC);
CREATE INDEX messages_channel_idx ON public.messages (channel_id, created_at DESC);
CREATE INDEX messages_sender_idx ON public.messages (sender_id, created_at DESC);
CREATE INDEX messages_reply_idx ON public.messages (reply_to_id);
CREATE INDEX messages_forwarded_idx ON public.messages (forwarded_from_id);

CREATE OR REPLACE FUNCTION public.can_read_message_location(target_conversation_id uuid, target_channel_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (target_conversation_id IS NOT NULL AND public.is_conversation_member(target_conversation_id))
    OR (target_channel_id IS NOT NULL AND public.is_channel_member(target_channel_id));
$$;
REVOKE EXECUTE ON FUNCTION public.can_read_message_location(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_read_message_location(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_post_message_location(target_conversation_id uuid, target_channel_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_consented() AND ((target_conversation_id IS NOT NULL AND public.is_conversation_member(target_conversation_id))
    OR (target_channel_id IS NOT NULL AND public.is_channel_member(target_channel_id) AND EXISTS (
      SELECT 1 FROM public.channels c WHERE c.id = target_channel_id AND c.type <> 'announcements' AND public.has_server_permission(c.server_id, 'send_messages')
    )));
$$;
REVOKE EXECUTE ON FUNCTION public.can_post_message_location(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_post_message_location(uuid, uuid) TO authenticated, service_role;

CREATE POLICY "Members can read accessible messages" ON public.messages FOR SELECT TO authenticated USING (public.can_read_message_location(conversation_id, channel_id));
CREATE POLICY "Members can send messages" ON public.messages FOR INSERT TO authenticated WITH CHECK (sender_id = (select auth.uid()) AND public.can_post_message_location(conversation_id, channel_id));
CREATE POLICY "Senders can edit or soft-delete messages" ON public.messages FOR UPDATE TO authenticated USING (sender_id = (select auth.uid())) WITH CHECK (sender_id = (select auth.uid()));

CREATE TABLE public.message_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, DELETE ON public.message_attachments TO authenticated;
GRANT ALL ON public.message_attachments TO service_role;
ALTER TABLE public.message_attachments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members can read message attachments" ON public.message_attachments FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.messages m WHERE m.id = message_id AND public.can_read_message_location(m.conversation_id, m.channel_id)));
CREATE POLICY "Senders can attach files to their messages" ON public.message_attachments FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.messages m WHERE m.id = message_id AND m.sender_id = (select auth.uid())));
CREATE POLICY "Senders can remove their attachments" ON public.message_attachments FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM public.messages m WHERE m.id = message_id AND m.sender_id = (select auth.uid())));
CREATE INDEX message_attachments_message_idx ON public.message_attachments (message_id);
CREATE UNIQUE INDEX message_attachments_path_idx ON public.message_attachments (storage_path);

CREATE TABLE public.message_reactions (
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  emoji text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id, emoji)
);
GRANT SELECT, INSERT, DELETE ON public.message_reactions TO authenticated;
GRANT ALL ON public.message_reactions TO service_role;
ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members can read reactions" ON public.message_reactions FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.messages m WHERE m.id = message_id AND public.can_read_message_location(m.conversation_id, m.channel_id)));
CREATE POLICY "Members can react" ON public.message_reactions FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()) AND EXISTS (SELECT 1 FROM public.messages m WHERE m.id = message_id AND public.can_read_message_location(m.conversation_id, m.channel_id)));
CREATE POLICY "Users can remove their reactions" ON public.message_reactions FOR DELETE TO authenticated USING (user_id = (select auth.uid()));
CREATE INDEX message_reactions_user_idx ON public.message_reactions (user_id);

CREATE TABLE public.message_stars (
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id)
);
GRANT SELECT, INSERT, DELETE ON public.message_stars TO authenticated;
GRANT ALL ON public.message_stars TO service_role;
ALTER TABLE public.message_stars ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage their starred messages" ON public.message_stars FOR ALL TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()) AND EXISTS (SELECT 1 FROM public.messages m WHERE m.id = message_id AND public.can_read_message_location(m.conversation_id, m.channel_id)));
CREATE INDEX message_stars_user_idx ON public.message_stars (user_id, created_at DESC);

CREATE TABLE public.message_pins (
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  pinned_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id)
);
GRANT SELECT, INSERT, DELETE ON public.message_pins TO authenticated;
GRANT ALL ON public.message_pins TO service_role;
ALTER TABLE public.message_pins ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members can read pins" ON public.message_pins FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.messages m WHERE m.id = message_id AND public.can_read_message_location(m.conversation_id, m.channel_id)));
CREATE POLICY "Members can pin accessible messages" ON public.message_pins FOR INSERT TO authenticated WITH CHECK (pinned_by = (select auth.uid()) AND EXISTS (SELECT 1 FROM public.messages m WHERE m.id = message_id AND public.can_read_message_location(m.conversation_id, m.channel_id)));
CREATE POLICY "Members can unpin messages" ON public.message_pins FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM public.messages m WHERE m.id = message_id AND public.can_read_message_location(m.conversation_id, m.channel_id)));
CREATE INDEX message_pins_pinner_idx ON public.message_pins (pinned_by);

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  actor_id uuid,
  type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  entity_id uuid,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.notifications TO authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;
GRANT DELETE ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read their notifications" ON public.notifications FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY "Users can mark notifications read" ON public.notifications FOR UPDATE TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Users can dismiss notifications" ON public.notifications FOR DELETE TO authenticated USING (user_id = (select auth.uid()));
CREATE INDEX notifications_user_idx ON public.notifications (user_id, created_at DESC);
CREATE INDEX notifications_actor_idx ON public.notifications (actor_id);

CREATE TABLE public.calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE CASCADE,
  channel_id uuid REFERENCES public.channels(id) ON DELETE CASCADE,
  initiator_id uuid NOT NULL,
  kind text NOT NULL,
  status text NOT NULL DEFAULT 'ringing',
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT exactly_one_call_location CHECK (num_nonnulls(conversation_id, channel_id) = 1),
  CONSTRAINT call_kind_valid CHECK (kind IN ('voice', 'video')),
  CONSTRAINT call_status_valid CHECK (status IN ('ringing', 'active', 'ended', 'missed', 'rejected'))
);
GRANT SELECT, INSERT, UPDATE ON public.calls TO authenticated;
GRANT ALL ON public.calls TO service_role;
ALTER TABLE public.calls ENABLE ROW LEVEL SECURITY;
CREATE INDEX calls_conversation_idx ON public.calls (conversation_id, created_at DESC);
CREATE INDEX calls_channel_idx ON public.calls (channel_id, created_at DESC);
CREATE INDEX calls_initiator_idx ON public.calls (initiator_id, created_at DESC);

CREATE TABLE public.call_participants (
  call_id uuid NOT NULL REFERENCES public.calls(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'invited',
  joined_at timestamptz,
  left_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (call_id, user_id),
  CONSTRAINT participant_status_valid CHECK (status IN ('invited', 'joined', 'declined', 'left', 'missed'))
);
GRANT SELECT, INSERT, DELETE ON public.call_participants TO authenticated;
GRANT UPDATE (status, joined_at, left_at) ON public.call_participants TO authenticated;
GRANT ALL ON public.call_participants TO service_role;
ALTER TABLE public.call_participants ENABLE ROW LEVEL SECURITY;
CREATE INDEX call_participants_user_idx ON public.call_participants (user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.can_access_call(target_call_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.calls c
    WHERE c.id = target_call_id AND (c.initiator_id = (select auth.uid()) OR public.can_read_message_location(c.conversation_id, c.channel_id))
  );
$$;
REVOKE EXECUTE ON FUNCTION public.can_access_call(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_access_call(uuid) TO authenticated, service_role;

CREATE POLICY "Participants can read calls" ON public.calls FOR SELECT TO authenticated USING (public.can_read_message_location(conversation_id, channel_id));
CREATE POLICY "Members can start calls" ON public.calls FOR INSERT TO authenticated WITH CHECK (initiator_id = (select auth.uid()) AND public.can_read_message_location(conversation_id, channel_id));
CREATE POLICY "Participants can update call state" ON public.calls FOR UPDATE TO authenticated USING (public.can_access_call(id)) WITH CHECK (public.can_access_call(id));
CREATE POLICY "Participants can read call membership" ON public.call_participants FOR SELECT TO authenticated USING (public.can_access_call(call_id));
CREATE POLICY "Call initiators can invite participants" ON public.call_participants FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.calls c WHERE c.id = call_id AND c.initiator_id = (select auth.uid())));
CREATE POLICY "Users can update their participation" ON public.call_participants FOR UPDATE TO authenticated USING (user_id = (select auth.uid()) AND public.can_access_call(call_id)) WITH CHECK (user_id = (select auth.uid()) AND public.can_access_call(call_id));
CREATE POLICY "Users can leave calls" ON public.call_participants FOR DELETE TO authenticated USING (user_id = (select auth.uid()));

CREATE TABLE public.call_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id uuid NOT NULL REFERENCES public.calls(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL,
  recipient_id uuid NOT NULL,
  signal_type text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT signal_type_valid CHECK (signal_type IN ('offer', 'answer', 'candidate', 'end'))
);
GRANT SELECT, INSERT ON public.call_signals TO authenticated;
GRANT ALL ON public.call_signals TO service_role;
ALTER TABLE public.call_signals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signal participants can read signals" ON public.call_signals FOR SELECT TO authenticated USING ((sender_id = (select auth.uid()) OR recipient_id = (select auth.uid())) AND public.can_access_call(call_id));
CREATE POLICY "Call participants can send signals" ON public.call_signals FOR INSERT TO authenticated WITH CHECK (sender_id = (select auth.uid()) AND public.can_access_call(call_id));
CREATE INDEX call_signals_recipient_idx ON public.call_signals (recipient_id, created_at);
CREATE INDEX call_signals_call_idx ON public.call_signals (call_id, created_at);
CREATE INDEX call_signals_sender_idx ON public.call_signals (sender_id);

CREATE TABLE public.ai_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  title text NOT NULL DEFAULT 'New conversation',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_conversations TO authenticated;
GRANT ALL ON public.ai_conversations TO service_role;
ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage their AI conversations" ON public.ai_conversations FOR ALL TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()) AND public.has_consented());
CREATE INDEX ai_conversations_user_idx ON public.ai_conversations (user_id, updated_at DESC);

CREATE TABLE public.ai_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  role text NOT NULL,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_role_valid CHECK (role IN ('user', 'assistant'))
);
GRANT SELECT, INSERT, DELETE ON public.ai_messages TO authenticated;
GRANT ALL ON public.ai_messages TO service_role;
ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage messages in their AI conversations" ON public.ai_messages FOR ALL TO authenticated USING (EXISTS (SELECT 1 FROM public.ai_conversations ac WHERE ac.id = conversation_id AND ac.user_id = (select auth.uid()))) WITH CHECK (EXISTS (SELECT 1 FROM public.ai_conversations ac WHERE ac.id = conversation_id AND ac.user_id = (select auth.uid())));
CREATE INDEX ai_messages_conversation_idx ON public.ai_messages (conversation_id, created_at);

CREATE OR REPLACE FUNCTION public.create_direct_conversation(target_user_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result_id uuid;
  pair_key text;
BEGIN
  IF (select auth.uid()) IS NULL OR NOT public.has_consented() THEN RAISE EXCEPTION 'Privacy onboarding must be completed'; END IF;
  IF target_user_id = (select auth.uid()) THEN RAISE EXCEPTION 'Choose another member'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = target_user_id) THEN RAISE EXCEPTION 'Member not found'; END IF;
  IF EXISTS (SELECT 1 FROM public.contacts WHERE owner_id = target_user_id AND contact_user_id = (select auth.uid()) AND blocked = true) THEN RAISE EXCEPTION 'Conversation unavailable'; END IF;
  pair_key := LEAST((select auth.uid())::text, target_user_id::text) || ':' || GREATEST((select auth.uid())::text, target_user_id::text);
  SELECT id INTO result_id FROM public.conversations WHERE direct_key = pair_key;
  IF result_id IS NOT NULL THEN RETURN result_id; END IF;
  INSERT INTO public.conversations (type, direct_key, created_by, encryption_required) VALUES ('direct', pair_key, (select auth.uid()), true) RETURNING id INTO result_id;
  INSERT INTO public.conversation_members (conversation_id, user_id, role) VALUES (result_id, (select auth.uid()), 'owner'), (result_id, target_user_id, 'member');
  RETURN result_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_direct_conversation(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_direct_conversation(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_group_conversation(group_title text, member_ids uuid[])
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result_id uuid;
  member_id uuid;
BEGIN
  IF (select auth.uid()) IS NULL OR NOT public.has_consented() THEN RAISE EXCEPTION 'Privacy onboarding must be completed'; END IF;
  IF length(trim(group_title)) < 2 OR length(group_title) > 80 THEN RAISE EXCEPTION 'Group name must be between 2 and 80 characters'; END IF;
  INSERT INTO public.conversations (type, title, created_by, encryption_required) VALUES ('group', trim(group_title), (select auth.uid()), false) RETURNING id INTO result_id;
  INSERT INTO public.conversation_members (conversation_id, user_id, role) VALUES (result_id, (select auth.uid()), 'owner');
  FOREACH member_id IN ARRAY member_ids LOOP
    IF member_id <> (select auth.uid()) AND EXISTS (SELECT 1 FROM public.profiles WHERE id = member_id) THEN
      INSERT INTO public.conversation_members (conversation_id, user_id, role) VALUES (result_id, member_id, 'member') ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;
  RETURN result_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_group_conversation(text, uuid[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_group_conversation(text, uuid[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.notify_message_recipients()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.conversation_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, actor_id, type, title, body, entity_id)
    SELECT cm.user_id, NEW.sender_id, 'message', 'New message', CASE WHEN NEW.encrypted THEN 'Encrypted message' ELSE left(NEW.body, 120) END, NEW.conversation_id
    FROM public.conversation_members cm
    LEFT JOIN public.user_settings us ON us.user_id = cm.user_id
    WHERE cm.conversation_id = NEW.conversation_id AND cm.user_id <> NEW.sender_id AND cm.muted = false AND COALESCE(us.notification_messages, true) = true;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notify_message_recipients() FROM public, anon;
CREATE TRIGGER message_notification_trigger AFTER INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.notify_message_recipients();

CREATE OR REPLACE FUNCTION public.notify_friend_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.notifications (user_id, actor_id, type, title, body, entity_id)
  VALUES (NEW.recipient_id, NEW.sender_id, 'friend_request', 'New connection request', 'Someone would like to connect with you.', NEW.id);
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notify_friend_request() FROM public, anon;
CREATE TRIGGER friend_request_notification_trigger AFTER INSERT ON public.friend_requests FOR EACH ROW EXECUTE FUNCTION public.notify_friend_request();

CREATE TRIGGER conversations_updated_at BEFORE UPDATE ON public.conversations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER ai_conversations_updated_at BEFORE UPDATE ON public.ai_conversations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP POLICY "Users can view their avatar files" ON storage.objects;
CREATE POLICY "Signed-in users can view avatar files" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'avatars');
CREATE POLICY "Users can upload message attachments" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'message-attachments' AND (storage.foldername(name))[1] = (select auth.uid())::text AND public.has_consented());
CREATE POLICY "Members can view message attachments" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'message-attachments' AND EXISTS (SELECT 1 FROM public.message_attachments ma WHERE ma.storage_path = name AND EXISTS (SELECT 1 FROM public.messages m WHERE m.id = ma.message_id AND public.can_read_message_location(m.conversation_id, m.channel_id))));
CREATE POLICY "Users can delete their uploaded attachments" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'message-attachments' AND (storage.foldername(name))[1] = (select auth.uid())::text);

ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.message_reactions;
ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
ALTER PUBLICATION supabase_realtime ADD TABLE public.friend_requests;
ALTER PUBLICATION supabase_realtime ADD TABLE public.call_signals;
ALTER PUBLICATION supabase_realtime ADD TABLE public.calls;
ALTER PUBLICATION supabase_realtime ADD TABLE public.announcements;