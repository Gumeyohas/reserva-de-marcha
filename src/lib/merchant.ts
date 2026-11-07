/**
 * Normalização de estabelecimentos e sugestão de categoria.
 * Ordem de confiança: o que você já classificou (alta) > palavras-chave conhecidas (média) > nada.
 */

const RUIDO = new Set([
  "de", "da", "do", "das", "dos", "e", "a", "o", "em", "na", "no", "com", "para", "pra",
  "ltda", "me", "sa", "eireli", "epp", "comercio", "servicos", "com.", "br", "rj", "sp",
  "pag", "pagamento", "compra", "debito", "credito", "pix", "transf", "transferencia", "parcela",
]);

function semAcento(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/**
 * Chave estável do estabelecimento: minúsculas, sem acento, sem prefixos de adquirente (ZIG*, IFD*, PG *),
 * sem números soltos, datas e palavras de ruído. Ex.: "Zig*Nosso Parque Bar" → "nosso parque bar".
 */
export function merchantKey(description: string): string | null {
  let s = semAcento(description).toLowerCase();
  s = s.replace(/^[a-z]{2,5}\s?\*\s?/, ""); // ZIG*, IFD*, PG *, CP *
  s = s.replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, " "); // datas e parcelas 2/10
  s = s.replace(/[^a-z0-9 ]+/g, " ");
  const tokens = s
    .split(/\s+/)
    .filter((t) => t.length > 1 && !RUIDO.has(t) && !/^\d+$/.test(t));
  if (tokens.length === 0) return null;
  return tokens.slice(0, 4).join(" ");
}

/** Palavras-chave → nome da categoria (ou subcategoria) do seed. Só usado quando não há aprendizado. */
const PALAVRAS: [RegExp, string][] = [
  [/\b(onibus|riocard|brt|metro|metrorio|supervia|vlt|jae)\b/, "Ônibus"],
  [/\b(uber|99app|99pop|cabify|taxi)\b/, "App de transporte"],
  [/\b(posto|shell|ipiranga|petrobras|br mania|combustivel|gasolina)\b/, "Combustível"],
  [/\b(estacionamento|parking|parck|parcking|estapar|zona azul|multipark)\b/, "Estacionamento"],
  [/\b(drogaria|farmacia|raia|pacheco|drogasil|venancio)\b/, "Farmácia"],
  [/\b(consulta|clinica|medico|odonto|dentista|laboratorio|exame|hospital)\b/, "Consultas"],
  [/\b(supermercado|mercado|minimercado|hortifruti|guanabara|prezunic|zona sul|pao de acucar|assai|carrefour|mundial)\b/, "Supermercado"],
  [/\b(ifood|rappi|restaurante|sushi|pizzaria|burguer|burger|mc donald|mcdonald|mc donalds|outback|spoletto|churrascaria|lanchonete)\b/, "Restaurantes"],
  [/\b(bar|boteco|chopp|cerveja|pub|quiosque|beach club)\b/, "Bares"],
  [/\b(cinema|cinemark|kinoplex|ingresso|sympla|ticket|eventim|superticket)\b/, "Eventos e shows"],
  [/\b(cafe|cafeteria|coffee|starbucks|torrefacao)\b/, "Café especial"],
  [/\b(netflix|spotify|disney|hbo|max|prime video|youtube|globoplay|deezer)\b/, "Streaming"],
  [/\b(claude|anthropic|openai|chatgpt|github|google one|icloud|microsoft|adobe|notion)\b/, "Software"],
  [/\b(academia|smartfit|bodytech|crossfit|funcional|fitness)\b/, "Academia e atividades físicas"],
  [/\b(barbearia|barber|cabelo|salao)\b/, "Cabelo"],
  [/\b(aluguel)\b/, "Aluguel"],
  [/\b(light|enel|naturgy|ceg|cedae|aguas do rio|condominio)\b/, "Contas da casa"],
  [/\b(vivo|claro|tim|oi fibra|net|internet)\b/, "Internet"],
  [/\b(amazon|mercado livre|shopee|aliexpress|shein|magalu)\b/, "Outros"],
  [/\b(iof|juros|tarifa|anuidade|multa|encargo)\b/, "Juros e tarifas"],
  [/\b(salario|folha|proventos)\b/, "Salário"],
];

export interface CategoriaRef {
  id: string;
  name: string;
  archived?: boolean;
}

export interface Sugestao {
  categoryId: string;
  confianca: "alta" | "media";
  origem: "aprendido" | "palavra-chave";
}

/**
 * Sugere a categoria para um lançamento.
 * @param regras o que já foi aprendido (chave do estabelecimento → categoria)
 * @param categorias todas as categorias ativas do usuário, para resolver o nome das palavras-chave
 */
export function sugerirCategoria(
  description: string,
  regras: { merchantKey: string; categoryId: string; hits: number }[],
  categorias: CategoriaRef[],
): Sugestao | null {
  const key = merchantKey(description);
  if (key) {
    const exata = regras.find((r) => r.merchantKey === key);
    if (exata) return { categoryId: exata.categoryId, confianca: "alta", origem: "aprendido" };
    // Mesma loja com texto parecido: "armazem urbano barra" × "armazem urbano"
    const parecida = regras
      .filter((r) => key.startsWith(r.merchantKey) || r.merchantKey.startsWith(key))
      .sort((a, b) => b.hits - a.hits)[0];
    if (parecida) return { categoryId: parecida.categoryId, confianca: "media", origem: "aprendido" };
  }
  const texto = ` ${semAcento(description).toLowerCase()} `;
  const ativas = categorias.filter((c) => !c.archived);
  for (const [re, nome] of PALAVRAS) {
    if (!re.test(texto)) continue;
    const cat = ativas.find((c) => c.name === nome);
    if (cat) return { categoryId: cat.id, confianca: "media", origem: "palavra-chave" };
  }
  return null;
}
