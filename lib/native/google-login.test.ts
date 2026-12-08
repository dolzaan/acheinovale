import { beforeEach, describe, expect, it, vi } from "vitest";

const initialize = vi.fn();
const login = vi.fn();

vi.mock("@capgo/capacitor-social-login", () => ({
  SocialLogin: { initialize, login },
}));

async function loadModule() {
  vi.resetModules();
  return import("./google-login");
}

describe("getNativeGoogleIdToken", () => {
  beforeEach(() => {
    initialize.mockReset().mockResolvedValue(undefined);
    login.mockReset().mockResolvedValue({ provider: "google", result: { responseType: "online", idToken: "id-token" } });
  });

  it("pede ao Google o token com o nonce já em hash, como o Supabase espera", async () => {
    const { getNativeGoogleIdToken } = await loadModule();

    const token = await getNativeGoogleIdToken({ webClientId: "web-client", hashedNonce: "hash" });

    expect(token).toBe("id-token");
    expect(initialize).toHaveBeenCalledWith({ google: { webClientId: "web-client" } });
    expect(login).toHaveBeenCalledWith({ provider: "google", options: { nonce: "hash" } });
  });

  it("devolve null quando o Google responde sem ID token (modo offline)", async () => {
    login.mockResolvedValue({ provider: "google", result: { responseType: "offline", serverAuthCode: "code" } });
    const { getNativeGoogleIdToken } = await loadModule();

    await expect(getNativeGoogleIdToken({ webClientId: "w", hashedNonce: "h" })).resolves.toBeNull();
  });

  it("tenta inicializar de novo se a primeira inicialização falhou", async () => {
    initialize.mockRejectedValueOnce(new Error("sem rede"));
    const { getNativeGoogleIdToken } = await loadModule();

    await expect(getNativeGoogleIdToken({ webClientId: "w", hashedNonce: "h" })).rejects.toThrow("sem rede");
    await expect(getNativeGoogleIdToken({ webClientId: "w", hashedNonce: "h" })).resolves.toBe("id-token");
    expect(initialize).toHaveBeenCalledTimes(2);
  });
});

describe("isGoogleLoginCancel", () => {
  it("reconhece o cancelamento do seletor de contas, que não deve virar mensagem de erro", async () => {
    const { isGoogleLoginCancel } = await loadModule();

    expect(isGoogleLoginCancel(new Error("Google Sign-In cancelled by user"))).toBe(true);
    expect(isGoogleLoginCancel(new Error("Developer console is not set up correctly"))).toBe(false);
  });
});
