import { describe, expect, it } from "vitest";
import { MAX_ANEXO_BYTES, nomeSeguro, validarAnexo } from "@/lib/files";

const bytes = (...xs: (number | string)[]) =>
  new Uint8Array(xs.flatMap((x) => (typeof x === "string" ? [...x].map((c) => c.charCodeAt(0)) : [x])));

describe("anexos", () => {
  it("identifica o tipo pelos bytes, não pela extensão", () => {
    expect(validarAnexo(bytes("%PDF-1.7 ..."), "nota.pdf")).toMatchObject({ ok: true, mime: "application/pdf", nome: "nota.pdf" });
    expect(validarAnexo(bytes(0xff, 0xd8, 0xff, 0xe0), "foto.png")).toMatchObject({ ok: true, mime: "image/jpeg", nome: "foto.jpg" });
    expect(validarAnexo(bytes(0x89, "PNG", 0x0d), "x")).toMatchObject({ ok: true, mime: "image/png" });
    expect(validarAnexo(bytes("RIFF", 0, 0, 0, 0, "WEBP"), "x")).toMatchObject({ ok: true, mime: "image/webp" });
    expect(validarAnexo(bytes(0, 0, 0, 0x18, "ftypheic"), "IMG.HEIC")).toMatchObject({ ok: true, mime: "image/heic" });
  });
  it("recusa executável disfarçado, vazio e grande demais", () => {
    expect(validarAnexo(bytes("MZ", 0x90), "nota.pdf").ok).toBe(false);
    expect(validarAnexo(bytes("<script>"), "nota.pdf").ok).toBe(false);
    expect(validarAnexo(new Uint8Array(0), "a.pdf").ok).toBe(false);
    const grande = new Uint8Array(MAX_ANEXO_BYTES + 1);
    grande.set(bytes("%PDF-"));
    expect(validarAnexo(grande, "a.pdf")).toEqual({ ok: false, erro: "Arquivo maior que 4 MB" });
  });
  it("limpa o nome do arquivo", () => {
    expect(nomeSeguro("../../Comprovante Ótica (1).PDF", "pdf")).toBe("Comprovante-Otica-1.pdf");
    expect(nomeSeguro("....", "jpg")).toBe("comprovante.jpg");
  });
});
