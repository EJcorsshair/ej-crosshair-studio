# Discord login, administrator dashboard, and private downloads

The public site is `https://ejcorsshair.github.io/ej-crosshair-studio/`. Discord login is handled by Supabase Auth and requests the `identify` and `guilds.join` scopes so a user can explicitly authorize automatic joining of access server `1583982431084486783`. The dashboard requires both Discord's **Administrator** permission and role `1584027398230249482` in that server. Managing installer releases additionally requires Developer role `1584032580137783497`. Channel setup, message posting, and release actions are restricted to the same server. These checks run in the Edge Functions. The Discord bot token stays in Supabase secrets and is never sent to the browser.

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

3. If using the CLI, sign in and link the project:

   ```powershell
   supabase login
   supabase link --project-ref gvrkxzrxgpsuqpxqmkdl
   ```

4. Run `supabase/discord-setup.sql` and `supabase/app-analytics.sql` in the Supabase **SQL Editor** before deploying the analytics function. Run `discord-setup.sql` again when updating an existing installation so the legacy role columns become nullable. The analytics SQL creates a private aggregate table and service-role-only functions used by the login, download, and admin metrics endpoint.
5. Deploy `discord-config`, `discord-post-message`, `discord-release`, and `app-analytics`:

   ```powershell
   supabase functions deploy discord-config
   supabase functions deploy discord-post-message
   supabase functions deploy discord-release
   supabase functions deploy app-analytics
   ```

6. In **Storage**, keep the `app-downloads` bucket private and upload `EJCrosshairStudio-Setup.exe` to its root. Run `supabase/download-access.sql` to ensure only Discord-authenticated users can request the installer.

On login, Discord asks the user to approve the `guilds.join` scope. After approval, the backend adds the user to the existing access server; users already in it are left as-is. The bot must be installed in that server with **Create Invite** permission as well as the existing dashboard permissions. Update its install permissions and reauthorize it if it was installed before this permission was added. Existing users must sign out and sign in again once to approve the new OAuth scope. If Discord does not provide a valid authorization or the bot cannot add the member, login still succeeds and the account menu reports that automatic joining was unavailable.

The dashboard usage panel counts unique Discord accounts that have signed in, accounts active in the last 30 days, installer download links issued, and unique downloaders. Counts begin after the analytics SQL and function are deployed. Account IDs are not stored in the metrics table; the backend uses a keyed HMAC to count unique accounts. A generated download link is not proof that the installer finished downloading, was installed, or launched. The website-only repository does not track launches or active usage of the separate Windows application.

## 3. Connect and configure the server in the website

1. Sign in with Discord. Only members with the Discord **Administrator** permission and role `1584027398230249482` in server `1583982431084486783` can open **Dashboard**. Setup and message posting are restricted to that server. Click **Add bot to server**; the invite is preselected for the access server. Approve Create Invite, View Channels, Send Messages, Manage Channels, Connect, and Speak. Reauthorize an already-installed bot to add any missing permissions.
2. The dashboard uses access server `1583982431084486783`; its server ID is fixed.
3. Load the channel plan and confirm it. The bot creates any missing parts of the 21-channel, five-category layout: the original `welcome`, `announcements`, `community`, and `support` channels; information channels; CS2/VALORANT community and support channels; and three voice rooms. On new channels, everyone can read information channels but only the existing access role can post there; community and support channels are open for posting, and voice channels are open. Existing channels and role-level permissions are never changed. Repeating setup fills in missing items without duplicating or modifying existing content. If Discord rate-limits channel creation, wait and run the setup again to continue safely.
4. Select a default channel for manual messages and click **Save Discord setup**. The role and administrator requirements are checked server-side for every configuration request.
5. Only users with the required access-server role and administrator permission on that server can send messages. News/announcement templates are fixed to channel `1584020225958084701`, and event templates to `1584020227883012150`; the Edge Function enforces those routes regardless of the website form. Other messages can target a manually entered channel ID, but only text or announcement channels belonging to the configured server are accepted. Enable Discord Developer Mode, right-click the channel, and choose **Copy Channel ID** to find it. Messages are limited to one per user every 30 seconds; Discord mentions are disabled to prevent accidental pings.

## Private installer downloads

Downloads still require Discord sign-in. The website requests a temporary signed URL from the private Storage bucket; the installer must not be added back to this public repository. Use a freshly rebuilt installer when publishing app updates. The local build is at `CrosshairApp\installer_output\EJCrosshairStudio-Setup.exe`.

Dashboard members with the additional Developer role can publish releases from the dashboard. Select the rebuilt `.exe`, enter its version and release notes, and confirm the upload. The signed upload replaces `app-downloads/EJCrosshairStudio-Setup.exe`; after it succeeds, the dashboard announces the release in channel `1584027188703924306` with a link to the public website. If the Discord post fails after the file upload, use **Retry Discord announcement**; the installer is already updated. The upload token is generated by the server for this single fixed object, and the bucket stays private.

Verify that a user with the required role and administrator access can configure the server and send a message, and that a user without the role is denied by both the dashboard UI and Edge Functions. Confirm that new channel overwrites follow the access plan and rerunning setup does not change existing channels or roles. Also test a download while signed in. The website login and message features are not fully active until Discord Auth is enabled, the Edge Function secrets are set, the SQL is run, the bot is installed, and both functions are deployed.
