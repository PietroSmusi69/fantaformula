begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('ff-badges','ff-badges',false,2097152,array['image/webp']);
create policy ff_private on storage.objects as restrictive for all to anon,authenticated
using (bucket_id <> 'ff-badges') with check (bucket_id <> 'ff-badges');
commit;
