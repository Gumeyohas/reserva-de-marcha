import type { CategoryKind, InstitutionKind } from "./schema";

/**
 * Estrutura inicial (não contém valores financeiros).
 * Saldos, limites e lançamentos reais entram só na Fase 4, pela importação.
 */
export const DEFAULT_INSTITUTIONS: { name: string; kind: InstitutionKind }[] = [
  { name: "Bradesco", kind: "banco" },
  { name: "Nubank", kind: "banco" },
  { name: "XP Investimentos", kind: "corretora" },
  { name: "Pluxee", kind: "beneficio" },
];

interface SeedCategory {
  name: string;
  kind?: CategoryKind;
  essential?: boolean;
  color: string;
  icon: string;
  children?: string[];
}

export const DEFAULT_CATEGORIES: SeedCategory[] = [
  { name: "Alimentação", essential: true, color: "#0B6F6F", icon: "apple", children: ["Lanches", "Café da manhã"] },
  { name: "Restaurantes", color: "#12877D", icon: "utensils" },
  { name: "Bares e lazer", color: "#F0780F", icon: "glass", children: ["Bares", "Eventos e shows", "Cinema"] },
  { name: "Supermercado", essential: true, color: "#064D55", icon: "cart" },
  { name: "Transporte", essential: true, color: "#3A434E", icon: "bus", children: ["Ônibus", "App de transporte"] },
  { name: "Combustível", color: "#5A6470", icon: "fuel" },
  { name: "Estacionamento", color: "#5A6470", icon: "parking" },
  { name: "Saúde", essential: true, color: "#BE540E", icon: "heart", children: ["Consultas", "Farmácia", "Exames"] },
  { name: "Academia e atividades físicas", color: "#3ECCB9", icon: "dumbbell" },
  { name: "Vestuário", color: "#903609", icon: "shirt" },
  { name: "Cuidados pessoais", color: "#F7A445", icon: "sparkle", children: ["Cabelo", "Higiene"] },
  { name: "Cafés e hobbies", color: "#4A2E1E", icon: "coffee", children: ["Café especial", "Relógios"] },
  { name: "Assinaturas", color: "#042F3A", icon: "repeat", children: ["Streaming", "Software"] },
  { name: "Tecnologia", color: "#1A2A33", icon: "cpu" },
  { name: "Viagens", color: "#94DBCD", icon: "plane" },
  { name: "Presentes", color: "#FAD59E", icon: "gift" },
  { name: "Moradia", essential: true, color: "#0E1A22", icon: "home", children: ["Aluguel", "Contas da casa", "Internet"] },
  { name: "Educação", color: "#12877D", icon: "book" },
  { name: "Juros e tarifas", color: "#903609", icon: "alert" },
  { name: "Outros", color: "#5A6470", icon: "tag" },
  { name: "Investimentos", kind: "investimento", color: "#0B6F6F", icon: "trending" },
  { name: "Salário", kind: "receita", color: "#0B6F6F", icon: "wallet" },
  { name: "Outras receitas", kind: "receita", color: "#3ECCB9", icon: "plus" },
];
