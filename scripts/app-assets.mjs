// Gera as imagens de origem do ícone e da splash do app Android a partir do símbolo
// da marca. Depois: npx @capacitor/assets generate --android --assetPath capacitor/assets
import sharp from "sharp";
import { mkdir } from "node:fs/promises";

const CREAM = "#fff9ec";
const SYMBOL = "public/brand/symbol-green.png";
const OUT = "capacitor/assets";

async function symbolOn({ size, symbolSize, background }) {
  const symbol = await sharp(SYMBOL)
    .resize(symbolSize, symbolSize, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background } })
    .composite([{ input: symbol, gravity: "center" }])
    .png();
}

const transparent = { r: 0, g: 0, b: 0, alpha: 0 };

await mkdir(OUT, { recursive: true });
// Ícone legado (quadrado): símbolo grande sobre o creme.
await (await symbolOn({ size: 1024, symbolSize: 600, background: CREAM })).toFile(`${OUT}/icon-only.png`);
// Ícone adaptativo: o Android recorta a borda, então o símbolo fica na zona segura central.
await (await symbolOn({ size: 1024, symbolSize: 460, background: transparent })).toFile(`${OUT}/icon-foreground.png`);
await sharp({ create: { width: 1024, height: 1024, channels: 4, background: CREAM } }).png().toFile(`${OUT}/icon-background.png`);
await (await symbolOn({ size: 2732, symbolSize: 640, background: CREAM })).toFile(`${OUT}/splash.png`);
await (await symbolOn({ size: 2732, symbolSize: 640, background: CREAM })).toFile(`${OUT}/splash-dark.png`);

console.log(`Imagens geradas em ${OUT}.`);
