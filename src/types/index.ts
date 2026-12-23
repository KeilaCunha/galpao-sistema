export type Situacao = "ativo" | "inativo";

export type UnidadeMedida = "kg" | "caixa" | "unidade" | "saco" | "maco" | "duzia";

export const UNIDADES_MEDIDA: { value: UnidadeMedida; label: string }[] = [
  { value: "kg", label: "Kg" },
  { value: "caixa", label: "Caixa" },
  { value: "unidade", label: "Unidade" },
  { value: "saco", label: "Saco" },
  { value: "maco", label: "Maço" },
  { value: "duzia", label: "Dúzia" },
];

export function labelUnidade(valor: UnidadeMedida): string {
  return UNIDADES_MEDIDA.find((u) => u.value === valor)?.label ?? valor;
}

export interface Fornecedor {
  id: string;
  nome: string;
  documento: string;
  telefone: string;
  email: string;
  cidade: string;
  endereco: string;
  observacoes: string;
  criadoEm: string; // ISO date
}

export interface Classificacao {
  id: string;
  nome: string;
  descricao: string;
  situacao: Situacao;
}

export interface Produto {
  id: string;
  nome: string;
  classificacaoId?: string;
  unidade: UnidadeMedida;
  estoqueAtual: number;
  estoqueMinimo: number;
  descricao: string;
  situacao: Situacao;
  /** Tipos/grades específicos deste produto (ex: "A", "AA", "AAA" para Tomate). Opcional para compatibilidade com dados antigos. */
  tipos?: string[];
}

export interface Cliente {
  id: string;
  nome: string;
  documento: string;
  telefone: string;
  email: string;
  cidade: string;
  endereco: string;
  observacoes: string;
  criadoEm: string;
}

export type TipoMovimentacao = "entrada" | "saida";

export interface MovimentacaoEstoque {
  id: string;
  produtoId: string;
  tipo: TipoMovimentacao;
  quantidade: number;
  data: string; // ISO date
  observacao?: string;
}

export interface Anotacao {
  id: string;
  fornecedorId: string;
  produtoId: string;
  quantidade: number;
  unidade: UnidadeMedida;
  data: string; // ISO date (yyyy-mm-dd)
  observacao: string;
  criadoEm: string;
}

/** Um destino/cliente informado para uma linha da planilha, com a quantidade boa e fraca entregue a ele */
export interface DestinoEntrada {
  id: string;
  cliente: string;
  /** Classificação do destino: tomate (AAA, AA, A, FRACO, Saladão, Verde) ou demais (BOM, GRAUDO, FRACO) */
  tipo?: string;
  /** Data de entrega deste destino (ISO yyyy-mm-dd). Padrão: dia da planilha. */
  data?: string;
  /** folha = lançado na operação do dia; estoque = vendido pela aba Sobras */
  origem?: "folha" | "estoque";
  boa: number | null;
  fraca: number | null;
  /** Quantidade perdida (podre, falta de peso...) alocada nesta linha */
  perda?: number | null;
  motivo?: string;
  saidaId?: string;
}

/** Carga que chegou no galpão — a folha se monta a partir disso */
export interface EntradaLancamento {
  id: string;
  data: string;
  produtor: string;
  mercadoria: string;
  qtd: number;
  /** Preço da caixa boa */
  preco: number | null;
  /** Preço da caixa fraca */
  precoFraco?: number | null;
  /** Preço da caixa AA do tomate */
  precoAa?: number | null;
  /** Preço da caixa A do tomate */
  precoA?: number | null;
  /** Preço da caixa perdida */
  precoPerda?: number | null;
  /** Fornecedor desta linha já foi pago. Só o administrador marca. */
  pago?: boolean;
  /** Caixas a mais quando a carga rendeu além do informado */
  rendimentoExtra?: number;
  /** Ajuste manual da qtd feita (boa) — só administrador */
  feitaBoa?: number | null;
  /** Ajuste manual da qtd feita AA do tomate. Vazio = fica a quantidade dos destinos. */
  feitaAa?: number | null;
  /** Ajuste manual da qtd feita A do tomate. Vazio = fica a quantidade dos destinos. */
  feitaA?: number | null;
  /** Ajuste manual da qtd feita (fraca) — só administrador */
  feitaFraca?: number | null;
  /** Ajuste manual da qtd perdida. Vazio = fica a quantidade dos destinos. */
  feitaPerda?: number | null;
  /** Recado curto desta carga — não altera quantidade nem preço */
  observacao?: string;
  /** Tipo da caixa desta carga. Padrão: Plástica. */
  tipoCaixa?: string;
  /** Destinos desta carga — preenchidos na própria linha da operação */
  destinos?: DestinoEntrada[];
}

/** Qtd feita só do relatório. Não volta para a folha do dia. */
export interface AjusteRelatorio {
  entradaId: string;
  feitaBoa?: number | null;
  feitaAa?: number | null;
  feitaA?: number | null;
  feitaFraca?: number | null;
  feitaPerda?: number | null;
}

/** Tipo de caixa cadastrado (plástica, pregada, etc.) */
export interface TipoCaixa {
  id: string;
  nome: string;
}

/** O que o fornecedor pegou naquele dia, por tipo. O que veio sai da folha. */
export interface MovimentoCaixa {
  id: string;
  data: string;
  fornecedor: string;
  /** Tipo cadastrado: plástica, pregado, etc. */
  tipo: string;
  /** Mantido só por compatibilidade; o veio vale o da folha. */
  veio?: number;
  /** Caixas que o fornecedor levou embora */
  pegou: number;
}

/** Pedido do cliente naquele dia — para conferir se o destino lançado está batendo */
export interface PedidoCliente {
  id: string;
  data: string;
  cliente: string;
  mercadoria: string;
  tipo: string;
  qtd: number;
}

/** Base do que o fornecedor disse que manda — ainda não colheu */
export interface PrevisaoFornecedor {
  id: string;
  data: string;
  mercadoria: string;
  qtd: number;
  fornecedor?: string;
}

export type TipoSaida = "cliente" | "perda";

/** Pedido ou perda lançado — o sistema divide sozinho entre os produtores */
export interface SaidaLancamento {
  id: string;
  data: string;
  tipo: TipoSaida;
  cliente?: string;
  motivo?: string;
  mercadoria: string;
  boa: number;
  fraca: number;
}

export const MOTIVOS_PERDA = ["Podre", "Falta de peso", "Avaria", "Quebra", "Outro"] as const;

/**
 * Linha da planilha diária (versão digital da folha de papel usada no galpão).
 * A quantidade "feita" (boa/fraca) vem dos destinos; o administrador pode ajustar.
 */
export interface LinhaPlanilha {
  id: string;
  produtor: string;
  qtd: number | null;
  mercadoria: string;
  preco: number | null;
  precoFraco?: number | null;
  precoAa?: number | null;
  precoA?: number | null;
  precoPerda?: number | null;
  /** Fornecedor desta linha já foi pago. Só o administrador vê a cor. */
  pago?: boolean;
  destinos: DestinoEntrada[];
  rendimentoExtra?: number;
  feitaBoa?: number | null;
  feitaAa?: number | null;
  feitaA?: number | null;
  feitaFraca?: number | null;
  feitaPerda?: number | null;
  observacao?: string;
  /** Tipo da caixa desta carga. Padrão: Plástica. */
  tipoCaixa?: string;
  /** Data (ISO) de origem, quando esta linha nasceu automaticamente da sobra de outro dia */
  origemSobraDe?: string;
  /** Id da linha (no dia de origem) que gerou esta linha automaticamente, usado para manter a sincronização */
  origemLinhaId?: string;
}

export type SituacaoEstoque = "normal" | "baixo" | "sem-estoque";

export function situacaoEstoqueProduto(produto: Produto): SituacaoEstoque {
  if (produto.estoqueAtual <= 0) return "sem-estoque";
  if (produto.estoqueAtual <= produto.estoqueMinimo) return "baixo";
  return "normal";
}
