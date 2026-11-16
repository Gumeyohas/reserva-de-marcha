import { getDocumentProxy } from "unpdf";

/**
 * Extrai as linhas de texto de um PDF, na ordem de leitura, com as colunas separadas por " | ".
 * Itens na mesma altura (±2 pt) formam uma linha.
 */
export async function linhasDoPdf(bytes: Uint8Array): Promise<string[]> {
  const pdf = await getDocumentProxy(bytes);
  const linhas: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const porAltura = new Map<number, { x: number; s: string }[]>();
    for (const it of tc.items) {
      if (!("str" in it) || !it.str.trim()) continue;
      const y = Math.round(it.transform[5] as number);
      const chave = [...porAltura.keys()].find((k) => Math.abs(k - y) <= 2) ?? y;
      if (!porAltura.has(chave)) porAltura.set(chave, []);
      porAltura.get(chave)!.push({ x: it.transform[4] as number, s: it.str.trim() });
    }
    for (const [, itens] of [...porAltura.entries()].sort((a, b) => b[0] - a[0])) {
      linhas.push(itens.sort((a, b) => a.x - b.x).map((i) => i.s).join(" | "));
    }
  }
  await pdf.cleanup?.();
  return linhas;
}
