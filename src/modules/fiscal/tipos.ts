export interface EmitenteFiscal {
  cnpj: string;
  ie: string;
  razaoSocial: string;
  nomeFantasia: string;
  regime: string;
  serie: number;
  ultimoNumero: number;
  logradouro: string;
  numero: string;
  bairro: string;
  municipio: string;
  codigoMunicipio: string;
  uf: string;
  cep: string;
  fone: string;
}

export interface ProdutoFiscal {
  mercadoria: string;
  ncm: string;
  cfop: string;
  cest: string;
  origem: string;
  csosn: string;
  cstPis: string;
  cstCofins: string;
  cstIbs: string;
  cClassTrib: string;
  aliqIbsUf: number;
  aliqIbsMun: number;
  aliqCbs: number;
}

export interface DestinatarioFiscal {
  cliente: string;
  documento: string;
  logradouro: string;
  numero: string;
  bairro: string;
  municipio: string;
  codigoMunicipio: string;
  uf: string;
  cep: string;
}

export interface ItemVendaFiscal {
  mercadoria: string;
  classificacao: string;
  qualidade: "boa" | "fraca";
  quantidade: number;
  preco: number | null;
  valor: number;
  semPreco: boolean;
}

export interface VendaFiscal {
  cliente: string;
  caixas: number;
  total: number;
  semPreco: boolean;
  itens: ItemVendaFiscal[];
}

export interface NotaFiscalResumo {
  id: string;
  chave: string;
  numero: number;
  serie: number;
  data: string;
  clienteNome: string;
  status: string;
  cstat: string;
  motivo: string;
  valorTotal: number;
  nProt: string;
  dhEmi: string;
  datas?: string[];
  pago?: boolean;
  pagoEm?: string;
  itens?: { mercadoria: string; quantidade: number; valorCaixa?: number | null; total?: number | null }[];
  temDanfe: boolean;
  temXml: boolean;
}

export interface LancamentoEntrada {
  id: string;
  data: string;
  tipo: string;
  descricao: string;
  valor: number;
  cliente: string;
}

export interface CertificadoResumo {
  configurado: boolean;
  titular?: string;
  validoAte?: string;
  dias?: number | null;
  vencido?: boolean;
  chaveEmMemoria?: boolean;
  erro?: string;
}

export interface PainelFiscal {
  ambiente: 1 | 2;
  uf: string;
  emitente: EmitenteFiscal;
  certificado: CertificadoResumo;
  produtos: ProdutoFiscal[];
  destinatarios: DestinatarioFiscal[];
  vendas: VendaFiscal[];
  notas: NotaFiscalResumo[];
  recebimentos: { cliente: string; data: string; recebido: boolean }[];
  envios: {
    cliente: string;
    data: string;
    valor: number;
    recebido: boolean;
    itens?: { mercadoria: string; quantidade: number; valor: number }[];
  }[];
  precos: { data: string; mercadoria: string; valor: number }[];
  entradas: LancamentoEntrada[];
}

export interface StatusSefaz {
  cstat: string;
  motivo: string;
  uf: string;
  ambiente: number;
  operando: boolean;
}
