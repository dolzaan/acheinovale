import { Capacitor } from "@capacitor/core";

/** Verdadeiro quando o site está rodando dentro do app Android (Capacitor). */
export function isNativeApp() {
  return Capacitor.isNativePlatform();
}

let initialized: Promise<void> | null = null;

/**
 * Abre o seletor de contas Google do próprio celular e devolve o ID token.
 * O botão do Google Identity Services não funciona no WebView do app: o Google
 * bloqueia login em navegadores embutidos.
 *
 * `hashedNonce` vai no token; o nonce original é o que o Supabase recebe.
 */
export async function getNativeGoogleIdToken({
  webClientId,
  hashedNonce,
}: {
  webClientId: string;
  hashedNonce: string;
}): Promise<string | null> {
  const { SocialLogin } = await import("@capgo/capacitor-social-login");

  initialized ??= SocialLogin.initialize({ google: { webClientId } }).catch((error: unknown) => {
    initialized = null;
    throw error;
  });
  await initialized;

  const { result } = await SocialLogin.login({
    provider: "google",
    options: { nonce: hashedNonce },
  });

  return "idToken" in result ? result.idToken ?? null : null;
}

/** Cancelamento pelo usuário não deve aparecer como erro na tela. */
export function isGoogleLoginCancel(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /cancel/i.test(message);
}
