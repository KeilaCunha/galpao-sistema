import { FalhaFiscal } from "./erros.js";

export const NOME_HOMOLOG_DEST = "NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL";
export const NOME_HOMOLOG_PROD = "NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL";

export const XCOND_USO =
  "A Carta de Correção é disciplinada pelo § 1º-A do art. 7º do Convênio S/N, de 15 de dezembro de 1970 e pode ser utilizada para regularização de erro ocorrido na emissão de documento fiscal, desde que o erro não esteja relacionado com: I - as variáveis que determinam o valor do imposto tais como: base de cálculo, alíquota, diferença de preço, quantidade, valor da operação ou da prestação; II - a correção de dados cadastrais que implique mudança do remetente ou do destinatário; III - a data de emissão ou de saída.";

export function soDigitos(valor) {
  return String(valor ?? "").replace(/\D/g, "");
}

export function dinheiro(valor) {
  return (Math.round(Number(valor) * 100) / 100).toFixed(2);
}

export function aliquota(valor) {
  return (Math.round(Number(valor) * 10000) / 10000).toFixed(4);
}

function digitosIguais(valor) {
  return /^(\d)\1+$/.test(valor);
}

function cpfValido(cpf) {
  if (cpf.length !== 11 || digitosIguais(cpf)) return false;
  const nums = [...cpf].map(Number);
  const dv = (tamanho) => {
    const soma = nums.slice(0, tamanho).reduce((total, n, i) => total + n * (tamanho + 1 - i), 0);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  return dv(9) === nums[9] && dv(10) === nums[10];
}

function cnpjValido(cnpj) {
  if (cnpj.length !== 14 || digitosIguais(cnpj)) return false;
  const nums = [...cnpj].map(Number);
  const dv = (tamanho) => {
    const pesos = tamanho === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const soma = nums.slice(0, tamanho).reduce((total, n, i) => total + n * pesos[i], 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  return dv(12) === nums[12] && dv(13) === nums[13];
}

export function documentoValido(valor) {
  const digitos = soDigitos(valor);
  if (digitos.length === 11) return cpfValido(digitos);
  if (digitos.length === 14) return cnpjValido(digitos);
  return false;
}

export function validarNcm(ncm) {
  const digitos = soDigitos(ncm);
  if (digitos.length !== 8) {
    throw new FalhaFiscal(
      `NCM precisa ter 8 dígitos (recebido: ${digitos.length || 0}). A nota não foi enviada à SEFAZ.`,
    );
  }
  return digitos;
}

export function validarCfop(cfop, idDest) {
  const digitos = soDigitos(cfop);
  if (digitos.length !== 4) {
    throw new FalhaFiscal("CFOP precisa ter 4 dígitos. A nota não foi enviada à SEFAZ.");
  }
  if (idDest === 1 && digitos.startsWith("6")) {
    throw new FalhaFiscal(`CFOP ${digitos} é de venda para outro estado. Dentro do RJ use um CFOP iniciado em 5.`);
  }
  if (idDest === 2 && digitos.startsWith("5")) {
    throw new FalhaFiscal(`CFOP ${digitos} é de venda dentro do estado. Para outro estado use um CFOP iniciado em 6.`);
  }
  return digitos;
}

export function validarJustificativa(texto, rotulo) {
  const limpo = String(texto ?? "").trim().replace(/\s+/g, " ");
  if (limpo.length < 15) {
    throw new FalhaFiscal(`${rotulo} precisa de pelo menos 15 caracteres.`);
  }
  if (limpo.length > 1000) {
    throw new FalhaFiscal(`${rotulo} passou de 1000 caracteres.`);
  }
  return limpo;
}

export function dentroDoPrazoCancelamento(dhEmi, agora = new Date()) {
  const emitida = new Date(dhEmi);
  if (Number.isNaN(emitida.getTime())) return false;
  return agora.getTime() - emitida.getTime() <= 24 * 60 * 60 * 1000;
}

export function validarEmitente(emitente) {
  const faltas = [];
  if (soDigitos(emitente.cnpj).length !== 14 || !documentoValido(emitente.cnpj)) faltas.push("CNPJ");
  if (!String(emitente.ie || "").trim()) faltas.push("inscrição estadual");
  if (!String(emitente.razaoSocial || "").trim()) faltas.push("razão social");
  if (!String(emitente.logradouro || "").trim()) faltas.push("logradouro");
  if (!String(emitente.numero || "").trim()) faltas.push("número");
  if (!String(emitente.bairro || "").trim()) faltas.push("bairro");
  if (!String(emitente.municipio || "").trim()) faltas.push("município");
  if (soDigitos(emitente.codigoMunicipio).length !== 7) faltas.push("código IBGE (7 dígitos)");
  if (!/^[A-Z]{2}$/.test(String(emitente.uf || "").toUpperCase())) faltas.push("UF");
  if (soDigitos(emitente.cep).length !== 8) faltas.push("CEP");
  if (faltas.length) {
    throw new FalhaFiscal(`Faltam dados fiscais do emitente: ${faltas.join(", ")}.`);
  }
}

export function validarDestinatario(dest) {
  const faltas = [];
  if (!documentoValido(dest.documento)) faltas.push("CPF ou CNPJ");
  if (!String(dest.logradouro || "").trim()) faltas.push("logradouro");
  if (!String(dest.numero || "").trim()) faltas.push("número");
  if (!String(dest.bairro || "").trim()) faltas.push("bairro");
  if (!String(dest.municipio || "").trim()) faltas.push("município");
  if (soDigitos(dest.codigoMunicipio).length !== 7) faltas.push("código IBGE");
  if (!/^[A-Z]{2}$/.test(String(dest.uf || "").toUpperCase())) faltas.push("UF");
  if (soDigitos(dest.cep).length !== 8) faltas.push("CEP");
  if (faltas.length) {
    throw new FalhaFiscal(`Faltam dados do destinatário: ${faltas.join(", ")}.`);
  }
}

export function forcarHomologacao(nota, ambiente) {
  if (Number(ambiente) !== 2) return nota;
  const corpo = Array.isArray(nota.NFe) ? nota.NFe[0] : nota.NFe;
  corpo.infNFe.ide.tpAmb = 2;
  corpo.infNFe.dest.xNome = NOME_HOMOLOG_DEST;
  const itens = Array.isArray(corpo.infNFe.det) ? corpo.infNFe.det : [corpo.infNFe.det];
  if (itens[0]?.prod) {
    const real = itens[0].prod.xProd;
    if (real && real !== NOME_HOMOLOG_PROD) itens[0].infAdProd = real;
    itens[0].prod.xProd = NOME_HOMOLOG_PROD;
  }
  return nota;
}
