import { clientId, supabaseUrl } from "./sso-config.mjs";

export const configured = Boolean(clientId && supabaseUrl);
let managerPromise;

function manager() {
  managerPromise ??= import("https://esm.sh/oidc-client-ts@3.5.0?bundle").then(
    ({ UserManager, WebStorageStateStore }) => new UserManager({
      authority: new URL("/auth/v1", supabaseUrl).href,
      client_id: clientId,
      redirect_uri: new URL("index.html", import.meta.url).href,
      response_type: "code",
      scope: "openid email",
      loadUserInfo: false,
      automaticSilentRenew: false,
      monitorSession: false,
      stateStore: new WebStorageStateStore({ store: sessionStorage }),
      userStore: new WebStorageStateStore({ store: localStorage }),
    }),
  );
  return managerPromise;
}

export async function beginSignIn(destination) {
  const client = await manager();
  await client.signinRedirect({ state: { search: destination.search, hash: destination.hash } });
}

export async function finishSignIn() {
  const client = await manager();
  return client.signinRedirectCallback();
}

export async function currentUser() {
  if (!configured) return null;
  const client = await manager();
  const user = await client.getUser();
  if (!user?.expired) return user;
  if (!user.refresh_token) return null;
  try {
    return await client.signinSilent();
  } catch {
    // A revoked or expired refresh token requires a new authorization.
    return null;
  }
}

export async function endSession() {
  if (configured) await (await manager()).removeUser();
}
