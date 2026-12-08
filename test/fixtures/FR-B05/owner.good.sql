create policy "own folder"
on storage.objects for select
to authenticated
using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
