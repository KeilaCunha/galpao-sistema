import type { DestinoEntrada } from "../types";
import { abrevCliente } from "./abrev";
import type { RelatorioCaixas } from "./caixas";
import { abrevTipo, destinoEhSobra, qtdDestino, rotuloClasseSobra, tipoEhFraco, tipoEhPerda } from "./classificacao";
import {
  calcularSobra,
  destinosVisiveis,
  partesFeitoFolha,
  partesFeitoTotais,
  resumoQtdFeita,
  statusQtdFeita,
  type ParteFeitoFolha,
} from "./destino";
import { formatDate, formatParPreco } from "./format";
import type { LinhaComparacaoMercadoria } from "./pedido";
import type { LinhaFornecedor, RelatorioFornecedor, RelatorioOperacao, RelatorioSobra } from "./relatorio";

function esc(valor: string): string {
  return valor
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function cabecalho(titulo: string, de: string, ate: string, extra?: string): string {
  const periodo = de === ate ? formatDate(de) : `${formatDate(de)} a ${formatDate(ate)}`;
  return `
    <header>
      <p class="marca">Galpão Empório</p>
      <h1>${esc(titulo)}</h1>
      <p class="periodo">Período: ${esc(periodo)}${extra ? ` · ${esc(extra)}` : ""}</p>
    </header>
  `;
}

function estilos(): string {
  return `
    <style>
      @page { size: A4 landscape; margin: 12mm; }
      * { box-sizing: border-box; }
      html, body { background: #fff; color: #171717; }
      body { font-family: "Segoe UI", Arial, sans-serif; font-size: 12px; margin: 0; padding: 8px; }
      header { border-bottom: 2px solid #166534; padding-bottom: 10px; margin-bottom: 16px; }
      .marca { text-transform: uppercase; letter-spacing: 0.16em; font-size: 11px; color: #166534; font-weight: 700; margin: 0; }
      h1 { font-size: 20px; margin: 4px 0 2px; }
      .periodo { margin: 0; color: #525252; }
      h2 { font-size: 13px; margin: 18px 0 8px; text-transform: uppercase; letter-spacing: 0.06em; color: #404040; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
      th, td { border-bottom: 1px solid #e5e5e5; padding: 6px 8px; text-align: left; }
      th { font-size: 10px; text-transform: uppercase; color: #737373; }
      td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
      table.folha th.mercadoria, table.folha td.mercadoria { width: 1%; white-space: nowrap; padding-right: 10px; }
      table.folha th.veio, table.folha td.veio,
      table.folha th.feito, table.folha td.feito,
      table.folha th.preco, table.folha td.preco,
      table.folha th.destino, table.folha td.destino { border-left: 1px solid #a3a3a3; padding-left: 10px; padding-right: 10px; }
      table.folha th.veio, table.folha td.veio { width: 1%; white-space: nowrap; text-align: left; font-variant-numeric: tabular-nums; }
      table.folha th.feito { width: 1%; white-space: nowrap; text-align: left; font-variant-numeric: tabular-nums; }
      table.folha td.feito { width: 1%; text-align: left; font-variant-numeric: tabular-nums; white-space: nowrap; }
      .feito-linha { white-space: nowrap; font-weight: 700; }
      .feito-fr { color: #d97706; }
      .feito-perda { color: #dc2626; }
      .feito-ok { margin-top: 2px; font-size: 10px; font-weight: 600; color: #16a34a; white-space: nowrap; }
      .feito-falta { margin-top: 2px; font-size: 10px; font-weight: 600; color: #dc2626; white-space: nowrap; }
      .feito sup { font-size: 9px; font-weight: 800; }
      table.folha th.preco, table.folha td.preco { width: 1%; white-space: nowrap; text-align: left; font-variant-numeric: tabular-nums; }
      .chips { display: flex; flex-wrap: wrap; gap: 4px; }
      .chip { display: inline-flex; align-items: center; border-radius: 4px; padding: 1px 6px; font-size: 11px; font-weight: 700; background: #ecfdf5; color: #15803d; }
      .chip.fr { background: #fffbeb; color: #b45309; }
      .chip.perda { background: #fef2f2; color: #dc2626; }
      .chip.sobra { background: #fffbeb; color: #b45309; }
      .marca-sobra { display: inline-block; margin-right: 4px; padding: 0 4px; border-radius: 4px; background: #fffbeb; color: #b45309; font-size: 9px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; }
      tfoot td { font-weight: 700; border-top: 2px solid #171717; }
      tr.separa-data td { border-top: 3px solid #171717; border-bottom: none; padding: 0; height: 0; line-height: 0; font-size: 0; }
      tfoot .rotulo { display: block; margin-top: 2px; font-size: 9px; font-weight: 700; color: #737373; text-transform: uppercase; letter-spacing: 0.06em; }
      .cards { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 16px; }
      .card { flex: 1; min-width: 110px; border: 1px solid #e5e5e5; border-radius: 8px; padding: 8px 10px; }
      .card strong { display: block; font-size: 18px; }
      .card span { color: #737373; font-size: 10px; text-transform: uppercase; }
      .grupo { margin-bottom: 18px; page-break-inside: avoid; }
      .grupo h3 { margin: 0 0 6px; font-size: 14px; }
      .obs { color: #525252; font-size: 11px; font-style: italic; margin-top: 2px; }
      .vazio { color: #737373; }
      .sit { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; }
      .sit.bate { color: #16a34a; }
      .sit.falta { color: #a16207; }
      .sit.nao-chegou { color: #dc2626; }
      .sit.do-estoque, .sit.sobra { color: #166534; }
      .sit.sem-pedido { color: #a3a3a3; }
    </style>
  `;
}

function documento(titulo: string, corpo: string): string {
  return `<!DOCTYPE html>
  <html lang="pt-BR">
    <head>
      <meta charset="utf-8" />
      <title>${esc(titulo)}</title>
      ${estilos()}
    </head>
    <body>${corpo}</body>
  </html>`;
}

export function imprimirRelatorioOperacao(relatorio: RelatorioOperacao) {
  const titulo = "Relatório da operação";
  const linhasDia = relatorio.dias
    .map(
      (dia) => `
      <tr>
        <td>${esc(formatDate(dia.data))}</td>
        <td class="num">${dia.recebido}</td>
        <td class="num">${dia.feitoBom}</td>
        <td class="num">${dia.feitoFraco}</td>
        <td class="num">${dia.perda}</td>
      </tr>`,
    )
    .join("");

  const corpo = `
    ${cabecalho(titulo, relatorio.de, relatorio.ate)}
    <div class="cards">
      <div class="card"><strong>${relatorio.recebido}</strong><span>Recebido</span></div>
      <div class="card"><strong>${relatorio.feitoBom}</strong><span>Feito bom</span></div>
      <div class="card"><strong>${relatorio.feitoFraco}</strong><span>Feito fraco</span></div>
      <div class="card"><strong>${relatorio.perda}</strong><span>Perda</span></div>
    </div>
    <h2>Por dia</h2>
    ${
      relatorio.dias.length === 0
        ? `<p class="vazio">Nenhum movimento neste período.</p>`
        : `<table>
            <thead><tr><th>Data</th><th class="num">Recebido</th><th class="num">Bom</th><th class="num">Fraco</th><th class="num">Perda</th></tr></thead>
            <tbody>${linhasDia}</tbody>
          </table>`
    }
    ${
      relatorio.observacoes.length === 0
        ? ""
        : `<h2>Observações</h2>
          <table>
            <thead><tr><th>Data</th><th>Fornecedor</th><th>Mercadoria</th><th>Observação</th></tr></thead>
            <tbody>
              ${relatorio.observacoes
                .map(
                  (item) => `
                <tr>
                  <td>${esc(formatDate(item.data))}</td>
                  <td>${esc(item.produtor)}</td>
                  <td>${esc(item.mercadoria)}</td>
                  <td>${esc(item.texto)}</td>
                </tr>`,
                )
                .join("")}
            </tbody>
          </table>`
    }
  `;
  abrirImpressao(titulo, corpo);
}

function chipsDestino(destinos: DestinoEntrada[]): string {
  if (destinos.length === 0) return `<span class="vazio">—</span>`;
  const chips: string[] = [];
  for (const destino of destinos) {
    const tipo = destino.tipo?.trim();
    const qtd = qtdDestino(destino) ?? 0;
    const soFraca = !tipo && (destino.fraca ?? 0) > 0 && !(destino.boa ?? 0);
    const osDois = !tipo && (destino.boa ?? 0) > 0 && (destino.fraca ?? 0) > 0;
    const fraco = tipoEhFraco(tipo) || soFraca;
    const ehPerda = tipoEhPerda(tipo);
    const ehEstoque = destinoEhSobra(destino);
    const tipoAbrev = abrevTipo(tipo);
    if (ehEstoque) {
      if (qtd > 0) {
        const classe = rotuloClasseSobra(destino.tipo);
        const fr = classe ? ` ${classe}` : (destino.fraca ?? 0) > 0 && !(destino.boa ?? 0) ? " fr" : "";
        chips.push(`<span class="chip sobra">${qtd} sobra${fr}</span>`);
      }
    } else if (ehPerda) {
      const perda = destino.perda ?? qtd;
      if (perda > 0) chips.push(`<span class="chip perda">${perda} perda</span>`);
    } else if (osDois) {
      chips.push(`<span class="chip">${destino.boa} ${esc(abrevCliente(destino.cliente))}</span>`);
      chips.push(`<span class="chip fr">${destino.fraca} ${esc(abrevCliente(destino.cliente))} fr</span>`);
    } else if (qtd > 0) {
      const extra = tipoAbrev ? ` ${esc(tipoAbrev)}` : fraco ? " fr" : "";
      chips.push(`<span class="chip${fraco ? " fr" : ""}">${qtd} ${esc(abrevCliente(destino.cliente))}${extra}</span>`);
    }
    if (!ehPerda && !ehEstoque && (destino.perda ?? 0) > 0) {
      chips.push(`<span class="chip perda">${destino.perda} perda</span>`);
    }
  }
  return chips.length ? `<div class="chips">${chips.join("")}</div>` : `<span class="vazio">—</span>`;
}

function htmlMarcacaoFeito(partes: ParteFeitoFolha[]): string {
  if (partes.length === 0) return `<span class="vazio">—</span>`;
  return partes
    .map((parte, i) => {
      const sep = i > 0 ? " + " : "";
      if (parte.perda) return `${sep}<span class="feito-perda">${parte.n} perda</span>`;
      const cls = parte.sup === "fr" ? ' class="feito-fr"' : "";
      const sup = parte.sup ? `<sup>${esc(parte.sup)}</sup>` : "";
      return `${sep}<span${cls}>${parte.n}${sup}</span>`;
    })
    .join("");
}

function htmlFeitoFolha(linha: LinhaFornecedor): string {
  const args = {
    mercadoria: linha.mercadoria,
    destinos: linha.destinosFeito,
    qtd: linha.veio,
    feitaBoa: linha.feitaBoa,
    feitaAa: linha.feitaAa,
    feitaA: linha.feitaA,
    feitaFraca: linha.feitaFraca,
    feitaPerda: linha.feitaPerda,
    rendimentoExtra: linha.rendimentoExtra,
  };
  const partes = partesFeitoFolha(args);
  if (partes.length === 0) return `<span class="vazio">—</span>`;
  const resumo = resumoQtdFeita(args);
  const status = statusQtdFeita(linha.veio, resumo);
  const sobra = calcularSobra(linha.veio, resumo);
  let extra = "";
  if (status === "parcial") extra = `<div class="feito-falta">falta fazer ${sobra}</div>`;
  if (status === "completo" || status === "excedente") extra = `<div class="feito-ok">completo</div>`;
  return `<div class="feito-linha">${htmlMarcacaoFeito(partes)}</div>${extra}`;
}

export function imprimirRelatorioFornecedor(relatorio: RelatorioFornecedor) {
  const titulo = "Relatório por fornecedor";
  const feitoTotal = relatorio.grupos.reduce((soma, grupo) => soma + grupo.boa + grupo.fraca, 0);
  const grupos = relatorio.grupos
    .map((grupo) => {
      const linhas = grupo.linhas
        .map(
          (linha, i) => `
          ${i > 0 && grupo.linhas[i - 1].data !== linha.data ? `<tr class="separa-data"><td colspan="5"></td></tr>` : ""}
          <tr>
            <td class="mercadoria">${linha.vendaDaSobra ? `<span class="marca-sobra">da sobra</span>` : ""}${esc(formatDate(linha.data))} · ${esc(linha.mercadoria)}${linha.observacao ? `<div class="obs">${esc(linha.observacao)}</div>` : ""}</td>
            <td class="veio">${linha.veio}</td>
            <td class="feito">${htmlFeitoFolha(linha)}</td>
            <td class="preco">${esc(formatParPreco(linha.preco, linha.precoFraco, linha.precoPerda, linha.precoAa, linha.precoA))}</td>
            <td class="destino">${chipsDestino(destinosVisiveis(linha.destinos, linha.feitaPerda))}</td>
          </tr>`,
        )
        .join("");
      return `
        <div class="grupo">
          <h3>${esc(grupo.produtor)}</h3>
          <table class="folha">
            <thead>
              <tr>
                <th class="mercadoria">Mercadoria</th>
                <th class="veio">Veio</th>
                <th class="feito">Feito</th>
                <th class="preco">Preço</th>
                <th class="destino">Destino</th>
              </tr>
            </thead>
            <tbody>${linhas}</tbody>
            <tfoot>
              <tr>
                <td class="mercadoria">Total ${esc(grupo.produtor)}</td>
                <td class="veio">${grupo.veio}</td>
                <td class="feito">${htmlMarcacaoFeito(partesFeitoTotais(grupo.boa, grupo.fraca, grupo.perda))}</td>
                <td class="preco"></td>
                <td class="destino"></td>
              </tr>
            </tfoot>
          </table>
        </div>`;
    })
    .join("");

  const corpo = `
    ${cabecalho(titulo, relatorio.de, relatorio.ate, relatorio.grupos.length === 1 ? relatorio.grupos[0].produtor : undefined)}
    <div class="cards">
      <div class="card"><strong>${relatorio.veio}</strong><span>Caixas recebidas</span></div>
      <div class="card"><strong>${feitoTotal}</strong><span>Feito no dia</span></div>
    </div>
    ${relatorio.grupos.length === 0 ? `<p class="vazio">Nenhuma carga neste período.</p>` : grupos}
  `;
  abrirImpressao(titulo, corpo);
}

function rotuloFraca(qtd: number, fraca: number) {
  if (fraca <= 0) return "";
  return fraca >= qtd ? " FR" : ` ${fraca} FR`;
}

export function imprimirRelatorioSobra(relatorio: RelatorioSobra) {
  const titulo = relatorio.fornecedor ? `Sobra em estoque · ${relatorio.fornecedor}` : "Sobra em estoque";
  const resumo =
    relatorio.porMercadoria.length === 0
      ? `<p class="vazio">Nada sobrando nesse dia.</p>`
      : `<table>
          <thead><tr><th>Mercadoria</th><th class="num">Sobra</th></tr></thead>
          <tbody>
            ${relatorio.porMercadoria
              .map((item) => `<tr><td>${esc(item.mercadoria)}</td><td class="num">${item.qtd} cx</td></tr>`)
              .join("")}
          </tbody>
          <tfoot><tr><td>Total</td><td class="num">${relatorio.total} cx</td></tr></tfoot>
        </table>`;
  const grupos = relatorio.dias
    .map(
      (dia) => `
      <div class="grupo">
        <h3>${esc(formatDate(dia.data))} · ${dia.total} cx</h3>
        <table>
          <thead><tr><th>Fornecedor</th><th>Mercadoria</th><th class="num">Sobra</th></tr></thead>
          <tbody>
            ${dia.itens
              .map(
                (item) => `<tr>
                  <td>${esc(item.produtor)}</td>
                  <td>${esc(item.mercadoria)}</td>
                  <td class="num">${item.qtd} cx${rotuloFraca(item.qtd, item.fraca)}</td>
                </tr>`,
              )
              .join("")}
          </tbody>
          <tfoot><tr><td colspan="2">Total do dia</td><td class="num">${dia.total} cx</td></tr></tfoot>
        </table>
      </div>`,
    )
    .join("");

  const corpo = `
    ${cabecalho(titulo, relatorio.posicao, relatorio.posicao, relatorio.fornecedor)}
    <div class="cards">
      <div class="card"><strong>${relatorio.lotes}</strong><span>Lotes</span></div>
      <div class="card"><strong>${relatorio.total} cx</strong><span>Sobra em estoque</span></div>
    </div>
    <h2>Por mercadoria</h2>
    ${resumo}
    ${relatorio.dias.length ? `<h2>Por dia da carga</h2>${grupos}` : ""}
  `;
  abrirImpressao(titulo, corpo);
}

export function imprimirRelatorioCaixas(relatorio: RelatorioCaixas) {
  const titulo = "Relatório de caixas";
  const extra = relatorio.tipo ? `Tipo: ${relatorio.tipo}` : "Todos os tipos";
  const linhasDia = relatorio.movimentos
    .map(
      (item) => `
      <tr>
        <td>${esc(formatDate(item.data))}</td>
        <td>${esc(item.fornecedor)}</td>
        <td class="num">${item.veio || "—"}</td>
        <td class="num">${item.pegou || "—"}</td>
        <td>${esc(
          item.detalhe.length
            ? item.detalhe.map((parte) => `${parte.pegou} ${parte.tipo}`).join(" · ")
            : "—",
        )}</td>
      </tr>`,
    )
    .join("");
  const linhasFornecedor = relatorio.fornecedores
    .map(
      (item) => `
      <tr>
        <td>${esc(item.nome)}</td>
        <td class="num">${item.veio || "—"}</td>
        <td class="num">${item.pegou || "—"}</td>
        <td class="num">${item.estoque}</td>
      </tr>`,
    )
    .join("");

  const corpo = `
    ${cabecalho(titulo, relatorio.de, relatorio.ate, extra)}
    <div class="cards">
      <div class="card"><strong>${relatorio.veio}</strong><span>Veio</span></div>
      <div class="card"><strong>${relatorio.pegou}</strong><span>Pegou</span></div>
      <div class="card"><strong>${relatorio.estoque}</strong><span>Com os fornecedores</span></div>
    </div>
    <h2>Por dia</h2>
    ${
      relatorio.movimentos.length === 0
        ? `<p class="vazio">Nenhum movimento de caixa neste período.</p>`
        : `<table>
            <thead><tr><th>Data</th><th>Fornecedor</th><th class="num">Veio</th><th class="num">Pegou</th><th>Tipo</th></tr></thead>
            <tbody>${linhasDia}</tbody>
          </table>`
    }
    <h2>Por fornecedor</h2>
    ${
      relatorio.fornecedores.length === 0
        ? `<p class="vazio">Nenhum fornecedor neste período.</p>`
        : `<table>
            <thead><tr><th>Fornecedor</th><th class="num">Veio</th><th class="num">Pegou</th><th class="num">Estoque dele</th></tr></thead>
            <tbody>${linhasFornecedor}</tbody>
          </table>`
    }
  `;
  abrirImpressao(titulo, corpo);
}

function rotuloSituacao(linha: LinhaComparacaoMercadoria): string {
  if (linha.status === "bate") return "bate";
  if (linha.status === "falta") return `falta ${Math.abs(linha.saldo)}`;
  if (linha.status === "nao-chegou") return "não chegou";
  if (linha.status === "do-estoque") return "do estoque";
  if (linha.status === "sobra") return `sobra ${linha.saldo}`;
  return "sem pedido";
}

export function imprimirComparacaoMercadoria(linhas: LinhaComparacaoMercadoria[], data: string) {
  const titulo = "Comparar mercadorias";
  const totais = linhas.reduce(
    (acc, linha) => ({
      estoque: acc.estoque + linha.estoque,
      veio: acc.veio + linha.veio,
      pedido: acc.pedido + linha.pedido,
    }),
    { estoque: 0, veio: 0, pedido: 0 },
  );
  const corpo =
    linhas.length === 0
      ? `${cabecalho(titulo, data, data)}<p class="vazio">Ainda não tem carga nem pedido neste dia.</p>`
      : `
    ${cabecalho(titulo, data, data)}
    <table>
      <thead>
        <tr>
          <th>Mercadoria</th>
          <th class="num">Estoque</th>
          <th class="num">Veio</th>
          <th class="num">Pedido</th>
          <th>Situação</th>
        </tr>
      </thead>
      <tbody>
        ${linhas
          .map(
            (linha) => `
          <tr>
            <td>${esc(linha.mercadoria)}</td>
            <td class="num">${linha.estoque || "—"}</td>
            <td class="num">${linha.veio || "—"}</td>
            <td class="num">${linha.pedido || "—"}</td>
            <td><span class="sit ${linha.status}">${esc(rotuloSituacao(linha))}</span></td>
          </tr>`,
          )
          .join("")}
      </tbody>
      <tfoot>
        <tr>
          <td>Total</td>
          <td class="num">${totais.estoque}<span class="rotulo">Estoque</span></td>
          <td class="num">${totais.veio}<span class="rotulo">Veio</span></td>
          <td class="num">${totais.pedido}<span class="rotulo">Pedido</span></td>
          <td></td>
        </tr>
      </tfoot>
    </table>`;
  abrirImpressao(titulo, corpo);
}

function abrirImpressao(titulo: string, corpo: string) {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("title", titulo);
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const janela = iframe.contentWindow;
  const doc = iframe.contentDocument;
  if (!janela || !doc) {
    iframe.remove();
    window.alert("Não foi possível abrir o PDF.");
    return;
  }

  doc.open();
  doc.write(documento(titulo, corpo));
  doc.close();

  const imprimir = () => {
    janela.focus();
    janela.print();
    window.setTimeout(() => iframe.remove(), 2000);
  };

  if (doc.readyState === "complete") {
    window.setTimeout(imprimir, 150);
  } else {
    iframe.addEventListener("load", () => window.setTimeout(imprimir, 150), { once: true });
  }
}
