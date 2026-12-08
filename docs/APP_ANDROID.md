# App Android (Capacitor)

O app é uma casca nativa que abre `https://acheinovale.com`. O site depende do
servidor (SSR, server actions, Prisma), então as páginas não vão dentro do APK:
**toda mudança publicada na Vercel aparece no app na hora**, sem nova versão na loja.
Só é preciso gerar outro APK/AAB quando mudar algo nativo (ícone, plugins, permissões,
`capacitor.config.ts`).

| Arquivo | Para quê |
| --- | --- |
| `capacitor.config.ts` | ID do app (`com.acheinovale.app`), nome e URL do site |
| `android/` | Projeto Android Studio gerado pelo Capacitor (versionado) |
| `capacitor/www/offline.html` | Tela mostrada quando o site não carrega (sem internet) |
| `capacitor/assets/` + `scripts/app-assets.mjs` | Origem do ícone e da splash |
| `lib/native/google-login.ts` | Login com a conta Google do celular |

Links para outros domínios (WhatsApp, telefone, mapas) saem do app e abrem no
aplicativo do sistema. O botão "voltar" do Android volta no histórico do site.

## Preparar o computador (uma vez)

1. Instale o [Android Studio](https://developer.android.com/studio). Ele traz o JDK e o
   Android SDK.
2. Abra o Android Studio uma vez e deixe ele baixar o SDK sugerido.

## Gerar e testar

```bash
npm run app:sync   # copia config, ícones e plugins para android/
npm run app:open   # abre o projeto no Android Studio
```

No Android Studio, conecte um celular com depuração USB (ou crie um emulador com
Google Play) e clique em **Run**.

Para a Play Store: **Build › Generate Signed App Bundle / APK › Android App Bundle**.
Guarde a keystore e as senhas fora do repositório; sem elas não dá para publicar
atualizações do app.

## Login com Google no app

O botão do Google do site não funciona dentro do WebView (o Google bloqueia login em
navegadores embutidos). No app, o botão "Continuar com o Google" abre o seletor de
contas do próprio Android e o ID token vai para o Supabase com `signInWithIdToken`,
igual ao site. O nonce em hash vai para o Google e o original para o Supabase.

Para funcionar, o Google Cloud precisa conhecer o app:

1. No [Google Cloud Console](https://console.cloud.google.com/apis/credentials), no
   mesmo projeto do Client ID web (`889496887255-…`), crie uma credencial
   **OAuth client ID › Android** com:
   - Package name: `com.acheinovale.app`
   - SHA-1 da chave que assina o app. Crie uma credencial para cada chave:
     - Debug (testes pelo Android Studio):
       `keytool -list -v -keystore %USERPROFILE%\.android\debug.keystore -alias androiddebugkey -storepass android`
     - Upload/release: o SHA-1 da sua keystore.
     - Play Store: em **Play Console › Integridade do app › Assinatura de apps**, copie
       o SHA-1 da "chave de assinatura do app" (é a chave que o Google usa no APK
       instalado pela loja).
2. Não é preciso mudar nada no Supabase: o token continua emitido para o Client ID web,
   que já está autorizado no provedor Google.

Se o login falhar com "Developer console is not set up correctly", o SHA-1 ou o
package name da credencial Android não batem com a chave usada para assinar o app.

## Ícone e splash

```bash
npm run app:assets
```

Gera as imagens a partir de `public/brand/symbol-green.png` (símbolo verde sobre o
creme da marca) e grava em `android/app/src/main/res/`.

## iOS

Não configurado. Exigiria um Mac, e a Apple costuma recusar apps que só exibem um
site (diretriz 4.2), então o app iOS precisaria de recursos nativos próprios.
