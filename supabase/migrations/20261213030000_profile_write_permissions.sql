-- Profile ownership must not grant access to authorization or identity fields.
-- Signup profiles are created by handle_new_user(); administrative role changes
-- go through the checked SECURITY DEFINER admin_set_user_role() RPC.
REVOKE INSERT, UPDATE ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
REVOKE INSERT (id, email, display_name, role, audience_type, publication, created_at),
       UPDATE (id, email, display_name, role, audience_type, publication, created_at)
  ON TABLE public.profiles FROM PUBLIC, anon, authenticated;

GRANT UPDATE (display_name, audience_type, publication)
  ON TABLE public.profiles TO authenticated;

DROP POLICY "Users can insert own profile" ON public.profiles;
