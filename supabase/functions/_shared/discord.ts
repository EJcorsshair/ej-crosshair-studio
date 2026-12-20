import { createClient, type User } from "https://esm.sh/@supabase/supabase-js@2";

const siteOrigin = "https://ejcorsshair.github.io";

export const corsHeaders = {
  "Access-Control-Allow-Origin": siteOrigin,
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export class DiscordApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function authenticateDiscordUser(request: Request) {
  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    throw new HttpError(401, "Please sign in with Discord.");
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) {
    throw new HttpError(503, "The sign-in service is not configured.");
  }

  const supabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new HttpError(401, "Please sign in with Discord.");

  const user = data.user as User;
  const appMetadata = user.app_metadata as Record<string, unknown> | undefined;
  if (appMetadata?.provider !== "discord") {
    throw new HttpError(403, "Please sign in with Discord.");
  }
  const discordIdentity = user.identities?.find((identity) => identity.provider === "discord");
  const identityData = discordIdentity?.identity_data as Record<string, unknown> | undefined;
  const metadata = user.user_metadata as Record<string, unknown> | undefined;
  const discordUserId = [
    identityData?.sub,
    identityData?.id,
    metadata?.sub,
    metadata?.provider_id,
  ].find((value): value is string => typeof value === "string" && /^\d{17,20}$/.test(value));

  if (!discordUserId) throw new HttpError(403, "Your Discord account could not be verified.");
  return { user, discordUserId };
}

export function createServiceClient() {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    throw new HttpError(503, "The Discord backend is not configured.");
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export function getDiscordBotToken(): string {
  const token = Deno.env.get("DISCORD_BOT_TOKEN");
  if (!token) throw new HttpError(503, "The Discord bot is not configured.");
  return token;
}

export async function discordApi<T>(
  botToken: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bot ${botToken}`);
  headers.set("Content-Type", "application/json");
  const response = await fetch(`https://discord.com/api/v10${path}`, {
    ...init,
    headers,
  });
  const responseText = await response.text();
  let responseBody: unknown = null;
  if (responseText) {
    try {
      responseBody = JSON.parse(responseText);
    } catch {
      responseBody = null;
    }
  }
  if (!response.ok) {
    const message = typeof responseBody === "object" && responseBody !== null &&
      "message" in responseBody && typeof responseBody.message === "string"
      ? responseBody.message
      : "Discord returned an error.";
    throw new DiscordApiError(response.status, message);
  }
  return responseBody as T;
}

export type DiscordRole = {
  id: string;
  name: string;
  permissions: string;
  managed: boolean;
};

export type DiscordChannel = {
  id: string;
  name: string;
  type: number;
  parent_id?: string | null;
};

type DiscordGuild = { id: string; name: string; owner_id: string };
type DiscordMember = { roles: string[] };

export function hasAdministratorPermission(permissions: string): boolean {
  return /^\d+$/.test(permissions) && (BigInt(permissions) & 8n) !== 0n;
}

export async function requireAnyGuildAdmin(
  accessToken: unknown,
  discordUserId: string,
) {
  if (typeof accessToken !== "string" || !accessToken) {
    throw new HttpError(403, "Sign in with Discord again to verify server administrator access.");
  }

  const headers = { Authorization: `Bearer ${accessToken}` };
  const [userResponse, guildsResponse] = await Promise.all([
    fetch("https://discord.com/api/v10/users/@me", { headers }),
    fetch("https://discord.com/api/v10/users/@me/guilds", { headers }),
  ]);
  if (userResponse.status === 401 || guildsResponse.status === 401) {
    throw new HttpError(401, "Sign in with Discord again to verify server administrator access.");
  }
  if (!userResponse.ok || !guildsResponse.ok) {
    throw new HttpError(502, "Could not verify Discord server administrator access.");
  }

  const user = await userResponse.json() as { id?: string };
  const guilds = await guildsResponse.json() as Array<{
    owner?: boolean;
    permissions?: string;
  }>;
  if (user.id !== discordUserId) {
    throw new HttpError(403, "Your Discord account could not be verified.");
  }
  const isAdmin = guilds.some((guild) =>
    guild.owner === true ||
    (typeof guild.permissions === "string" &&
      hasAdministratorPermission(guild.permissions))
  );
  if (!isAdmin) {
    throw new HttpError(403, "Only a server owner or administrator can access the dashboard.");
  }
}

export async function requireGuildAdmin(
  botToken: string,
  guildId: string,
  discordUserId: string,
) {
  const [guild, member, roles] = await Promise.all([
    discordApi<DiscordGuild>(botToken, `/guilds/${guildId}`),
    discordApi<DiscordMember>(botToken, `/guilds/${guildId}/members/${discordUserId}`),
    discordApi<DiscordRole[]>(botToken, `/guilds/${guildId}/roles`),
  ]);

  if (guild.owner_id === discordUserId) return { guild, roles };
  const memberRoleIds = new Set([guildId, ...member.roles]);
  const isAdmin = roles.some((role) =>
    memberRoleIds.has(role.id) && hasAdministratorPermission(role.permissions)
  );
  if (!isAdmin) {
    throw new HttpError(403, "Only a server owner or administrator can configure Discord.");
  }
  return { guild, roles };
}

export function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) return jsonResponse({ error: error.message }, error.status);
  if (error instanceof DiscordApiError) {
    if (error.status === 401) {
      return jsonResponse({ error: "The Discord bot credentials are invalid." }, 503);
    }
    if (error.status === 403) {
      return jsonResponse({ error: "The bot cannot access that server or perform this action. Check that it has View Channels, Send Messages, and Manage Channels permissions." }, 403);
    }
    if (error.status === 404) {
      return jsonResponse({ error: "The bot could not find that server or member. Check the server ID and make sure the bot is installed." }, 404);
    }
    if (error.status === 429) {
      return jsonResponse({ error: "Discord is rate-limiting requests. Please try again shortly." }, 429);
    }
  }
  console.error("Discord backend request failed.", error);
  return jsonResponse({ error: "The Discord request failed. Please try again later." }, 500);
}
