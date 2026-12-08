"use client";

import Script from "next/script";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { getNativeGoogleIdToken, isGoogleLoginCancel, isNativeApp } from "@/lib/native/google-login";

const GOOGLE_CLIENT_ID =
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ??
  "889496887255-67su0lan0kbjr2vohjbiah50id142bhe.apps.googleusercontent.com";

type CredentialResponse = {
  credential?: string;
};

type GoogleIdentity = {
  accounts: {
    id: {
      initialize(options: {
        client_id: string;
        callback: (response: CredentialResponse) => void;
        nonce: string;
        use_fedcm_for_prompt: boolean;
      }): void;
      renderButton(
        element: HTMLElement,
        options: {
          type: "standard";
          theme: "outline";
          size: "large";
          shape: "rectangular";
          text: "continue_with";
          logo_alignment: "left";
          width: number;
        },
      ): void;
    };
  };
};

declare global {
  interface Window {
    google?: GoogleIdentity;
  }
}

const subscribeNoop = () => () => {};

async function createNonce() {
  const nonceBytes = crypto.getRandomValues(new Uint8Array(32));
  const nonce = btoa(String.fromCharCode(...nonceBytes));
  const encodedNonce = new TextEncoder().encode(nonce);
  const hashBuffer = await crypto.subtle.digest("SHA-256", encodedNonce);
  const hashedNonce = Array.from(new Uint8Array(hashBuffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

  return { nonce, hashedNonce };
}

export function GoogleSignInButton({ next }: { next: string }) {
  const buttonContainerRef = useRef<HTMLDivElement>(null);
  const [scriptReady, setScriptReady] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [supabase] = useState(() => createClient());
  const router = useRouter();
  // No app Android o login usa a conta Google do celular; o script do site nem é carregado.
  // No servidor é sempre falso; depois da hidratação o React troca para o botão nativo.
  const isNative = useSyncExternalStore(subscribeNoop, isNativeApp, () => false);

  // Com o ID token do Google em mãos (do site ou do app), cria a sessão no Supabase
  // e sincroniza o usuário no banco.
  const finishSignIn = useCallback(async (credential: string, nonce: string) => {
    let sessionCreated = false;

    try {
      const { error: signInError } = await supabase.auth.signInWithIdToken({
        provider: "google",
        token: credential,
        nonce,
      });

      if (signInError) {
        throw signInError;
      }
      sessionCreated = true;

      const response = await fetch("/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ next }),
      });

      if (!response.ok) {
        await supabase.auth.signOut();
        throw new Error("Falha ao sincronizar o usuário autenticado.");
      }

      const result = (await response.json()) as { redirectTo: string };
      router.push(result.redirectTo);
      router.refresh();
    } catch {
      if (sessionCreated) {
        await supabase.auth.signOut();
      }
      setIsPending(false);
      setError("Não foi possível entrar com o Google. Tente novamente.");
    }
  }, [next, router, supabase]);

  const initializeGoogle = useCallback(async () => {
    const google = window.google;
    const container = buttonContainerRef.current;

    if (!google || !container) return;

    const { nonce, hashedNonce } = await createNonce();

    google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      nonce: hashedNonce,
      use_fedcm_for_prompt: true,
      callback: async ({ credential }) => {
        if (!credential) {
          setError("O Google não retornou uma credencial válida. Tente novamente.");
          return;
        }

        setIsPending(true);
        setError(null);
        await finishSignIn(credential, nonce);
      },
    });

    container.replaceChildren();
    google.accounts.id.renderButton(container, {
      type: "standard",
      theme: "outline",
      size: "large",
      shape: "rectangular",
      text: "continue_with",
      logo_alignment: "left",
      width: Math.min(container.clientWidth || 376, 400),
    });
  }, [finishSignIn]);

  useEffect(() => {
    if (!scriptReady || isNative) return;
    void initializeGoogle();
  }, [initializeGoogle, isNative, scriptReady]);

  async function signInWithNativeGoogle() {
    if (isPending) return;
    setIsPending(true);
    setError(null);

    try {
      const { nonce, hashedNonce } = await createNonce();
      const credential = await getNativeGoogleIdToken({ webClientId: GOOGLE_CLIENT_ID, hashedNonce });
      if (!credential) {
        setIsPending(false);
        setError("O Google não retornou uma credencial válida. Tente novamente.");
        return;
      }
      await finishSignIn(credential, nonce);
    } catch (nativeError) {
      setIsPending(false);
      if (!isGoogleLoginCancel(nativeError)) {
        setError("Não foi possível entrar com o Google. Tente novamente.");
      }
    }
  }

  if (isNative) {
    return (
      <>
        <div className="google-sign-in">
          <button
            type="button"
            className="google-sign-in__native"
            onClick={signInWithNativeGoogle}
            disabled={isPending}
            aria-busy={isPending}
          >
            <GoogleMark />
            Continuar com o Google
          </button>
          {isPending && <span className="google-sign-in__status">Concluindo seu acesso…</span>}
        </div>
        {error && <p className="form-alert" role="alert">{error}</p>}
      </>
    );
  }

  return (
    <>
      <Script
        src="https://accounts.google.com/gsi/client"
        strategy="afterInteractive"
        onReady={() => setScriptReady(true)}
        onError={() => setError("Não foi possível carregar o login do Google.")}
      />
      <div className="google-sign-in">
        <div
          ref={buttonContainerRef}
          className={isPending ? "google-sign-in__button is-pending" : "google-sign-in__button"}
          aria-busy={isPending}
        />
        {isPending && <span className="google-sign-in__status">Concluindo seu acesso…</span>}
      </div>
      {error && <p className="form-alert" role="alert">{error}</p>}
    </>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
