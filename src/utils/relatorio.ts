import type { DestinoEntrada, EntradaLancamento } from "../types";
import { dataDoDestino, destinosDa, entradaValida, sobrasPorDia } from "./alocacao";
import { destinoEhSobra, ehTomate, qtdDestino, resumoFeitaTomate, tipoEhFraco, tipoEhPerda } from "./classificacao";
import { classesFeitaTomate, destinoTemQuantidade } from "./destino";
import { datasNoIntervalo } from "./periodo";

export interface DiaOperacao {
  data: string;
  recebido: number;
  feitoBom: number;
  feitoFraco: number;
  perda: number;
}

export interface ClientePeriodo {
  cliente: string;
  mercadoria: string;
  boa: number;
  fraca: number;
  total: number;
}

export interface ObservacaoRelatorio {
  data: string;
  produtor: string;
  mercadoria: string;
  texto: string;
}

export interface RelatorioOperacao {
  de: string;
  ate: string;
  recebido: number;
  feitoBom: number;
  feitoFraco: number;
  perda: number;
  dias: DiaOperacao[];
  clientes: ClientePeriodo[];
  observacoes: ObservacaoRelatorio[];
}

export interface LinhaFornecedor {
  id: string;
  data: string;
  mercadoria: string;
  veio: number;
  boa: number;
  fraca: number;
  perda: number;
  preco: number | null;
  precoFraco: number | null;
  precoAa: number | null;
  precoA: number | null;
  precoPerda: number | null;
  valor: number;
  destinos: DestinoEntrada[];
  destinosFeito: DestinoEntrada[];
  observacao?: string;
  rendimentoExtra?: number;
  feitaBoa?: number | null;
  feitaAa?: number | null;
  feitaA?: number | null;
  feitaFraca?: number | null;
  feitaPerda?: number | null;
  pago?: boolean;
  /** Carga de outro dia: a linha entrou porque o destino foi feito na sobra neste período. */
  vendaDaSobra?: boolean;
}

export function valorPagarFornecedor(
  boa: number,
  fraca: number,
  precoBom: number | null | undefined,
  precoFraco: number | null | undefined,
  perda = 0,
  precoPerda: number | null | undefined = null,
  aa = 0,
  precoAa: number | null | undefined = null,
  a = 0,
  precoA: number | null | undefined = null,
): number {
  const qtdAa = Math.min(Math.max(0, aa), Math.max(0, boa));
  const qtdA = Math.min(Math.max(0, a), Math.max(0, boa - qtdAa));
  const qtdBom = Math.max(0, boa - qtdAa - qtdA);
  const precoDaAa = precoAa != null ? precoAa : precoBom;
  const precoDaA = precoA != null ? precoA : precoBom;
  return qtdBom * (precoBom ?? 0) + qtdAa * (precoDaAa ?? 0) + qtdA * (precoDaA ?? 0) + fraca * (precoFraco ?? 0) + perda * (precoPerda ?? 0);
}

export interface GrupoFornecedor {
  produtor: string;
  linhas: LinhaFornecedor[];
  veio: number;
  boa: number;
  fraca: number;
  perda: number;
  valor: number;
}

export interface RelatorioFornecedor {
  de: string;
  ate: string;
  grupos: GrupoFornecedor[];
  veio: number;
  valor: number;
}

function diaIso(valor: string): string {
  return (valor || "").split("T")[0] ?? "";
}

function noPeriodo(data: string, de: string, ate: string): boolean {
  const dia = diaIso(data);
  return dia >= diaIso(de) && dia <= diaIso(ate);
}

function classesPagasAparte(entrada: EntradaLancamento): { aa: number; a: number; boa: number | null; fraca: number | null } {
  if (!ehTomate(entrada.mercadoria)) return { aa: 0, a: 0, boa: null, fraca: null };
  const ajustouClasse = entrada.feitaBoa != null || entrada.feitaAa != null || entrada.feitaA != null || entrada.feitaFraca != null;
  if (!ajustouClasse) {
    const feita = resumoFeitaTomate(entrada.destinos ?? [], entrada.qtd);
    return { aa: feita.aa, a: feita.a, boa: null, fraca: null };
  }
  const feita = classesFeitaTomate({
    destinos: entrada.destinos ?? [],
    qtd: entrada.qtd,
    feitaBoa: entrada.feitaBoa,
    feitaAa: entrada.feitaAa,
    feitaA: entrada.feitaA,
    feitaFraca: entrada.feitaFraca,
    feitaPerda: entrada.feitaPerda,
    rendimentoExtra: entrada.rendimentoExtra,
  });
  return { aa: feita.aa, a: feita.a, boa: feita.bom + feita.aa + feita.a, fraca: feita.fr };
}

function perdaDaFolha(entrada: EntradaLancamento, perdaDestino: number): number {
  if (entrada.feitaPerda == null) return perdaDestino;
  if (!ehTomate(entrada.mercadoria)) return entrada.feitaPerda;
  return classesFeitaTomate({
    destinos: entrada.destinos ?? [],
    qtd: entrada.qtd,
    feitaBoa: entrada.feitaBoa,
    feitaAa: entrada.feitaAa,
    feitaA: entrada.feitaA,
    feitaFraca: entrada.feitaFraca,
    feitaPerda: entrada.feitaPerda,
    rendimentoExtra: entrada.rendimentoExtra,
  }).perda;
}

/** Tudo que foi destinado nesta carga: venda do dia, sobra e venda feita depois na sobra. */
function destinosDaFolhaCarga(entrada: EntradaLancamento): DestinoEntrada[] {
  return destinosDa(entrada).filter((destino) => {
    if ((destino.perda ?? 0) > 0) return true;
    return destinoTemQuantidade(destino);
  });
}

function somarDestinos(destinos: DestinoEntrada[]) {
  let boa = 0;
  let fraca = 0;
  let perda = 0;
  for (const destino of destinos) {
    if (destinoEhSobra(destino)) continue;
    perda += destino.perda ?? 0;
    if (tipoEhPerda(destino.tipo)) continue;
    const qtd = qtdDestino(destino) ?? 0;
    if (tipoEhFraco(destino.tipo)) fraca += qtd;
    else boa += qtd;
  }
  return { boa, fraca, perda };
}

function resultadoCarga(entrada: EntradaLancamento) {
  return somarDestinos(destinosDa(entrada));
}

export function montarRelatorioOperacao(
  entradas: EntradaLancamento[],
  de: string,
  ate: string,
): RelatorioOperacao {
  const inicio = diaIso(de);
  const fim = diaIso(ate);
  const porDia = new Map<string, DiaOperacao>();
  for (const data of datasNoIntervalo(inicio, fim)) {
    porDia.set(data, { data, recebido: 0, feitoBom: 0, feitoFraco: 0, perda: 0 });
  }

  function diaDoRelatorio(data: string): DiaOperacao | undefined {
    const chave = diaIso(data);
    let dia = porDia.get(chave);
    if (!dia && noPeriodo(chave, inicio, fim)) {
      dia = { data: chave, recebido: 0, feitoBom: 0, feitoFraco: 0, perda: 0 };
      porDia.set(chave, dia);
    }
    return dia;
  }

  const porCliente = new Map<string, ClientePeriodo>();
  const observacoes: ObservacaoRelatorio[] = [];

  for (const entrada of entradas.filter(entradaValida)) {
    if (noPeriodo(entrada.data, inicio, fim)) {
      const dia = diaDoRelatorio(entrada.data);
      if (dia) dia.recebido += entrada.qtd;
      const texto = entrada.observacao?.trim();
      if (texto) {
        observacoes.push({
          data: entrada.data,
          produtor: entrada.produtor.trim() || "Sem fornecedor",
          mercadoria: entrada.mercadoria.trim() || "Mercadoria",
          texto,
        });
      }
    }

    for (const destino of destinosDa(entrada)) {
      const dataDestino = dataDoDestino(destino, entrada);
      if (!noPeriodo(dataDestino, inicio, fim)) continue;
      const dia = diaDoRelatorio(dataDestino);
      if (!dia) continue;
      if (destinoEhSobra(destino)) continue;

      dia.perda += destino.perda ?? 0;
      if (tipoEhPerda(destino.tipo)) continue;
      dia.feitoBom += destino.boa ?? 0;
      dia.feitoFraco += destino.fraca ?? 0;

      const cliente = destino.cliente.trim();
      if (!cliente) continue;
      const mercadoria = entrada.mercadoria || "Mercadoria";
      const chave = `${cliente.toLowerCase()}|${mercadoria.toLowerCase()}`;
      const item = porCliente.get(chave) ?? { cliente, mercadoria, boa: 0, fraca: 0, total: 0 };
      item.boa += destino.boa ?? 0;
      item.fraca += destino.fraca ?? 0;
      item.total = item.boa + item.fraca;
      porCliente.set(chave, item);
    }
  }

  const dias = [...porDia.values()].filter(
    (dia) => dia.recebido > 0 || dia.feitoBom > 0 || dia.feitoFraco > 0 || dia.perda > 0,
  );
  const clientes = [...porCliente.values()]
    .filter((item) => item.total > 0)
    .sort((a, b) => a.cliente.localeCompare(b.cliente, "pt-BR") || a.mercadoria.localeCompare(b.mercadoria, "pt-BR"));

  return {
    de,
    ate,
    recebido: dias.reduce((s, d) => s + d.recebido, 0),
    feitoBom: dias.reduce((s, d) => s + d.feitoBom, 0),
    feitoFraco: dias.reduce((s, d) => s + d.feitoFraco, 0),
    perda: dias.reduce((s, d) => s + d.perda, 0),
    dias,
    clientes,
    observacoes,
  };
}

export function montarRelatorioFornecedor(
  entradas: EntradaLancamento[],
  de: string,
  ate: string,
): RelatorioFornecedor {
  const grupos = new Map<string, GrupoFornecedor>();
  const inicio = diaIso(de);
  const fim = diaIso(ate);

  for (const entrada of entradas.filter(entradaValida)) {
    const chegou = noPeriodo(entrada.data, inicio, fim);
    const todos = destinosDaFolhaCarga(entrada);
    const doPeriodo = todos
      .filter((destino) => noPeriodo(dataDoDestino(destino, entrada), inicio, fim))
      .sort((a, b) => dataDoDestino(a, entrada).localeCompare(dataDoDestino(b, entrada)));
    if (!chegou && doPeriodo.length === 0) continue;
    const vendaDaSobra = !chegou;
    const produtor = entrada.produtor.trim() || "Sem fornecedor";
    const resultado = vendaDaSobra ? somarDestinos(doPeriodo) : resultadoCarga(entrada);
    const preco = entrada.preco;
    const precoFraco = entrada.precoFraco ?? null;
    const precoAa = entrada.precoAa ?? null;
    const precoA = entrada.precoA ?? null;
    const precoPerda = entrada.precoPerda ?? null;
    const classes = vendaDaSobra
      ? { aa: 0, a: 0, boa: null as number | null, fraca: null as number | null }
      : classesPagasAparte(entrada);
    const perda = vendaDaSobra ? resultado.perda : perdaDaFolha(entrada, resultado.perda);
    const destinos = chegou ? todos : doPeriodo;
    const veioSobra = doPeriodo.reduce((soma, destino) => soma + Math.max(0, qtdDestino(destino) ?? 0), 0);
    const linha: LinhaFornecedor = {
      id: entrada.id,
      data: vendaDaSobra ? dataDoDestino(doPeriodo[0], entrada) : entrada.data,
      mercadoria: entrada.mercadoria,
      veio: vendaDaSobra ? veioSobra : entrada.qtd,
      boa: resultado.boa,
      fraca: resultado.fraca,
      perda,
      preco,
      precoFraco,
      precoAa,
      precoA,
      precoPerda,
      valor: valorPagarFornecedor(classes.boa ?? resultado.boa, classes.fraca ?? resultado.fraca, preco, precoFraco, perda, precoPerda, classes.aa, precoAa, classes.a, precoA),
      destinos,
      destinosFeito: vendaDaSobra ? doPeriodo : destinosDa(entrada),
      observacao: entrada.observacao?.trim() || undefined,
      rendimentoExtra: vendaDaSobra ? undefined : entrada.rendimentoExtra,
      feitaBoa: vendaDaSobra ? null : entrada.feitaBoa,
      feitaAa: vendaDaSobra ? null : entrada.feitaAa,
      feitaA: vendaDaSobra ? null : entrada.feitaA,
      feitaFraca: vendaDaSobra ? null : entrada.feitaFraca,
      feitaPerda: vendaDaSobra ? null : entrada.feitaPerda,
      pago: Boolean(entrada.pago),
      vendaDaSobra,
    };
    const grupo = grupos.get(produtor) ?? {
      produtor,
      linhas: [],
      veio: 0,
      boa: 0,
      fraca: 0,
      perda: 0,
      valor: 0,
    };
    grupo.linhas.push(linha);
    if (!vendaDaSobra) grupo.veio += linha.veio;
    grupo.boa += linha.boa;
    grupo.fraca += linha.fraca;
    grupo.perda += linha.perda;
    if (!vendaDaSobra) grupo.valor += linha.valor;
    grupos.set(produtor, grupo);
  }

  const lista = [...grupos.values()]
    .map((grupo) => ({
      ...grupo,
      linhas: [...grupo.linhas].sort((a, b) => a.data.localeCompare(b.data) || a.mercadoria.localeCompare(b.mercadoria, "pt-BR")),
    }))
    .sort((a, b) => a.produtor.localeCompare(b.produtor, "pt-BR"));

  return {
    de,
    ate,
    grupos: lista,
    veio: lista.reduce((s, g) => s + g.veio, 0),
    valor: lista.reduce((s, g) => s + g.valor, 0),
  };
}

export interface LinhaSobra {
  produtor: string;
  mercadoria: string;
  qtd: number;
  fraca: number;
}

export interface DiaSobra {
  data: string;
  itens: LinhaSobra[];
  total: number;
}

export interface RelatorioSobra {
  posicao: string;
  fornecedor?: string;
  dias: DiaSobra[];
  total: number;
  lotes: number;
  porMercadoria: { mercadoria: string; qtd: number }[];
}

/** Sobra ainda no estoque na manhã do dia informado — a mesma lista da aba Sobras. */
export function montarRelatorioSobra(
  entradas: EntradaLancamento[],
  posicao: string,
  fornecedor?: string,
): RelatorioSobra {
  const alvo = fornecedor?.trim().toLowerCase();
  const dias = sobrasPorDia(entradas, posicao)
    .map((dia) => {
      const itens = dia.itens
        .filter((item) => !alvo || item.produtor.trim().toLowerCase() === alvo)
        .map((item) => ({
          produtor: item.produtor,
          mercadoria: item.mercadoria,
          qtd: item.original || item.restante,
          fraca: item.fraca,
        }))
        .filter((item) => item.qtd > 0);
      return {
        data: dia.data,
        itens,
        total: itens.reduce((soma, item) => soma + item.qtd, 0),
      };
    })
    .filter((dia) => dia.itens.length > 0);

  const porMercadoriaMap = new Map<string, number>();
  for (const dia of dias) {
    for (const item of dia.itens) {
      const nome = item.mercadoria.trim() || "Mercadoria";
      porMercadoriaMap.set(nome, (porMercadoriaMap.get(nome) ?? 0) + item.qtd);
    }
  }

  return {
    posicao,
    fornecedor: fornecedor || undefined,
    dias,
    total: dias.reduce((soma, dia) => soma + dia.total, 0),
    lotes: dias.reduce((soma, dia) => soma + dia.itens.length, 0),
    porMercadoria: [...porMercadoriaMap.entries()]
      .map(([mercadoria, qtd]) => ({ mercadoria, qtd }))
      .sort((a, b) => a.mercadoria.localeCompare(b.mercadoria, "pt-BR")),
  };
}
