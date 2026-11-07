/** Validação de comprovantes: tipo declarado, assinatura real dos bytes e tamanho. */

/** A Vercel aceita até ~4,5 MB por requisição; ficamos abaixo disso. */
export const MAX_ANEXO_BYTES = 4 * 1024 * 1024;

export const TIPOS_ANEXO: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
};

/** Descobre o tipo pelos primeiros bytes. Não confia na extensão nem no tipo enviado pelo navegador. */
export function tipoPelosBytes(b: Uint8Array): string | null {
  const ascii = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n));
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && ascii(1, 3) === "PNG") return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") return "image/webp";
  if (ascii(4, 4) === "ftyp" && ["heic", "heix", "mif1", "msf1", "heim", "heis"].includes(ascii(8, 4))) return "image/heic";
  return null;
}

/** Nome seguro para exibição e armazenamento. */
export function nomeSeguro(nome: string, ext: string): string {
  const base = nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\.[^.]*$/, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "comprovante"}.${ext}`;
}

export function validarAnexo(bytes: Uint8Array, nome: string): { ok: true; mime: string; nome: string } | { ok: false; erro: string } {
  if (bytes.byteLength === 0) return { ok: false, erro: "Arquivo vazio" };
  if (bytes.byteLength > MAX_ANEXO_BYTES) return { ok: false, erro: "Arquivo maior que 4 MB" };
  const mime = tipoPelosBytes(bytes);
  if (!mime) return { ok: false, erro: "Envie PDF, JPG, PNG, WEBP ou HEIC" };
  return { ok: true, mime, nome: nomeSeguro(nome, TIPOS_ANEXO[mime]!) };
}
