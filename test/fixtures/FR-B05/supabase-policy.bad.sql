create policy "authenticated can read documents"
on storage.objects for select
to authenticated
using (bucket_id = 'documents');
