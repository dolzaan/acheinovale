import type { CapacitorConfig } from "@capacitor/cli";

// O app Android é uma casca nativa que carrega o site publicado: o Achei no Vale
// depende do servidor (SSR, server actions, Prisma), então não dá para empacotar
// as páginas dentro do APK. Links para outros domínios (WhatsApp, telefone, mapas)
// saem do app e abrem no aplicativo do sistema.
const config: CapacitorConfig = {
  appId: "com.acheinovale.app",
  appName: "Achei no Vale",
  // Página mostrada só se o site não puder ser carregado (por exemplo, sem internet).
  webDir: "capacitor/www",
  server: {
    url: "https://acheinovale.com",
    cleartext: false,
    errorPath: "offline.html",
  },
  android: {
    // Identifica o app no user agent, para o site poder diferenciar se precisar.
    appendUserAgent: "AcheiNoValeApp",
  },
  plugins: {
    SocialLogin: {
      providers: {
        google: true,
        facebook: false,
        apple: false,
        twitter: false,
      },
      logLevel: 1,
    },
  },
};

export default config;
