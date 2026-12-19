# Private installer download setup

The website is hosted as a static GitHub Pages site. The installer must not remain in the public `downloads` folder: a sign-in prompt in the browser alone cannot protect a public file URL. Supabase Auth and a **private** Supabase Storage bucket provide the authentication and file access checks.

## Configure Supabase

1. Create a Supabase project.
2. In **Storage**, create a private bucket named `app-downloads` (do not enable public access).
3. Upload `EJCrosshairStudio-Setup.exe` to the root of that bucket. The local build currently exists at `CrosshairApp\installer_output\EJCrosshairStudio-Setup.exe`; use the freshly rebuilt installer when publishing new app changes. Do not put the installer back in this website repository.
4. In **SQL Editor**, run the contents of `supabase/download-access.sql`. It grants authenticated users read access only to that exact installer object.
5. In **Authentication → URL Configuration**, set the site URL to `https://ejcorsshair.github.io/ej-crosshair-studio/` and allow that URL as a redirect URL.
6. In **Authentication → Providers**, keep Email enabled. Email confirmation is recommended.
7. Copy the project's URL and **anon/public** key from **Project Settings → API** into `SUPABASE_URL` and `SUPABASE_ANON_KEY` near the top of the website's main script in `index.html`. The anon key is intended for browser use; never put a `service_role` or secret key in this file.
8. Publish the site changes. The sign-in flow is not active until these settings are filled in and the installer is in the private bucket.

Visitors can create an account with an email and password, confirm their email if required by the project's settings, and sign in to download. This requires an account but allows anyone to register; it is not an invite-only friends list.

## Verify before sharing

- Confirm the bucket is private and the object name matches exactly.
- In a signed-out/private browser window, check that the website asks for sign-in and that a direct Storage object URL does not return the installer.
- Create/sign in to a test account and verify the download works. The website creates a temporary signed URL that expires after 60 seconds.
- Remove the old public installer from the published GitHub Pages site. Anyone with its old public URL can otherwise bypass the new sign-in.
