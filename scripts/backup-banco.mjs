import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const url = process.env.DATABASE_URL || "";
if (!url) {
  console.error("DATABASE_URL não configurada no .env");
  process.exit(1);
}

const usaSsl = url.includes("render.com") || process.env.PGSSL === "1";
const pool = new pg.Pool({
  connectionString: url,
  ssl: usaSsl ? { rejectUnauthorized: false } : undefined,
});

function ident(nome) {
  return `"${String(nome).replaceAll('"', '""')}"`;
}

function literal(valor, udt) {
  if (valor === null || valor === undefined) return "NULL";
  if (udt === "bool") return valor ? "TRUE" : "FALSE";
  if (["int2", "int4", "int8", "float4", "float8", "numeric"].includes(udt)) return String(valor);
  if (udt === "date") {
    const texto = valor instanceof Date ? valor.toISOString().slice(0, 10) : String(valor).slice(0, 10);
    return `'${texto}'::date`;
  }
  if (udt === "timestamp" || udt === "timestamptz") {
    const texto = valor instanceof Date ? valor.toISOString() : String(valor);
    return `'${texto.replaceAll("'", "''")}'::${udt}`;
  }
  if (udt === "json" || udt === "jsonb") {
    const texto = typeof valor === "string" ? valor : JSON.stringify(valor);
    return `'${texto.replaceAll("'", "''")}'::${udt}`;
  }
  if (udt.startsWith("_")) {
    const base = udt.slice(1);
    const lista = Array.isArray(valor) ? valor : [];
    return `ARRAY[${lista.map((item) => literal(item, base)).join(", ")}]::${base}[]`;
  }
  return `'${String(valor).replaceAll("'", "''")}'`;
}

function ordenar(tabelas, dependencias) {
  const nomes = [...tabelas];
  const feito = new Set();
  const ordem = [];
  function visitar(nome, pilha) {
    if (feito.has(nome)) return;
    if (pilha.has(nome)) return;
    pilha.add(nome);
    for (const pai of dependencias.get(nome) ?? []) {
      if (nomes.includes(pai)) visitar(pai, pilha);
    }
    pilha.delete(nome);
    feito.add(nome);
    ordem.push(nome);
  }
  for (const nome of nomes) visitar(nome, new Set());
  return ordem;
}

const agora = new Date();
const carimbo = agora.toISOString().replaceAll(":", "-").replace(/\.\d+Z$/, "Z");
const pasta = path.resolve("backups");
fs.mkdirSync(pasta, { recursive: true });
const arquivoSql = path.join(pasta, `galpao-${carimbo}.sql`);
const arquivoJson = path.join(pasta, `galpao-${carimbo}.json`);

try {
  const versao = await pool.query("SELECT version()");
  const tabelasRes = await pool.query(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
  );
  const tabelas = tabelasRes.rows.map((linha) => linha.tablename);
  const fks = await pool.query(`
    SELECT c.relname AS tabela, pc.relname AS depende
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_class pc ON pc.oid = con.confrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE con.contype = 'f' AND n.nspname = 'public'
  `);
  const dependencias = new Map();
  for (const linha of fks.rows) {
    const lista = dependencias.get(linha.tabela) ?? [];
    lista.push(linha.depende);
    dependencias.set(linha.tabela, lista);
  }
  const ordem = ordenar(tabelas, dependencias);

  const colunas = new Map();
  for (const tabela of ordem) {
    const res = await pool.query(
      `SELECT column_name, udt_name
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1
       ORDER BY ordinal_position`,
      [tabela],
    );
    colunas.set(tabela, res.rows);
  }

  const dados = {};
  const contagem = {};
  for (const tabela of ordem) {
    const res = await pool.query(`SELECT * FROM ${ident(tabela)}`);
    dados[tabela] = res.rows;
    contagem[tabela] = res.rows.length;
  }

  const sql = fs.createWriteStream(arquivoSql, { encoding: "utf8" });
  sql.write(`-- Backup do galpão em ${agora.toISOString()}\n`);
  sql.write(`-- ${versao.rows[0].version}\n`);
  sql.write("-- Restaurar num banco vazio: rode server/schema.sql e depois este arquivo.\n");
  sql.write("-- Este arquivo apaga as tabelas atuais antes de recolocar os dados.\n");
  sql.write("BEGIN;\n");
  if (ordem.length) {
    sql.write(`TRUNCATE TABLE ${ordem.map(ident).join(", ")} RESTART IDENTITY CASCADE;\n`);
  }
  for (const tabela of ordem) {
    const cols = colunas.get(tabela);
    const nomes = cols.map((coluna) => ident(coluna.column_name)).join(", ");
    for (const linha of dados[tabela]) {
      const valores = cols.map((coluna) => literal(linha[coluna.column_name], coluna.udt_name)).join(", ");
      sql.write(`INSERT INTO ${ident(tabela)} (${nomes}) VALUES (${valores});\n`);
    }
  }
  sql.write("COMMIT;\n");
  await new Promise((resolve, reject) => {
    sql.end(resolve);
    sql.on("error", reject);
  });

  fs.writeFileSync(
    arquivoJson,
    JSON.stringify({ geradoEm: agora.toISOString(), versao: versao.rows[0].version, tabelas: dados }, null, 2),
  );

  const tamanhoSql = fs.statSync(arquivoSql).size;
  const tamanhoJson = fs.statSync(arquivoJson).size;
  console.log(JSON.stringify({ arquivoSql, arquivoJson, tamanhoSql, tamanhoJson, contagem }, null, 2));
} finally {
  await pool.end();
}
