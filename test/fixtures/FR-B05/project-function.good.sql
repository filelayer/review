-- Storage policies that check the user inside a project function: scan does not read the
-- function body, so it does not claim the policy checks no user.
create policy "workspace members read files"
on storage.objects for select
to authenticated
using (bucket_id = 'files' and public.is_workspace_member(public.workspace_of_object(name)));

create policy "workspace members upload files"
on storage.objects for insert
to authenticated
with check (bucket_id = 'files' and public.is_workspace_member(public.workspace_of_object(name)));
