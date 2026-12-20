CREATE OR REPLACE FUNCTION public.can_view_profile(target_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $function$
  SELECT (select auth.uid()) IS NOT NULL AND (
    target_user_id = (select auth.uid())
    OR (
      NOT EXISTS (
        SELECT 1 FROM public.contacts blocked
        WHERE blocked.blocked = true
          AND (
            (blocked.owner_id = target_user_id AND blocked.contact_user_id = (select auth.uid()))
            OR (blocked.owner_id = (select auth.uid()) AND blocked.contact_user_id = target_user_id)
          )
      )
      AND (
        EXISTS (
          SELECT 1 FROM public.contacts c
          WHERE c.owner_id = (select auth.uid())
            AND c.contact_user_id = target_user_id
            AND c.blocked = false
        )
        OR EXISTS (
          SELECT 1 FROM public.friend_requests fr
          WHERE fr.status = 'accepted'
            AND (
              (fr.sender_id = (select auth.uid()) AND fr.recipient_id = target_user_id)
              OR (fr.recipient_id = (select auth.uid()) AND fr.sender_id = target_user_id)
            )
        )
        OR EXISTS (
          SELECT 1
          FROM public.conversation_members viewer_membership
          JOIN public.conversation_members target_membership
            ON target_membership.conversation_id = viewer_membership.conversation_id
          WHERE viewer_membership.user_id = (select auth.uid())
            AND target_membership.user_id = target_user_id
        )
        OR EXISTS (
          SELECT 1
          FROM public.server_members viewer_membership
          JOIN public.server_members target_membership
            ON target_membership.server_id = viewer_membership.server_id
          WHERE viewer_membership.user_id = (select auth.uid())
            AND target_membership.user_id = target_user_id
        )
      )
    )
  );
$function$;

REVOKE ALL ON FUNCTION public.can_view_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_profile(uuid) TO authenticated, service_role;

DROP POLICY "Signed-in users can discover profiles" ON public.profiles;
CREATE POLICY "Signed-in users can discover profiles" ON public.profiles
  FOR SELECT
  TO authenticated
  USING (public.can_view_profile(id));

DROP POLICY "Signed-in users can view avatar files" ON storage.objects;
CREATE POLICY "Signed-in users can view avatar files" ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (
      owner_id = (select auth.uid())::text
      OR (
        (storage.foldername(name))[1] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
        AND public.can_view_profile(((storage.foldername(name))[1])::uuid)
      )
    )
  );