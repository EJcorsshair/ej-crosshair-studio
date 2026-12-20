# Discord login, administrator dashboard, and private downloads

The public site is `https://ejcorsshair.github.io/ej-crosshair-studio/`. Discord login is handled by Supabase Auth and requests the `identify` and `guilds` scopes so the dashboard button can be limited to server administrators. Edge Functions verify the signed-in Discord account's server-administrator permission before allowing dashboard actions or sending a message. The Discord bot token stays in Supabase secrets and is never sent to the browser.

The dashboard button can add the bot to an **existing** Discord server. Discord does not let this static website create a server for you; create the server in Discord first.

## 1. Configure Discord login

1. In the [Discord Developer Portal](https://discord.com/developers/applications), create an application and enable its **Guild Install** context.
2. In **OAuth2**, add this redirect URL and save it: `https://gvrkxzrxgpsuqpxqmkdl.supabase.co/auth/v1/callback`.
3. Copy the application's **Client ID** and **Client Secret**.
4. In Supabase, open **Authentication → Providers → Discord**, enable Discord, enter those two values, and save.
5. In **Authentication → URL Configuration**, set **Site URL** to `https://ejcorsshair.github.io/ej-crosshair-studio/` and add the same URL under **Redirect URLs**.

## 2. Create and install the bot

1. In the Discord application, open **Bot** and create a bot. Copy its token; never put it in website code or send it in chat. Enable **Server Members Intent** so the backend can verify members' administrator permissions.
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

4. Run `supabase/discord-setup.sql` in the Supabase **SQL Editor**. Run it again when updating an existing installation so the legacy role columns become nullable. The tables deny direct access to browser users; only the Edge Functions use the service role.
5. In **Storage**, keep the `app-downloads` bucket private and upload `EJCrosshairStudio-Setup.exe` to its root. Run `supabase/download-access.sql` to ensure only Discord-authenticated users can request the installer.

## 3. Connect and configure the server in the website

1. Sign in with Discord. Only server owners and members with the Discord **Administrator** permission can open **Dashboard**. Click **Add bot to server**, select your existing server, and approve View Channels, Send Messages, and Manage Channels.
2. In Discord, enable **User Settings → Advanced → Developer Mode**. Right-click the server icon/name and copy its ID.
3. Paste the server ID into the dashboard and load the channel plan. After reviewing the categories and confirming, the bot creates any missing parts of the 21-channel, five-category layout: the original `welcome`, `announcements`, `community`, and `support` channels; information channels; CS2/VALORANT community and support channels; and three voice rooms. Existing categories and channels are never moved, modified, or deleted. Repeating setup fills in missing items without duplicating those already present. If Discord rate-limits channel creation, wait and run the setup again to continue safely.
4. Select a message channel and click **Save Discord setup**. The server owner or an administrator is checked server-side for every configuration request.
5. Only the server owner or a member with the Discord **Administrator** permission can send messages. Messages are limited to one per user every 30 seconds; Discord mentions are disabled to prevent accidental pings.

## Private installer downloads

Downloads still require Discord sign-in. The website requests a temporary signed URL from the private Storage bucket; the installer must not be added back to this public repository. Use a freshly rebuilt installer when publishing app updates. The local build is at `CrosshairApp\installer_output\EJCrosshairStudio-Setup.exe`.

Verify that an administrator can configure the server and send a message, and that a non-administrator cannot see the dashboard or post even when calling the Edge Function directly. Also test that repeated baseline setup does not duplicate channels and test a download while signed in. The website login and message features are not fully active until Discord Auth is enabled, the Edge Function secrets are set, the SQL is run, the bot is installed, and both functions are deployed.
