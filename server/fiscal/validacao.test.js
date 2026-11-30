import assert from "node:assert/strict";
import test from "node:test";
import { mensagemSegura } from "./erros.js";
import { montarNFe } from "./mapper.js";
import { montarProcNFe } from "./procnfe.js";
import {
  NOME_HOMOLOG_DEST,
  NOME_HOMOLOG_PROD,
  dentroDoPrazoCancelamento,
  forcarHomologacao,
  validarJustificativa,
  validarNcm,
} from "./validacao.js";
import { FalhaFiscal } from "./erros.js";

test("NCM com 7 dígitos bloqueia antes da SEFAZ", () => {
  assert.throws(() => validarNcm("1234567"), (erro) => {
    assert.ok(erro instanceof FalhaFiscal);
    assert.match(erro.message, /não foi enviada à SEFAZ/);
    return true;
  });
});

test("NCM com 8 dígitos passa na validação local", () => {
  assert.equal(validarNcm("0702.00.00"), "07020000");
});

test("homologação força o nome padrão do destinatário e do primeiro item", () => {
  const nota = {
    NFe: [{
      infNFe: {
        ide: { tpAmb: 1 },
        dest: { xNome: "Hortifruti da Esquina" },
        det: [{ prod: { xProd: "Tomate" } }],
      },
    }],
  };
  forcarHomologacao(nota, 2);
  assert.equal(nota.NFe[0].infNFe.dest.xNome, NOME_HOMOLOG_DEST);
  assert.equal(nota.NFe[0].infNFe.det[0].prod.xProd, NOME_HOMOLOG_PROD);
  assert.equal(nota.NFe[0].infNFe.det[0].infAdProd, "Tomate");
  assert.equal(nota.NFe[0].infNFe.ide.tpAmb, 2);
});

test("procNFe junta assinatura e protocolo", () => {
  const proc = montarProcNFe(
    `<NFe><infNFe Id="NFe123"></infNFe><Signature></Signature></NFe>`,
    `<protNFe versao="4.00"><infProt><cStat>100</cStat></infProt></protNFe>`,
  );
  assert.match(proc, /<Signature>/);
  assert.match(proc, /<protNFe/);
  assert.match(proc, /<nfeProc/);
});

test("cancelamento exige 15 caracteres e respeita 24 horas", () => {
  assert.throws(() => validarJustificativa("curto", "A justificativa do cancelamento"), /15/);
  assert.equal(dentroDoPrazoCancelamento(new Date(Date.now() - 60 * 60 * 1000).toISOString()), true);
  assert.equal(dentroDoPrazoCancelamento(new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString()), false);
});

const emitente = {
  cnpj: "11444777000161",
  ie: "123456",
  razaoSocial: "Galpao Empório",
  nomeFantasia: "Galpao",
  regime: "1",
  serie: 1,
  logradouro: "Rua do Galpão",
  numero: "10",
  bairro: "Centro",
  municipio: "Rio de Janeiro",
  codigoMunicipio: "3304557",
  uf: "RJ",
  cep: "20040020",
  fone: "",
};

const destinatario = {
  nome: "Cliente da feira",
  documento: "39053344705",
  logradouro: "Rua B",
  numero: "20",
  bairro: "Centro",
  municipio: "Rio de Janeiro",
  codigoMunicipio: "3304557",
  uf: "RJ",
  cep: "20040020",
};

test("monta a NF-e síncrona de homologação com IBS e CBS", () => {
  const { nota, total } = montarNFe({
    emitente,
    destinatario,
    itens: [{
      mercadoria: "Tomate",
      qualidade: "boa",
      quantidade: 2,
      preco: 10,
      valor: 20,
      fiscal: {
        ncm: "07020000",
        cfop: "5102",
        cest: "",
        origem: "0",
        csosn: "102",
        cstPis: "07",
        cstCofins: "07",
        cstIbs: "000",
        cClassTrib: "000001",
        aliqIbsUf: 0.1,
        aliqIbsMun: 0,
        aliqCbs: 0.9,
      },
    }],
    numero: 1,
    ambiente: 2,
    dhEmi: "2026-11-30T10:00:00-03:00",
  });
  assert.equal(total, 20);
  assert.equal(nota.indSinc, 1);
  assert.equal(nota.NFe[0].infNFe.ide.cUF, 33);
  assert.equal(nota.NFe[0].infNFe.dest.xNome, NOME_HOMOLOG_DEST);
  assert.equal(nota.NFe[0].infNFe.det[0].prod.xProd, NOME_HOMOLOG_PROD);
  assert.equal(nota.NFe[0].infNFe.det[0].prod.NCM, "07020000");
  assert.ok(nota.NFe[0].infNFe.det[0].imposto.IBSCBS);
  assert.equal(nota.NFe[0].infNFe.total.IBSCBSTot.gCBS.vCBS, "0.18");
});

test("NCM com 7 dígitos impede a montagem da nota", () => {
  assert.throws(
    () => montarNFe({
      emitente,
      destinatario,
      itens: [{
        mercadoria: "Tomate",
        qualidade: "boa",
        quantidade: 1,
        preco: 10,
        valor: 10,
        fiscal: { ncm: "1234567", cfop: "5102" },
      }],
      numero: 2,
      ambiente: 2,
      dhEmi: "2026-11-30T10:00:00-03:00",
    }),
    /não foi enviada à SEFAZ/,
  );
});

test("mensagem de erro não devolve a senha do certificado", () => {
  const texto = mensagemSegura(new Error("falha ao abrir senhaCertificado=segredo-a1"), "segredo-a1");
  assert.equal(texto.includes("segredo-a1"), false);
});
