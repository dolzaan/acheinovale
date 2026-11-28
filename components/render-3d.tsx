import Image from "next/image";

// Ilustrações da marca em public/renders/<nome>.webp (fundo transparente):
// estilo chapado com contorno verde-escuro, geradas no Gemini e recortadas.
// Proporção de cada arquivo, para o navegador reservar o espaço certo.
export const RENDERS_3D = {
  casa: [720, 653],
  caminhao: [720, 482],
  chave: [720, 570],
  caixa: [524, 720],
  lupa: [716, 720],
  pin: [503, 720],
  predio: [362, 720],
  // características do imóvel
  quarto: [400, 273],
  banheiro: [349, 400],
  vaga: [400, 268],
  area: [400, 293],
  enchente: [238, 400],
  terreno: [400, 288],
  seguranca: [317, 400],
} as const;

export type Render3DNome = keyof typeof RENDERS_3D;

type Render3DProps = {
  nome: Render3DNome;
  /** Lado maior exibido, em px (define o tamanho que o otimizador entrega). */
  tamanho: number;
  className?: string;
  prioridade?: boolean;
};

export function Render3D({ nome, tamanho, className, prioridade }: Render3DProps) {
  const [w, h] = RENDERS_3D[nome];
  const escala = tamanho / Math.max(w, h);
  return (
    <Image
      className={["render-3d", className ?? ""].filter(Boolean).join(" ")}
      src={`/renders/${nome}.webp`}
      alt=""
      aria-hidden
      width={Math.round(w * escala)}
      height={Math.round(h * escala)}
      sizes={`${tamanho}px`}
      priority={prioridade}
    />
  );
}
