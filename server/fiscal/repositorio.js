import { novoId } from "../auth.js";
import { comTransacao, query } from "../db.js";
import { soDigitos } from "./validacao.js";

function iso(valor) {
  if (!valor) return "";
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  return String(valor).slice(0, 10);
}

export function mapEmitente(row) {
  if (!row) {
    return {
      cnpj: "", ie: "", razaoSocial: "", nomeFantasia: "", regime: "1", serie: 1, ultimoNumero: 0,
      logradouro: "", numero: "", bairro: "", municipio: "", codigoMunicipio: "", uf: "RJ", cep: "", fone: "",
    };
  }
  return {
    cnpj: row.cnpj || "",
    ie: row.ie || "",
    razaoSocial: row.razao_social || "",
    nomeFantasia: row.nome_fantasia || "",
    regime: String(row.regime || "1"),
    serie: Number(row.serie) || 1,
    ultimoNumero: Number(row.ultimo_numero) || 0,
    logradouro: row.logradouro || "",
    numero: row.numero || "",
    bairro: row.bairro || "",
    municipio: row.municipio || "",
    codigoMunicipio: row.codigo_municipio || "",
    uf: row.uf || "RJ",
    cep: row.cep || "",
    fone: row.fone || "",
  };
}

export function mapProdutoFiscal(row) {
  return {
    mercadoria: row.mercadoria,
    ncm: row.ncm || "",
    cfop: row.cfop || "5102",
    cest: row.cest || "",
    origem: String(row.origem ?? "0"),
    csosn: String(row.csosn || "102"),
    cstPis: row.cst_pis || "07",
    cstCofins: row.cst_cofins || "07",
    cstIbs: row.cst_ibs || "000",
    cClassTrib: row.c_class_trib || "000001",
    aliqIbsUf: Number(row.aliq_ibs_uf) || 0,
    aliqIbsMun: Number(row.aliq_ibs_mun) || 0,
    aliqCbs: Number(row.aliq_cbs) || 0,
  };
}

export function mapDestinatario(row) {
  if (!row) return null;
  return {
    cliente: row.cliente_nome,
    documento: row.documento || "",
    logradouro: row.logradouro || "",
    numero: row.numero || "",
    bairro: row.bairro || "",
    municipio: row.municipio || "",
    codigoMunicipio: row.codigo_municipio || "",
    uf: row.uf || "RJ",
    cep: row.cep || "",
  };
}

export function mapNota(row, completo = false) {
  const nota = {
    id: row.id,
    chave: row.chave || "",
    numero: Number(row.numero) || 0,
    serie: Number(row.serie) || 1,
    data: iso(row.data),
    clienteNome: row.cliente_nome || "",
    clienteDocumento: row.cliente_documento || "",
    status: row.status,
    cstat: row.cstat || "",
    motivo: row.motivo || "",
    valorTotal: Number(row.valor_total) || 0,
    nProt: row.n_prot || "",
    dhEmi: row.dh_emi || "",
    temDanfe: Boolean(row.danfe_base64),
    temXml: Boolean(row.xml_proc),
  };
  if (completo) {
    nota.xmlEnviado = row.xml_enviado || "";
    nota.xmlProc = row.xml_proc || "";
    nota.danfeBase64 = row.danfe_base64 || "";
  }
  return nota;
}

export function mapLancamento(row) {
  return {
    id: row.id,
    data: iso(row.data),
    tipo: row.tipo,
    descricao: row.descricao || "",
    valor: Number(row.valor) || 0,
    cliente: row.cliente || "",
  };
}

export async function lerEmitente() {
  const resultado = await query("SELECT * FROM fiscal_emitente WHERE id = 1");
  return mapEmitente(resultado.rows[0]);
}

export async function salvarEmitente(body) {
  const atual = await lerEmitente();
  const dados = {
    cnpj: soDigitos(body.cnpj ?? atual.cnpj),
    ie: String(body.ie ?? atual.ie).trim(),
    razaoSocial: String(body.razaoSocial ?? atual.razaoSocial).trim(),
    nomeFantasia: String(body.nomeFantasia ?? atual.nomeFantasia).trim(),
    regime: String(body.regime ?? atual.regime ?? "1"),
    serie: Number(body.serie ?? atual.serie) || 1,
    logradouro: String(body.logradouro ?? atual.logradouro).trim(),
    numero: String(body.numero ?? atual.numero).trim(),
    bairro: String(body.bairro ?? atual.bairro).trim(),
    municipio: String(body.municipio ?? atual.municipio).trim(),
    codigoMunicipio: soDigitos(body.codigoMunicipio ?? atual.codigoMunicipio),
    uf: String(body.uf ?? atual.uf ?? "RJ").trim().toUpperCase(),
    cep: soDigitos(body.cep ?? atual.cep),
    fone: soDigitos(body.fone ?? atual.fone),
  };
  await query(
    `INSERT INTO fiscal_emitente (
      id, cnpj, ie, razao_social, nome_fantasia, regime, serie, logradouro, numero, bairro,
      municipio, codigo_municipio, uf, cep, fone, atualizado_em
    ) VALUES (1, $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, NOW())
    ON CONFLICT (id) DO UPDATE SET
      cnpj = EXCLUDED.cnpj, ie = EXCLUDED.ie, razao_social = EXCLUDED.razao_social,
      nome_fantasia = EXCLUDED.nome_fantasia, regime = EXCLUDED.regime, serie = EXCLUDED.serie,
      logradouro = EXCLUDED.logradouro, numero = EXCLUDED.numero, bairro = EXCLUDED.bairro,
      municipio = EXCLUDED.municipio, codigo_municipio = EXCLUDED.codigo_municipio,
      uf = EXCLUDED.uf, cep = EXCLUDED.cep, fone = EXCLUDED.fone, atualizado_em = NOW()`,
    [
      dados.cnpj, dados.ie, dados.razaoSocial, dados.nomeFantasia, dados.regime, dados.serie,
      dados.logradouro, dados.numero, dados.bairro, dados.municipio, dados.codigoMunicipio,
      dados.uf, dados.cep, dados.fone,
    ],
  );
  return lerEmitente();
}

export async function reservarNumero() {
  return comTransacao(async (cliente) => {
    const atual = await cliente.query("SELECT * FROM fiscal_emitente WHERE id = 1 FOR UPDATE");
    const row = atual.rows[0];
    if (!row) throw Object.assign(new Error("Cadastre o emitente antes de emitir."), { status: 422 });
    const numero = Number(row.ultimo_numero) + 1;
    await cliente.query("UPDATE fiscal_emitente SET ultimo_numero = $1, atualizado_em = NOW() WHERE id = 1", [numero]);
    return { emitente: mapEmitente({ ...row, ultimo_numero: numero }), numero };
  });
}

export async function listarProdutosFiscais() {
  const resultado = await query("SELECT * FROM fiscal_produto ORDER BY mercadoria");
  return resultado.rows.map(mapProdutoFiscal);
}

export async function produtoFiscal(mercadoria) {
  const resultado = await query("SELECT * FROM fiscal_produto WHERE lower(mercadoria) = lower($1)", [mercadoria]);
  return resultado.rows[0] ? mapProdutoFiscal(resultado.rows[0]) : null;
}

export async function salvarProdutoFiscal(body) {
  const mercadoria = String(body.mercadoria || "").trim();
  if (!mercadoria) throw Object.assign(new Error("Informe a mercadoria."), { status: 422 });
  await query(
    `INSERT INTO fiscal_produto (
      mercadoria, ncm, cfop, cest, origem, csosn, cst_pis, cst_cofins, cst_ibs, c_class_trib,
      aliq_ibs_uf, aliq_ibs_mun, aliq_cbs
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
    ON CONFLICT (mercadoria) DO UPDATE SET
      ncm = EXCLUDED.ncm, cfop = EXCLUDED.cfop, cest = EXCLUDED.cest, origem = EXCLUDED.origem,
      csosn = EXCLUDED.csosn, cst_pis = EXCLUDED.cst_pis, cst_cofins = EXCLUDED.cst_cofins,
      cst_ibs = EXCLUDED.cst_ibs, c_class_trib = EXCLUDED.c_class_trib,
      aliq_ibs_uf = EXCLUDED.aliq_ibs_uf, aliq_ibs_mun = EXCLUDED.aliq_ibs_mun, aliq_cbs = EXCLUDED.aliq_cbs`,
    [
      mercadoria,
      soDigitos(body.ncm),
      soDigitos(body.cfop) || "5102",
      soDigitos(body.cest),
      String(body.origem ?? "0"),
      String(body.csosn || "102"),
      String(body.cstPis || "07"),
      String(body.cstCofins || "07"),
      String(body.cstIbs || "000"),
      String(body.cClassTrib || "000001"),
      Number(body.aliqIbsUf ?? 0.1) || 0,
      Number(body.aliqIbsMun ?? 0) || 0,
      Number(body.aliqCbs ?? 0.9) || 0,
    ],
  );
  return produtoFiscal(mercadoria);
}

export async function listarDestinatarios() {
  const resultado = await query("SELECT * FROM fiscal_destinatario ORDER BY cliente_nome");
  return resultado.rows.map(mapDestinatario);
}

export async function salvarDestinatario(body) {
  const cliente = String(body.cliente || "").trim();
  await query(
    `INSERT INTO fiscal_destinatario (
      cliente_nome, documento, logradouro, numero, bairro, municipio, codigo_municipio, uf, cep
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
    ON CONFLICT (cliente_nome) DO UPDATE SET
      documento = EXCLUDED.documento, logradouro = EXCLUDED.logradouro, numero = EXCLUDED.numero,
      bairro = EXCLUDED.bairro, municipio = EXCLUDED.municipio, codigo_municipio = EXCLUDED.codigo_municipio,
      uf = EXCLUDED.uf, cep = EXCLUDED.cep`,
    [
      cliente, soDigitos(body.documento), String(body.logradouro || "").trim(), String(body.numero || "").trim(),
      String(body.bairro || "").trim(), String(body.municipio || "").trim(), soDigitos(body.codigoMunicipio),
      String(body.uf || "RJ").trim().toUpperCase(), soDigitos(body.cep),
    ],
  );
}

export async function vendasDoDia(data) {
  const resultado = await query(
    `SELECT d.cliente, d.tipo, d.boa, d.fraca, e.mercadoria, e.preco, e.preco_fraco
     FROM destinos d
     JOIN entradas e ON e.id = d.entrada_id
     WHERE COALESCE(d.data, e.data) = $1::date
       AND COALESCE(d.boa, 0) + COALESCE(d.fraca, 0) > 0
       AND trim(d.cliente) <> ''
       AND lower(trim(d.cliente)) <> 'estoque'
       AND lower(trim(COALESCE(d.tipo, ''))) <> 'estoque'`,
    [data],
  );
  const grupos = new Map();
  for (const row of resultado.rows) {
    const cliente = String(row.cliente).trim();
    const chave = cliente.toLocaleLowerCase("pt-BR");
    const grupo = grupos.get(chave) || { cliente, caixas: 0, total: 0, semPreco: false, itens: [] };
    const partes = [
      ["boa", Number(row.boa) || 0, row.preco],
      ["fraca", Number(row.fraca) || 0, row.preco_fraco ?? row.preco],
    ];
    for (const [qualidade, quantidade, precoBruto] of partes) {
      if (quantidade <= 0) continue;
      const preco = precoBruto == null || precoBruto === "" ? null : Number(precoBruto);
      const semPreco = !(preco > 0);
      const valor = semPreco ? 0 : Math.round(quantidade * preco * 100) / 100;
      grupo.itens.push({
        mercadoria: row.mercadoria || "Mercadoria",
        classificacao: row.tipo || "",
        qualidade,
        quantidade,
        preco: semPreco ? null : preco,
        valor,
        semPreco,
      });
      grupo.caixas += quantidade;
      grupo.total = Math.round((grupo.total + valor) * 100) / 100;
      if (semPreco) grupo.semPreco = true;
    }
    grupos.set(chave, grupo);
  }
  return [...grupos.values()].sort((a, b) => a.cliente.localeCompare(b.cliente, "pt-BR"));
}

export async function notaAutorizadaNoDia(data, cliente) {
  const resultado = await query(
    `SELECT id, chave FROM fiscal_notas
     WHERE data = $1::date AND lower(cliente_nome) = lower($2) AND status = 'autorizada'
     LIMIT 1`,
    [data, cliente],
  );
  return resultado.rows[0] || null;
}

export async function inserirNota(dados) {
  const id = dados.id || novoId("nfe");
  await query(
    `INSERT INTO fiscal_notas (
      id, chave, numero, serie, data, cliente_nome, cliente_documento, status, cstat, motivo,
      xml_enviado, xml_proc, valor_total, n_prot, dh_emi
    ) VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [
      id, dados.chave || "", dados.numero, dados.serie, dados.data, dados.clienteNome, dados.clienteDocumento || "",
      dados.status, dados.cstat || "", dados.motivo || "", dados.xmlEnviado || "", dados.xmlProc || "",
      dados.valorTotal || 0, dados.nProt || "", dados.dhEmi || "",
    ],
  );
  return id;
}

export async function atualizarNota(id, dados) {
  const campos = [];
  const valores = [];
  const mapa = {
    chave: "chave", status: "status", cstat: "cstat", motivo: "motivo", xmlEnviado: "xml_enviado",
    xmlProc: "xml_proc", danfeBase64: "danfe_base64", nProt: "n_prot", valorTotal: "valor_total",
  };
  for (const [chave, coluna] of Object.entries(mapa)) {
    if (dados[chave] !== undefined) {
      valores.push(dados[chave]);
      campos.push(`${coluna} = $${valores.length}`);
    }
  }
  if (!campos.length) return;
  valores.push(id);
  await query(`UPDATE fiscal_notas SET ${campos.join(", ")}, atualizado_em = NOW() WHERE id = $${valores.length}`, valores);
}

export async function listarNotas(data) {
  const resultado = await query(
    `SELECT id, chave, numero, serie, data, cliente_nome, cliente_documento, status, cstat, motivo,
            valor_total, n_prot, dh_emi,
            (danfe_base64 IS NOT NULL AND danfe_base64 <> '') AS danfe_base64,
            (xml_proc IS NOT NULL AND xml_proc <> '') AS xml_proc
     FROM fiscal_notas
     WHERE ($1::date IS NULL OR data = $1::date)
     ORDER BY criado_em DESC
     LIMIT 80`,
    [data || null],
  );
  return resultado.rows.map((row) => mapNota(row));
}

export async function lerNota(id) {
  const resultado = await query("SELECT * FROM fiscal_notas WHERE id = $1", [id]);
  return resultado.rows[0] ? mapNota(resultado.rows[0], true) : null;
}

export async function inserirEvento(dados) {
  await query(
    `INSERT INTO fiscal_eventos (id, nota_id, tipo, sequencia, justificativa, cstat, motivo, xml_proc)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [novoId("evt"), dados.notaId, dados.tipo, dados.sequencia || 1, dados.justificativa || "", dados.cstat || "", dados.motivo || "", dados.xmlProc || ""],
  );
}

export async function proximaSequencia(notaId, tipo) {
  const resultado = await query(
    "SELECT COALESCE(MAX(sequencia), 0) + 1 AS proxima FROM fiscal_eventos WHERE nota_id = $1 AND tipo = $2",
    [notaId, tipo],
  );
  return Number(resultado.rows[0]?.proxima) || 1;
}

export async function inserirInutilizacao(dados) {
  await query(
    `INSERT INTO fiscal_inutilizacoes (id, serie, numero_ini, numero_fim, ano, justificativa, cstat, motivo, xml_proc)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [novoId("inu"), dados.serie, dados.numeroIni, dados.numeroFim, dados.ano, dados.justificativa, dados.cstat || "", dados.motivo || "", dados.xmlProc || ""],
  );
}

export async function listarLancamentos(data) {
  const resultado = await query(
    "SELECT * FROM financeiro_lancamentos WHERE data = $1::date AND tipo = 'entrada' ORDER BY criado_em DESC",
    [data],
  );
  return resultado.rows.map(mapLancamento);
}

export async function inserirLancamento(body) {
  const id = novoId("fin");
  const valor = Number(body.valor);
  await query(
    `INSERT INTO financeiro_lancamentos (id, data, tipo, descricao, valor, cliente)
     VALUES ($1,$2::date,'entrada',$3,$4,$5)`,
    [id, body.data, String(body.descricao || "").trim(), valor, String(body.cliente || "").trim()],
  );
  const resultado = await query("SELECT * FROM financeiro_lancamentos WHERE id = $1", [id]);
  return mapLancamento(resultado.rows[0]);
}

export async function apagarLancamento(id) {
  await query("DELETE FROM financeiro_lancamentos WHERE id = $1 AND tipo = 'entrada'", [id]);
}
