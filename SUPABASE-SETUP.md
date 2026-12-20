# Discord login, role-gated messages, and private downloads

The public site is `https://ejcorsshair.github.io/ej-crosshair-studio/`. Discord login is handled by Supabase Auth. Edge Functions verify the signed-in Discord account's server membership and role before sending a message. The Discord bot token stays in Supabase secrets and is never sent to the browser.

The dashboard button can add the bot to an **existing** Discord server. Discord does not let this static website create a server for you; create the server in Discord first.

## 1. Configure Discord login

1. In the [Discord Developer Portal](https://discord.com/developers/applications), create an application and enable its **Guild Install** context.
2. In **OAuth2**, add this redirect URL and save it: `https://gvrkxzrxgpsuqpxqmkdl.supabase.co/auth/v1/callback`.
3. Copy the application's **Client ID** and **Client Secret**.
4. In Supabase, open **Authentication → Providers → Discord**, enable Discord, enter those two values, and save.
5. In **Authentication → URL Configuration**, set **Site URL** to `https://ejcorsshair.github.io/ej-crosshair-studio/` and add the same URL under **Redirect URLs**.

## 2. Create and install the bot

1. In the Discord application, open **Bot** and create a bot. Copy its token; never put it in website code or send it in chat. Enable **Server Members Intent** so the backend can verify members' roles.
2. In Supabase **Edge Functions → Secrets**, add `DISCORD_CLIENT_ID` and `DISCORD_BOT_TOKEN`. Alternatively, use the CLI command below; never paste the bot token into website code:

   ```powershell
   supabase secrets set --project-ref gvrkxzrxgpsuqpxqmkdl DISCORD_CLIENT_ID=YOUR_CLIENT_ID DISCORD_BOT_TOKEN=YOUR_BOT_TOKEN
   ```

3. If using the CLI, sign in and link the project, then deploy `discord-config` and `discord-post-message`:

   ```powershell
   supabase login
   supabase link --project-ref gvrkxzrxgpsuqpxqmkdl
   supabase functions deploy discord-config
   supabase functions deploy discord-post-message
   ```

4. Run `supabase/discord-setup.sql` in the Supabase **SQL Editor**. The tables deny direct access to browser users; only the Edge Functions use the service role.
5. In **Storage**, keep the `app-downloads` bucket private and upload `EJCrosshairStudio-Setup.exe` to its root. Run `supabase/download-access.sql` to ensure only Discord-authenticated users can request the installer.

## 3. Connect and configure the server in the website

1. Sign in with Discord, open **Dashboard**, and click **Add bot to server**. Select the existing server and approve the requested permissions to view channels and send messages.
2. In Discord, enable **User Settings → Advanced → Developer Mode**. Right-click the server icon/name and copy its ID.
3. Paste the server ID into the dashboard and click **Load roles and channels**.
4. Select the required role (for example, `EJ`) and message channel (for example, `EJ crosshair studio`), then click **Save Discord setup**. Only the server owner or an administrator can save this configuration.
5. The website checks the user's Discord membership and selected role on the server for every message. Messages are limited to one per user every 30 seconds; Discord mentions are disabled to prevent accidental pings.

## Private installer downloads

Downloads still require Discord sign-in. The website requests a temporary signed URL from the private Storage bucket; the installer must not be added back to this public repository. Use a freshly rebuilt installer when publishing app updates. The local build is at `CrosshairApp\installer_output\EJCrosshairStudio-Setup.exe`.

Verify the role gate with an account that has the selected role and one without it. Also test a download while signed in. The website login and message features are not fully active until Discord Auth is enabled, the Edge Function secrets are set, the SQL is run, the bot is installed, and both functions are deployed.
