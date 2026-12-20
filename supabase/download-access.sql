drop policy if exists "Authenticated users can download the installer" on storage.objects;

create policy "Authenticated users can download the installer"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'app-downloads'
  and name = 'EJCrosshairStudio-Setup.exe'
  and (auth.jwt() -> 'app_metadata' ->> 'provider') = 'discord'
);
