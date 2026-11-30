import { CODIGO_UF } from "./config.js";
import {
  aliquota,
  dinheiro,
  forcarHomologacao,
  soDigitos,
  validarCfop,
  validarNcm,
} from "./validacao.js";

function codigoNota() {
  let codigo = String(Math.floor(10000000 + Math.random() * 90000000));
  if (/^(\d)\1{7}$/.test(codigo)) codigo = codigoNumericoDiferente(codigo);
  return codigo;
}

function codigoNumericoDiferente(codigo) {
  const trocado = `${codigo.slice(0, 7)}${codigo.endsWith("1") ? "2" : "1"}`;
  return trocado;
}

function imposto(item, regime) {
  const origem = Number(item.fiscal.origem) || 0;
  const simples = regime === "1" || regime === "2" || regime === "4";
  const icms = simples
    ? { ICMSSN102: { orig: origem, CSOSN: Number(item.fiscal.csosn) || 102 } }
    : { ICMS40: { orig: origem, CST: "40" } };
  const ibs = tributoIbs(item);
  return {
    ICMS: icms,
    PIS: { PISNT: { CST: item.fiscal.cstPis || "07" } },
    COFINS: { COFINSNT: { CST: item.fiscal.cstCofins || "07" } },
    IBSCBS: ibs.grupo,
    totais: ibs.totais,
  };
}

function tributoIbs(item) {
  const base = Number(item.valor);
  const pUf = Number(item.fiscal.aliqIbsUf) || 0;
  const pMun = Number(item.fiscal.aliqIbsMun) || 0;
  const pCbs = Number(item.fiscal.aliqCbs) || 0;
  const vIbsUf = Math.round(base * pUf) / 100;
  const vIbsMun = Math.round(base * pMun) / 100;
  const vIbs = Math.round((vIbsUf + vIbsMun) * 100) / 100;
  const vCbs = Math.round(base * pCbs) / 100;
  return {
    grupo: {
      CST: item.fiscal.cstIbs || "000",
      cClassTrib: item.fiscal.cClassTrib || "000001",
      gIBSCBS: {
        vBC: dinheiro(base),
        gIBSUF: { pIBSUF: aliquota(pUf), vIBSUF: dinheiro(vIbsUf) },
        gIBSMun: { pIBSMun: aliquota(pMun), vIBSMun: dinheiro(vIbsMun) },
        vIBS: dinheiro(vIbs),
        gCBS: { pCBS: aliquota(pCbs), vCBS: dinheiro(vCbs) },
      },
    },
    totais: { base, vIbsUf, vIbsMun, vIbs, vCbs },
  };
}

export function montarNFe({ emitente, destinatario, itens, dias = [], numero, ambiente, dhEmi }) {
  const ufEmit = String(emitente.uf || "RJ").toUpperCase();
  const ufDest = String(destinatario.uf || ufEmit).toUpperCase();
  const idDest = ufEmit === ufDest ? 1 : 2;
  const regime = String(emitente.regime || "1");
  let caixas = 0;
  let total = 0;
  const somas = { base: 0, vIbsUf: 0, vIbsMun: 0, vIbs: 0, vCbs: 0 };
  const det = itens.map((item, indice) => {
    const fiscal = {
      cfop: "5102",
      origem: "0",
      csosn: "102",
      cstPis: "07",
      cstCofins: "07",
      cstIbs: "000",
      cClassTrib: "000001",
      aliqIbsUf: 0.1,
      aliqIbsMun: 0,
      aliqCbs: 0.9,
      ...item.fiscal,
    };
    const preparado = { ...item, fiscal: { ...fiscal, ncm: validarNcm(fiscal.ncm), cfop: validarCfop(fiscal.cfop, idDest) } };
    const impostos = imposto(preparado, regime);
    caixas += Number(item.quantidade);
    total = Math.round((total + Number(item.valor)) * 100) / 100;
    for (const chave of Object.keys(somas)) somas[chave] = Math.round((somas[chave] + impostos.totais[chave]) * 100) / 100;
    const prod = {
      cProd: String(indice + 1),
      cEAN: "SEM GTIN",
      xProd: `${item.mercadoria}${item.qualidade === "fraca" ? " FRACO" : ""}`.toUpperCase().slice(0, 120),
      NCM: preparado.fiscal.ncm,
      CFOP: preparado.fiscal.cfop,
      uCom: "CX",
      qCom: item.quantidade,
      vUnCom: dinheiro(item.preco),
      vProd: dinheiro(item.valor),
      cEANTrib: "SEM GTIN",
      uTrib: "CX",
      qTrib: item.quantidade,
      vUnTrib: dinheiro(item.preco),
      indTot: 1,
    };
    if (soDigitos(preparado.fiscal.cest).length === 7) prod.CEST = soDigitos(preparado.fiscal.cest);
    return {
      prod,
      imposto: {
        ICMS: impostos.ICMS,
        PIS: impostos.PIS,
        COFINS: impostos.COFINS,
        IBSCBS: impostos.IBSCBS,
      },
    };
  });
  const foneEmit = soDigitos(emitente.fone);
  const enderEmit = {
    xLgr: emitente.logradouro,
    nro: String(emitente.numero),
    xBairro: emitente.bairro,
    cMun: Number(soDigitos(emitente.codigoMunicipio)),
    xMun: emitente.municipio,
    UF: ufEmit,
    CEP: soDigitos(emitente.cep),
    cPais: 1058,
    xPais: "BRASIL",
  };
  if (foneEmit.length >= 10) enderEmit.fone = foneEmit;
  const nota = {
    idLote: numero,
    indSinc: 1,
    NFe: [
      {
        infNFe: {
          ide: {
            cUF: CODIGO_UF[ufEmit],
            cNF: codigoNota(),
            natOp: "Venda de Mercadorias",
            mod: 55,
            serie: String(emitente.serie || 1),
            nNF: numero,
            dhEmi,
            tpNF: 1,
            idDest,
            cMunFG: Number(soDigitos(emitente.codigoMunicipio)),
            tpImp: 1,
            tpEmis: 1,
            cDV: 0,
            tpAmb: ambiente,
            finNFe: 1,
            indFinal: 1,
            indPres: 1,
            procEmi: 0,
            verProc: "Galpao1.0",
          },
          emit: {
            CNPJCPF: soDigitos(emitente.cnpj),
            xNome: emitente.razaoSocial,
            xFant: emitente.nomeFantasia || emitente.razaoSocial,
            enderEmit,
            IE: String(emitente.ie).trim(),
            CRT: Number(regime) || 1,
          },
          dest: {
            CNPJCPF: soDigitos(destinatario.documento),
            xNome: destinatario.nome,
            enderDest: {
              xLgr: destinatario.logradouro,
              nro: String(destinatario.numero),
              xBairro: destinatario.bairro,
              cMun: Number(soDigitos(destinatario.codigoMunicipio)),
              xMun: destinatario.municipio,
              UF: ufDest,
              CEP: soDigitos(destinatario.cep),
              cPais: 1058,
              xPais: "BRASIL",
            },
            indIEDest: 9,
          },
          det,
          total: {
            ICMSTot: {
              vBC: "0.00",
              vICMS: "0.00",
              vICMSDeson: "0.00",
              vFCP: "0.00",
              vBCST: "0.00",
              vST: "0.00",
              vFCPST: "0.00",
              vFCPSTRet: "0.00",
              vProd: dinheiro(total),
              vFrete: "0.00",
              vSeg: "0.00",
              vDesc: "0.00",
              vII: "0.00",
              vIPI: "0.00",
              vIPIDevol: "0.00",
              vPIS: "0.00",
              vCOFINS: "0.00",
              vOutro: "0.00",
              vNF: dinheiro(total),
            },
            IBSCBSTot: {
              vBCIBSCBS: dinheiro(somas.base),
              gIBS: {
                gIBSUF: { vDif: "0.00", vDevTrib: "0.00", vIBSUF: dinheiro(somas.vIbsUf) },
                gIBSMun: { vDif: "0.00", vDevTrib: "0.00", vIBSMun: dinheiro(somas.vIbsMun) },
                vIBS: dinheiro(somas.vIbs),
                vCredPres: "0.00",
                vCredPresCondSus: "0.00",
              },
              gCBS: {
                vDif: "0.00",
                vDevTrib: "0.00",
                vCBS: dinheiro(somas.vCbs),
                vCredPres: "0.00",
                vCredPresCondSus: "0.00",
              },
              vNFTot: dinheiro(total + somas.vIbs + somas.vCbs),
            },
          },
          transp: {
            modFrete: 0,
            vol: [{ qVol: caixas, esp: "CAIXA" }],
          },
          pag: {
            detPag: [{ indPag: 0, tPag: "01", vPag: dinheiro(total) }],
          },
          infAdic: {
            infCpl: [
              `Quantidade de Volumes: ${caixas}`,
              dias.length ? `Dias: ${dias.map((dia) => dia.split("-").reverse().join("/")).join(", ")}.` : "",
              "DOC. EMITIDO POR ME OU EPP, NAO GERA DIREITO A CREDITO FISCAL OU IPI.",
            ].filter(Boolean).join(" ").slice(0, 5000),
          },
        },
      },
    ],
  };
  return { nota: forcarHomologacao(nota, ambiente), total, caixas };
}
