create policy "anyone signed in reads public files"
on storage.objects for select
to authenticated
using (bucket_id = concat('pub', 'lic') and date_trunc('day', created_at) <= now());
